#!/usr/bin/env node
// The repo's one product version, its CHANGELOG.md and the release decision. Node 22+, no dependencies.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PACKAGE_IDS,
  VersionError,
  changelogEntries,
  checkRepo,
  datedEntry,
  decideRelease,
  isValidDate,
  newestDated,
  nextVersion,
  parseLsRemoteTag,
  parseSemver,
  readPropsVersion,
  releaseChangelog,
  compareSemver,
  today,
  writePropsVersion,
} from './lib/version-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROPS = path.join(ROOT, 'Directory.Build.props');
const CHANGELOG = path.join(ROOT, 'CHANGELOG.md');
const SKIPPED_DIRS = new Set(['bin', 'obj', 'node_modules', 'artifacts', 'local-packages', '.git']);

const USAGE = `Usage:
  node tools/version.mjs show [--json]
  node tools/version.mjs check [--release] [--tag <tag>]
  node tools/version.mjs bump <X.Y.Z[-label.N] | prerelease> [--date YYYY-MM-DD] [--dry-run]
  node tools/version.mjs notes <version> | --unreleased
  node tools/version.mjs release-state [--json] [--offline]`;

const readIfExists = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

function findCsprojs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) findCsprojs(path.join(dir, entry.name), out);
    } else if (entry.name.endsWith('.csproj')) {
      const full = path.join(dir, entry.name);
      out.push({ path: path.relative(ROOT, full).replaceAll('\\', '/'), text: fs.readFileSync(full, 'utf8') });
    }
  }
  return out;
}

function loadRepo() {
  return { propsText: readIfExists(PROPS), csprojs: findCsprojs(ROOT), changelogText: readIfExists(CHANGELOG) };
}

function currentVersion(repo) {
  const version = repo.propsText === null ? null : readPropsVersion(repo.propsText);
  if (version === null) throw new VersionError('Directory.Build.props must have exactly one <Version> element');
  return version;
}

function entriesOf(repo) {
  if (repo.changelogText === null) throw new VersionError('CHANGELOG.md is missing');
  return changelogEntries(repo.changelogText);
}

function parseArgs(argv) {
  const flags = new Set(['json', 'release', 'dry-run', 'unreleased', 'offline']);
  const valued = new Set(['tag', 'date']);
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (flags.has(name)) opts[name] = true;
    else if (valued.has(name)) {
      if (i + 1 >= argv.length) throw new VersionError(`--${name} needs a value`);
      opts[name] = argv[++i];
    } else throw new VersionError(`unknown option ${arg}`);
  }
  return { positional, opts };
}

function show() {
  const repo = loadRepo();
  const version = currentVersion(repo);
  const own = repo.changelogText === null ? undefined : datedEntry(changelogEntries(repo.changelogText), version);
  return {
    version,
    tag: version,
    dated: Boolean(own),
    date: own?.date ?? null,
    prerelease: (parseSemver(version)?.prerelease.length ?? 0) > 0,
  };
}

function check(opts) {
  const repo = loadRepo();
  const problems = checkRepo(repo, { release: Boolean(opts.release), tag: opts.tag });
  if (problems.length) {
    throw new VersionError(`${problems.length} version problem(s):\n  - ${problems.join('\n  - ')}`);
  }
  return `version ${currentVersion(repo)} is consistent`;
}

