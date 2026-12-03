import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import {
  diffSubset,
  normalizeEnvironment,
  planActionsPermissions,
  planEnvironment,
  planRuleset,
  securityProblems,
  splitActionsPermissions,
} from './lib/github-settings-core.mjs';

const definition = (file) => JSON.parse(fs.readFileSync(new URL(`../.github/settings/${file}`, import.meta.url), 'utf8'));

/** What the server returns for a stored ruleset: the definition plus fields the definitions never set. */
const serverCopy = (desired) => ({
  ...structuredClone(desired),
  id: 42,
  node_id: 'RRS_x',
  source_type: 'Repository',
  source: 'MetalHexx/RadEndpoints',
  created_at: '2026-12-03T00:00:00Z',
  updated_at: '2026-12-03T00:00:00Z',
  current_user_can_bypass: 'never',
  _links: { self: { href: 'https://api.github.com/x' } },
});

describe('planRuleset', () => {
  const main = definition('ruleset-main.json');
  const tags = definition('ruleset-tags.json');

  it('creates a ruleset that does not exist', () => {
    assert.equal(planRuleset(main, null).action, 'create');
  });

  it('ignores server-only fields, at the top and inside rules and parameters', () => {
    const live = serverCopy(main);
    live.rules.find((rule) => rule.type === 'pull_request').parameters.required_reviewers = [];
    live.rules.find((rule) => rule.type === 'required_status_checks').parameters.do_not_enforce_on_create = false;
    assert.deepEqual(planRuleset(main, live), { action: 'ok', drift: [] });
  });

  it('updates when a rule parameter differs, naming the setting', () => {
    const live = serverCopy(main);
    live.rules.find((rule) => rule.type === 'pull_request').parameters.required_approving_review_count = 1;
    const plan = planRuleset(main, live);
    assert.equal(plan.action, 'update');
    assert.deepEqual(plan.drift.map((d) => d.path), ['rules[pull_request].parameters.required_approving_review_count']);
  });

  it('updates when a rule is missing or an extra rule is live', () => {
    const missing = serverCopy(main);
    missing.rules = missing.rules.filter((rule) => rule.type !== 'non_fast_forward');
    assert.deepEqual(planRuleset(main, missing).drift.map((d) => [d.kind, d.path]), [['missing', 'rules[non_fast_forward]']]);

    const extra = serverCopy(main);
    extra.rules.push({ type: 'required_linear_history' });
    assert.deepEqual(planRuleset(main, extra).drift.map((d) => [d.kind, d.path]), [['extra', 'rules[required_linear_history]']]);
  });

  it('updates when a required status check differs or is missing', () => {
    const live = serverCopy(main);
    const checks = live.rules.find((rule) => rule.type === 'required_status_checks').parameters;
    checks.required_status_checks = [{ context: 'build', integration_id: 999 }];
    const paths = planRuleset(main, live).drift.map((d) => d.path);
    assert.deepEqual(paths, [
      'rules[required_status_checks].parameters.required_status_checks[build].integration_id',
      'rules[required_status_checks].parameters.required_status_checks[dependency-review]',
    ]);
  });

  it('flags an extra live bypass actor as drift', () => {
    const live = serverCopy(main);
    live.bypass_actors = [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }];
    const plan = planRuleset(main, live);
    assert.equal(plan.action, 'update');
    assert.equal(plan.drift[0].kind, 'extra');
  });

  it('flags a missing or different bypass actor on the tags ruleset', () => {
    const live = serverCopy(tags);
    live.bypass_actors = [{ actor_id: 15368, actor_type: 'Integration', bypass_mode: 'pull_request' }];
    assert.deepEqual(planRuleset(tags, live).drift.map((d) => d.path), ['bypass_actors[Integration:15368].bypass_mode']);
    live.bypass_actors = [];
    assert.deepEqual(planRuleset(tags, live).drift.map((d) => [d.kind, d.path]), [['missing', 'bypass_actors[Integration:15368]']]);
  });
});

