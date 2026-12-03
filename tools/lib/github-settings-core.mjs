// Pure logic for tools/github-settings.mjs: comparing live GitHub settings with the JSON definitions.
// No process, file or network access lives here, so everything is testable with in-memory objects.

export const DEFAULT_REPO = 'MetalHexx/RadEndpoints';

/** The Actions settings that live on `/actions/permissions/workflow`; the rest live on `/actions/permissions`. */
export const WORKFLOW_PERMISSION_KEYS = ['default_workflow_permissions', 'can_approve_pull_request_reviews'];

/** A secret that must not exist anywhere: trusted publishing is the only route to nuget.org. */
export const FORBIDDEN_SECRET = 'NUGET_API_KEY';

export class SettingsError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SettingsError';
  }
}

/** How to pair up the elements of the arrays of objects the definitions use, by the property that holds the array. */
const ARRAY_KEYS = {
  rules: (rule) => rule.type,
  required_status_checks: (check) => check.context,
  bypass_actors: (actor) => `${actor.actor_type}:${actor.actor_id}`,
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const drift = (path, kind, expected, actual) => ({ path, kind, expected, actual });

function diffArray(desired, live, path, name) {
  if (!Array.isArray(live)) return [drift(path, 'differs', desired, live)];
  const keyOf = ARRAY_KEYS[name];
  if (desired.every((item) => !isObject(item))) {
    const wanted = desired.map((item) => JSON.stringify(item));
    const actual = live.map((item) => JSON.stringify(item));
    return [
      ...desired.filter((_, i) => !actual.includes(wanted[i])).map((item) => drift(path, 'missing', item, undefined)),
      ...live.filter((_, i) => !wanted.includes(actual[i])).map((item) => drift(path, 'extra', undefined, item)),
    ];
  }
  if (!keyOf) {
    const out = desired.flatMap((item, i) => diffSubset(item, live[i], `${path}[${i}]`));
    for (let i = desired.length; i < live.length; i++) out.push(drift(`${path}[${i}]`, 'extra', undefined, live[i]));
    return out;
  }
  const liveByKey = new Map(live.map((item) => [keyOf(item), item]));
  const wantedKeys = new Set(desired.map(keyOf));
  const out = [];
  for (const item of desired) {
    const key = keyOf(item);
    const itemPath = `${path}[${key}]`;
    if (liveByKey.has(key)) out.push(...diffSubset(item, liveByKey.get(key), itemPath));
    else out.push(drift(itemPath, 'missing', item, undefined));
  }
  for (const [key, item] of liveByKey) {
    if (!wantedKeys.has(key)) out.push(drift(`${path}[${key}]`, 'extra', undefined, item));
  }
  return out;
}

/**
 * Every place `live` disagrees with `desired`, as `{ path, kind, expected, actual }` with kind
 * `differs`, `missing` or `extra`. Only object keys that `desired` sets are compared, so server-added
 * fields (ids, timestamps, links) never count. Arrays are compared as whole sets, so a live element the
 * definition does not list (an extra bypass actor, an extra rule) is drift.
 */
export function diffSubset(desired, live, path = '', name = '') {
  if (Array.isArray(desired)) return diffArray(desired, live, path, name);
  if (isObject(desired)) {
    if (!isObject(live)) return [drift(path, 'differs', desired, live)];
    return Object.entries(desired).flatMap(([key, value]) => {
      const child = path ? `${path}.${key}` : key;
      return key in live ? diffSubset(value, live[key], child, key) : [drift(child, 'missing', value, undefined)];
    });
  }
  return Object.is(desired, live) ? [] : [drift(path, 'differs', desired, live)];
}

const show = (value) => (value === undefined ? 'nothing' : JSON.stringify(value));

/** One readable line for a drift entry. */
export function formatDrift({ path, kind, expected, actual }) {
  const where = path || '(whole definition)';
  if (kind === 'missing') return `${where}: missing, expected ${show(expected)}`;
  if (kind === 'extra') return `${where}: unexpected live value ${show(actual)}`;
  return `${where}: expected ${show(expected)}, live ${show(actual)}`;
}

/** `create` when the ruleset does not exist, `update` when it differs from the definition, else `ok`. */
export function planRuleset(desired, live) {
  if (!live) return { action: 'create', drift: [] };
  const found = diffSubset(desired, live);
  return { action: found.length ? 'update' : 'ok', drift: found };
}

/** Splits the combined Actions definition into the bodies of its two `PUT` endpoints. */
export function splitActionsPermissions(desired) {
  const workflow = Object.fromEntries(Object.entries(desired).filter(([key]) => WORKFLOW_PERMISSION_KEYS.includes(key)));
  const repo = Object.fromEntries(Object.entries(desired).filter(([key]) => !WORKFLOW_PERMISSION_KEYS.includes(key)));
  return { repo, workflow };
}

/** Compares the combined Actions definition with the merged live `/actions/permissions[/workflow]` responses. */
export function planActionsPermissions(desired, liveRepo, liveWorkflow) {
  const found = diffSubset(desired, { ...liveRepo, ...liveWorkflow });
  return { action: found.length ? 'update' : 'ok', drift: found };
}

/** Reshapes a live environment and its branch policies into the shape of `environment-release.json`. */
export function normalizeEnvironment(environment, branchPolicies = []) {
  const reviewersRule = (environment.protection_rules ?? []).find((rule) => rule.type === 'required_reviewers');
  return {
    name: environment.name,
    can_admins_bypass: environment.can_admins_bypass,
    prevent_self_review: reviewersRule?.prevent_self_review ?? false,
    reviewers: (reviewersRule?.reviewers ?? []).map((entry) => entry.reviewer?.login ?? entry.reviewer?.slug),
    deployment_branch_policy: environment.deployment_branch_policy ?? null,
    branches: branchPolicies.map((policy) => policy.name),
  };
}

/** Verify-only: `ok`, or `drift` when the environment is missing or differs. Nothing here ever changes it. */
export function planEnvironment(desired, environment, branchPolicies) {
  if (!environment) return { action: 'drift', drift: [drift('', 'missing', desired.name, undefined)] };
  const found = diffSubset(desired, normalizeEnvironment(environment, branchPolicies));
  return { action: found.length ? 'drift' : 'ok', drift: found };
}

/**
 * Problems with the settings that are enabled outside the definitions. `facts` holds the live responses:
 * `repo`, `vulnerabilityAlerts` (true when the endpoint answered 204), `privateReporting`, `codeScanningDefaultSetup`,
 * and the secret names of the repository and of the release environment.
 */
export function securityProblems(facts) {
  const problems = [];
  const analysis = facts.repo?.security_and_analysis ?? {};
  for (const [key, label] of [
    ['secret_scanning', 'secret scanning'],
    ['secret_scanning_push_protection', 'secret scanning push protection'],
    ['dependabot_security_updates', 'Dependabot security updates'],
  ]) {
    if (analysis[key]?.status !== 'enabled') problems.push(`${label} is not enabled (live: ${analysis[key]?.status ?? 'unknown'})`);
  }
  if (!facts.vulnerabilityAlerts) problems.push('Dependabot alerts are not enabled');
  if (facts.privateReporting?.enabled !== true) problems.push('private vulnerability reporting is not enabled');
  const setup = facts.codeScanningDefaultSetup?.state;
  if (setup !== 'not-configured') problems.push(`code scanning default setup must be not-configured, because codeql.yml is the setup (live: ${setup ?? 'unknown'})`);
  if ((facts.repoSecrets ?? []).includes(FORBIDDEN_SECRET)) problems.push(`the repository has a ${FORBIDDEN_SECRET} secret; trusted publishing is the only route`);
  if ((facts.environmentSecrets ?? []).includes(FORBIDDEN_SECRET)) problems.push(`the release environment has a ${FORBIDDEN_SECRET} secret; trusted publishing is the only route`);
  return problems;
}