function bump(target, opts) {
  if (!target) throw new VersionError('bump needs a target: X.Y.Z[-label.N] or prerelease');
  const date = opts.date ?? today();
  if (!isValidDate(date)) throw new VersionError(`--date '${date}' is not a valid YYYY-MM-DD date`);
  const repo = loadRepo();
  const current = currentVersion(repo);
  const entries = entriesOf(repo);
  const newest = newestDated(entries);
  const next = nextVersion(current, target, { allowEqual: !datedEntry(entries, current) });
  if (newest && compareSemver(next, newest.version) <= 0) {
    throw new VersionError(`${next} is not newer than the newest dated changelog entry ${newest.version}`);
  }
  const { text, moved } = releaseChangelog(repo.changelogText, next, date);
  const summary = `${current} -> ${next} (${date}, ${moved} changelog lines moved)`;
  if (opts['dry-run']) return `would bump ${summary}`;
  fs.writeFileSync(PROPS, writePropsVersion(repo.propsText, next));
  fs.writeFileSync(CHANGELOG, text);
  const problems = checkRepo(loadRepo());
  if (problems.length) throw new VersionError(`bumped to ${next}, but the version check fails:\n  - ${problems.join('\n  - ')}`);
  return `bumped ${summary}`;
}

function notes(version, opts) {
  const entries = entriesOf(loadRepo());
  if (opts.unreleased) return entries.find((e) => e.version === 'Unreleased')?.body ?? '';
  if (!version) throw new VersionError('notes needs a version or --unreleased');
  const own = datedEntry(entries, version);
  if (!own) throw new VersionError(`CHANGELOG.md has no dated entry for ${version}`);
  return own.body;
}

function run(command, args) {
  return spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
}

function remoteTag(tag) {
  const run1 = run('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`]);
  if (run1.error || run1.status !== 0) {
    throw new VersionError(`cannot read tags from origin: ${run1.error?.message ?? (run1.stderr.trim() || `exit code ${run1.status}`)}`);
  }
  return parseLsRemoteTag(run1.stdout, tag);
}

function releaseAssets(tag) {
  const view = run('gh', ['release', 'view', tag, '--json', 'assets']);
  if (view.error || view.status !== 0) return { releaseExists: false, releaseAssets: [] };
  try {
    return { releaseExists: true, releaseAssets: (JSON.parse(view.stdout).assets ?? []).map((a) => a.name) };
  } catch {
    return { releaseExists: false, releaseAssets: [] };
  }
}

async function onNuGet(id, version) {
  const url = `https://api.nuget.org/v3-flatcontainer/${id.toLowerCase()}/index.json`;
  const response = await fetch(url);
  if (response.status === 404) return false;
  if (!response.ok) throw new VersionError(`nuget.org answered ${response.status} for ${url}`);
  const wanted = version.split('+')[0].toLowerCase();
  return ((await response.json()).versions ?? []).some((v) => v.toLowerCase() === wanted);
}

async function releaseState(opts) {
  const base = show();
  const facts = {
    version: base.version,
    tag: base.tag,
    dated: base.dated,
    tagExists: false,
    tagCommit: null,
    releaseExists: false,
    releaseAssets: [],
    packagesOnNuGet: Object.fromEntries(PACKAGE_IDS.map((id) => [id, false])),
  };
  if (!opts.offline) {
    Object.assign(facts, remoteTag(base.tag), releaseAssets(base.tag));
    for (const id of PACKAGE_IDS) facts.packagesOnNuGet[id] = await onNuGet(id, base.version);
  }
  return { ...facts, ...decideRelease(facts) };
}

async function main(argv) {
  const [command, ...rest] = argv;
  const { positional, opts } = parseArgs(rest);
  switch (command) {
    case 'show': {
      const data = show();
      console.log(opts.json ? JSON.stringify(data) : Object.entries(data).map(([k, v]) => `${k}: ${v}`).join('\n'));
      return;
    }
    case 'check':
      console.log(check(opts));
      return;
    case 'bump':
      console.log(bump(positional[0], opts));
      return;
    case 'notes':
      console.log(notes(positional[0], opts));
      return;
    case 'release-state': {
      const state = await releaseState(opts);
      console.log(opts.json ? JSON.stringify(state) : `${state.release ? 'release' : 'no release'}: ${state.reason}`);
      return;
    }
    default:
      throw new VersionError(command ? `unknown command '${command}'\n${USAGE}` : USAGE);
  }
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err instanceof VersionError ? `error: ${err.message}` : err);
  process.exitCode = 1;
});