describe('diffSubset', () => {
  it('compares primitive arrays as sets, ignoring order', () => {
    assert.deepEqual(diffSubset({ m: ['merge', 'squash', 'rebase'] }, { m: ['rebase', 'merge', 'squash'] }), []);
    assert.deepEqual(diffSubset({ m: ['merge', 'squash'] }, { m: ['merge'] }).map((d) => d.kind), ['missing']);
  });

  it('reports a key the live object lacks', () => {
    assert.deepEqual(diffSubset({ a: { b: false } }, { a: {} }).map((d) => [d.kind, d.path]), [['missing', 'a.b']]);
  });
});

describe('actions permissions', () => {
  const desired = definition('actions-permissions.json');
  const liveRepo = { enabled: true, allowed_actions: 'all', sha_pinning_required: false };
  const liveWorkflow = { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false };

  it('reports only the setting that differs', () => {
    const plan = planActionsPermissions(desired, liveRepo, liveWorkflow);
    assert.equal(plan.action, 'update');
    assert.deepEqual(plan.drift.map((d) => d.path), ['sha_pinning_required']);
    assert.equal(planActionsPermissions(desired, { ...liveRepo, sha_pinning_required: true }, liveWorkflow).action, 'ok');
  });

  it('splits the definition into the bodies of the two endpoints', () => {
    const { repo, workflow } = splitActionsPermissions(desired);
    assert.deepEqual(Object.keys(repo).sort(), ['allowed_actions', 'enabled', 'sha_pinning_required']);
    assert.deepEqual(Object.keys(workflow).sort(), ['can_approve_pull_request_reviews', 'default_workflow_permissions']);
  });
});

describe('release environment', () => {
  const desired = definition('environment-release.json');
  const live = () => ({
    id: 1,
    name: 'release',
    can_admins_bypass: false,
    protection_rules: [
      { id: 2, type: 'required_reviewers', prevent_self_review: false, reviewers: [{ type: 'User', reviewer: { login: 'MetalHexx', id: 9 } }] },
      { id: 3, type: 'branch_policy' },
    ],
    deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  });
  const policies = [{ id: 7, name: 'main', type: 'branch' }];

  it('matches the live environment once reshaped', () => {
    assert.equal(normalizeEnvironment(live(), policies).reviewers[0], 'MetalHexx');
    assert.equal(planEnvironment(desired, live(), policies).action, 'ok');
  });

  it('is drift when it is missing, admins can bypass, or another branch may deploy', () => {
    assert.equal(planEnvironment(desired, null, []).action, 'drift');
    assert.equal(planEnvironment(desired, { ...live(), can_admins_bypass: true }, policies).action, 'drift');
    assert.deepEqual(planEnvironment(desired, live(), [...policies, { name: 'dev' }]).drift.map((d) => d.kind), ['extra']);
  });
});

describe('securityProblems', () => {
  const healthy = () => ({
    repo: {
      security_and_analysis: {
        secret_scanning: { status: 'enabled' },
        secret_scanning_push_protection: { status: 'enabled' },
        dependabot_security_updates: { status: 'enabled' },
      },
    },
    vulnerabilityAlerts: true,
    privateReporting: { enabled: true },
    codeScanningDefaultSetup: { state: 'not-configured' },
    repoSecrets: [],
    environmentSecrets: [],
  });

  it('is empty for the expected state', () => {
    assert.deepEqual(securityProblems(healthy()), []);
  });

  it('reports each setting that is off, and any NUGET_API_KEY secret', () => {
    const facts = healthy();
    facts.repo.security_and_analysis.secret_scanning.status = 'disabled';
    facts.vulnerabilityAlerts = false;
    facts.privateReporting = { enabled: false };
    facts.codeScanningDefaultSetup = { state: 'configured' };
    facts.repoSecrets = ['NUGET_API_KEY'];
    facts.environmentSecrets = ['NUGET_API_KEY'];
    assert.equal(securityProblems(facts).length, 6);
  });
});
