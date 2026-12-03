#!/usr/bin/env node
// Compares the live GitHub settings of the repository with the definitions in .github/settings, and applies them.
// Needs the GitHub CLI (`gh`) signed in as a repository admin. Node 22+, no dependencies.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_REPO,
  SettingsError,
  formatDrift,
  planActionsPermissions,
  planEnvironment,
  planRuleset,
  securityProblems,
  splitActionsPermissions,
} from './lib/github-settings-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SETTINGS = path.join(ROOT, '.github', 'settings');

const USAGE = `Usage:
  node tools/github-settings.mjs plan   [--repo owner/name]   read-only diff of the live settings against .github/settings
  node tools/github-settings.mjs apply  [--repo owner/name]   create or update the two rulesets and the Actions permissions
  node tools/github-settings.mjs verify [--repo owner/name]   plan, plus the settings that are already enabled; exit 1 on any drift`;

const definition = (file) => JSON.parse(fs.readFileSync(path.join(SETTINGS, file), 'utf8'));

function parseArgs(argv) {
  const [command, ...rest] = argv;
  let repo = DEFAULT_REPO;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] !== '--repo') throw new SettingsError(`unknown option ${rest[i]}\n${USAGE}`);
    if (i + 1 >= rest.length) throw new SettingsError('--repo needs a value');
    repo = rest[++i];
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new SettingsError(`--repo '${repo}' is not owner/name`);
  return { command, repo };
}

/** Runs `gh api`. Returns `{ status, data }`; a failure whose HTTP status is in `tolerate` returns `data: null` instead of throwing. */
function gh(endpoint, { method = 'GET', body, tolerate = [] } = {}) {
  const args = ['api', '-X', method, endpoint];
  if (body !== undefined) args.push('--input', '-');
  const result = spawnSync('gh', args, {
    cwd: ROOT,
    encoding: 'utf8',
    input: body === undefined ? undefined : JSON.stringify(body),
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw new SettingsError(`cannot run gh: ${result.error.message}`);
  if (result.status !== 0) {
    const status = Number(/\(HTTP (\d{3})\)/.exec(result.stderr)?.[1] ?? 0);
    if (tolerate.includes(status)) return { status, data: null };
    throw new SettingsError(`gh api ${method} ${endpoint} failed: ${result.stderr.trim() || `exit code ${result.status}`}`);
  }
  return { status: 200, data: result.stdout.trim() ? JSON.parse(result.stdout) : null };
}

const names = (page, key) => (page?.[key] ?? []).map((entry) => entry.name);

function liveRuleset(repo, name) {
  const listed = gh(`repos/${repo}/rulesets?includes_parents=false`).data ?? [];
  const found = listed.find((ruleset) => ruleset.name === name);
  return found ? { id: found.id, live: gh(`repos/${repo}/rulesets/${found.id}`).data } : { id: null, live: null };
}

function gatherPlan(repo) {
  const items = [];
  for (const file of ['ruleset-main.json', 'ruleset-tags.json']) {
    const desired = definition(file);
    const { id, live } = liveRuleset(repo, desired.name);
    items.push({ subject: `ruleset "${desired.name}"`, kind: 'ruleset', desired, id, ...planRuleset(desired, live) });
  }

  const actions = definition('actions-permissions.json');
  const liveRepo = gh(`repos/${repo}/actions/permissions`).data;
  const liveWorkflow = gh(`repos/${repo}/actions/permissions/workflow`).data;
  items.push({ subject: 'actions permissions', kind: 'actions', desired: actions, ...planActionsPermissions(actions, liveRepo, liveWorkflow) });

  const environment = definition('environment-release.json');
  const liveEnvironment = gh(`repos/${repo}/environments/${environment.name}`, { tolerate: [404] }).data;
  const policies = liveEnvironment
    ? (gh(`repos/${repo}/environments/${environment.name}/deployment-branch-policies`).data?.branch_policies ?? [])
    : [];
  items.push({ subject: `environment "${environment.name}" (verify only)`, kind: 'environment', ...planEnvironment(environment, liveEnvironment, policies) });
  return items;
}

function gatherSecurityProblems(repo) {
  const environment = definition('environment-release.json').name;
  return securityProblems({
    repo: gh(`repos/${repo}`).data,
    vulnerabilityAlerts: gh(`repos/${repo}/vulnerability-alerts`, { tolerate: [404] }).status !== 404,
    privateReporting: gh(`repos/${repo}/private-vulnerability-reporting`, { tolerate: [404] }).data,
    codeScanningDefaultSetup: gh(`repos/${repo}/code-scanning/default-setup`, { tolerate: [404] }).data,
    repoSecrets: names(gh(`repos/${repo}/actions/secrets`).data, 'secrets'),
    environmentSecrets: names(gh(`repos/${repo}/environments/${environment}/secrets`, { tolerate: [404] }).data, 'secrets'),
  });
}

function print(items, problems = []) {
  for (const item of items) {
    console.log(`${item.action.padEnd(7)} ${item.subject}`);
    for (const found of item.drift) console.log(`          ${formatDrift(found)}`);
  }
  for (const problem of problems) console.log(`drift   ${problem}`);
}

function apply(repo, items) {
  for (const item of items) {
    if (item.kind === 'ruleset' && item.action === 'create') {
      gh(`repos/${repo}/rulesets`, { method: 'POST', body: item.desired });
      console.log(`created ${item.subject}`);
    } else if (item.kind === 'ruleset' && item.action === 'update') {
      gh(`repos/${repo}/rulesets/${item.id}`, { method: 'PUT', body: item.desired });
      console.log(`updated ${item.subject}`);
    } else if (item.kind === 'actions' && item.action === 'update') {
      const { repo: repoBody, workflow } = splitActionsPermissions(item.desired);
      gh(`repos/${repo}/actions/permissions`, { method: 'PUT', body: repoBody });
      gh(`repos/${repo}/actions/permissions/workflow`, { method: 'PUT', body: workflow });
      console.log(`updated ${item.subject}`);
    } else if (item.kind === 'environment' && item.action !== 'ok') {
      console.log(`skipped ${item.subject}: it is verified, never applied`);
    }
  }
}

function main(argv) {
  const { command, repo } = parseArgs(argv);
  switch (command) {
    case 'plan':
      print(gatherPlan(repo));
      return 0;
    case 'apply':
      apply(repo, gatherPlan(repo));
      console.log('run `node tools/github-settings.mjs verify` to confirm');
      return 0;
    case 'verify': {
      const items = gatherPlan(repo);
      const problems = gatherSecurityProblems(repo);
      print(items, problems);
      const drifted = items.some((item) => item.action !== 'ok') || problems.length > 0;
      console.log(drifted ? 'settings have drifted' : 'settings match the definitions');
      return drifted ? 1 : 0;
    }
    default:
      throw new SettingsError(command ? `unknown command '${command}'\n${USAGE}` : USAGE);
  }
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof SettingsError ? `error: ${err.message}` : err);
  process.exitCode = 1;
}
