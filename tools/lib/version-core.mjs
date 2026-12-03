// Pure version logic: SemVer, the changelog, the repo checks and the release decision.
// No file, git or network access lives here, so everything is testable with in-memory strings.

export const PACKAGE_IDS = ['RadEndpoints', 'RadEndpoints.Testing', 'RadEndpoints.Cli'];

export class VersionError extends Error {
  constructor(message, data) {
    super(message);
    this.name = 'VersionError';
    this.data = data;
  }
}

const NUMERIC = '(0|[1-9]\\d*)';
const IDENTIFIER = '(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)';
const SEMVER = new RegExp(
  `^${NUMERIC}\\.${NUMERIC}\\.${NUMERIC}(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?(?:\\+([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?$`,
);
const UNRELEASED_HEADING = /^## \[Unreleased\]\s*$/;
const DATED_HEADING = /^## \[([^\]]+)\] - (\d{4}-\d{2}-\d{2})\s*$/;
const LINK_REFERENCE = /^\[[^\]]+\]:\s/;

/** `{ major, minor, patch, prerelease: string[], build }` for a valid SemVer 2.0 string, else null. */
export function parseSemver(s) {
  const m = typeof s === 'string' ? SEMVER.exec(s) : null;
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.') : [],
    build: m[5] ?? null,
  };
}

const isNumeric = (id) => /^\d+$/.test(id);

/** Negative, zero or positive as `a` sorts before, with or after `b` (SemVer 2.0 precedence; build ignored). */
export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  const core = pa.major - pb.major || pa.minor - pb.minor || pa.patch - pb.patch;
  if (core) return core;
  if (!pa.prerelease.length || !pb.prerelease.length) return pb.prerelease.length - pa.prerelease.length;
  const len = Math.min(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    const x = pa.prerelease[i];
    const y = pb.prerelease[i];
    if (x === y) continue;
    if (isNumeric(x) && isNumeric(y)) return Number(x) - Number(y);
    if (isNumeric(x)) return -1;
    if (isNumeric(y)) return 1;
    return x < y ? -1 : 1;
  }
  return pa.prerelease.length - pb.prerelease.length;
}

/** `1.0.0-alpha.22` -> `1.0.0-alpha.23`. Throws when there is no trailing numeric prerelease identifier. */
export function incrementPrerelease(version) {
  const v = parseSemver(version);
  const last = v?.prerelease.at(-1);
  if (last === undefined || !isNumeric(last)) {
    throw new VersionError(`'${version}' has no trailing numeric prerelease identifier to increment`);
  }
  const prerelease = [...v.prerelease.slice(0, -1), String(Number(last) + 1)].join('.');
  return `${v.major}.${v.minor}.${v.patch}-${prerelease}`;
}

/**
 * The version `target` asks for: `prerelease` increments `current`; an exact SemVer must be newer than
 * `current`, or equal to it when `allowEqual` (the first release of a version that is not yet dated).
 */
export function nextVersion(current, target, { allowEqual = false } = {}) {
  if (!parseSemver(current)) throw new VersionError(`the current version '${current}' is not valid SemVer`);
  if (target === 'prerelease') return incrementPrerelease(current);
  if (!parseSemver(target)) throw new VersionError(`'${target}' is not 'prerelease' or an exact SemVer version`);
  const order = compareSemver(target, current);
  if (order < 0 || (order === 0 && !allowEqual)) {
    throw new VersionError(`${target} is not newer than the current version ${current}`);
  }
  return target;
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isValidDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Today's date in the local time zone as YYYY-MM-DD. */
export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The text of the single `<Version>` element in `Directory.Build.props`, or null unless there is exactly one. */
export function readPropsVersion(propsText) {
  const found = [...propsText.matchAll(/<Version>\s*([^<]*?)\s*<\/Version>/g)];
  return found.length === 1 ? found[0][1] : null;
}

/** `propsText` with its one `<Version>` replaced. */
export function writePropsVersion(propsText, version) {
  if (readPropsVersion(propsText) === null) throw new VersionError('Directory.Build.props must have exactly one <Version> element');
  return propsText.replace(/(<Version>\s*)[^<]*?(\s*<\/Version>)/, `$1${version}$2`);
}

/**
 * Every `## ` heading of a changelog in file order: `{ version, date, body, heading }`. `version` is
 * `'Unreleased'`, a SemVer string for a dated heading, or null for a heading in neither form. `date`
 * is null unless dated. `body` is the text under the heading, link-reference lines removed, trimmed.
 */
export function changelogEntries(md) {
  const entries = [];
  let current = null;
  for (const line of md.split(/\r?\n/)) {
    if (/^## /.test(line)) {
      const dated = DATED_HEADING.exec(line);
      let version = null;
      if (UNRELEASED_HEADING.test(line)) version = 'Unreleased';
      else if (dated && parseSemver(dated[1]) && isValidDate(dated[2])) version = dated[1];
      current = { version, date: version && version !== 'Unreleased' ? dated[2] : null, heading: line.trim(), lines: [] };
      entries.push(current);
    } else if (current && !LINK_REFERENCE.test(line)) {
      current.lines.push(line);
    }
  }
  return entries.map(({ lines, ...entry }) => ({ ...entry, body: lines.join('\n').trim() }));
}

/** The dated entry for `version`, or undefined. */
export const datedEntry = (entries, version) => entries.find((e) => e.date && e.version === version);

/** The newest dated entry (the first one), or undefined. */
export const newestDated = (entries) => entries.find((e) => e.date);

/**
 * Moves the `[Unreleased]` body in `md` under a new `## [version] - date` heading and leaves an empty
 * `[Unreleased]`. Line endings and trailing link references are kept. Throws when there is nothing to move.
 */
export function releaseChangelog(md, version, date) {
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => UNRELEASED_HEADING.test(l));
  if (start < 0) throw new VersionError('CHANGELOG.md has no "## [Unreleased]" heading');
  let end = lines.findIndex((l, i) => i > start && (/^## /.test(l) || LINK_REFERENCE.test(l)));
  if (end < 0) end = lines.length;
  const body = lines.slice(start + 1, end);
  while (body.length && body[0].trim() === '') body.shift();
  while (body.length && body[body.length - 1].trim() === '') body.pop();
  if (body.length === 0) throw new VersionError('[Unreleased] in CHANGELOG.md is empty, so there is nothing to release');
  const tail = lines.slice(end);
  const out = [...lines.slice(0, start + 1), '', `## [${version}] - ${date}`, '', ...body, '', ...(tail.length ? tail : [''])];
  return { text: out.join(eol), moved: body.length };
}

/** The projects that set `IsPackable` true, as `{ path, id }` with the explicit PackageId (or null). */
function packableProjects(csprojs) {
  return csprojs
    .filter((p) => /<IsPackable>\s*true\s*<\/IsPackable>/i.test(p.text))
    .map((p) => ({ path: p.path, id: /<PackageId>\s*([^<]*?)\s*<\/PackageId>/.exec(p.text)?.[1] ?? null }));
}

/**
 * Every way the repo's version bookkeeping is wrong, as messages; empty means ok.
 * `repo` is `{ propsText, csprojs: [{ path, text }], changelogText }` (any may be null when missing);
 * `release` also needs a dated, non-empty entry for the version; `tag` must equal the version.
 */
export function checkRepo(repo, { release = false, tag } = {}) {
  const problems = [];

  const versionCount = repo.propsText === null ? 0 : [...repo.propsText.matchAll(/<Version>/g)].length;
  const version = repo.propsText === null ? null : readPropsVersion(repo.propsText);
  if (repo.propsText === null) problems.push('Directory.Build.props is missing');
  else if (versionCount !== 1) problems.push(`Directory.Build.props must have exactly one <Version> element (found ${versionCount})`);
  const valid = version !== null && parseSemver(version) !== null;
  if (versionCount === 1 && !valid) problems.push(`version '${version}' is not valid SemVer 2.0`);

  for (const p of repo.csprojs) {
    if (/<Version>|<PackageVersion>/.test(p.text)) problems.push(`${p.path}: sets its own version; only Directory.Build.props may`);
  }

  const packable = packableProjects(repo.csprojs);
  const ids = packable.map((p) => p.id).sort();
  if (packable.length !== PACKAGE_IDS.length || ids.join('|') !== [...PACKAGE_IDS].sort().join('|')) {
    const found = packable.map((p) => `${p.id ?? '(no PackageId)'} in ${p.path}`).join(', ') || 'none';
    problems.push(`exactly three projects must set IsPackable true with PackageIds ${PACKAGE_IDS.join(', ')} (found: ${found})`);
  }

  if (repo.changelogText === null) {
    problems.push('CHANGELOG.md is missing');
  } else {
    const entries = changelogEntries(repo.changelogText);
    const unreleased = entries.filter((e) => e.version === 'Unreleased');
    if (unreleased.length !== 1) problems.push(`CHANGELOG.md must have exactly one "## [Unreleased]" heading (found ${unreleased.length})`);
    else if (entries[0] !== unreleased[0]) problems.push('CHANGELOG.md: "## [Unreleased]" must be the first entry');
    for (const e of entries) {
      if (e.version === null) problems.push(`CHANGELOG.md: heading "${e.heading}" is not "## [Unreleased]" or "## [<SemVer>] - YYYY-MM-DD"`);
    }
    const dated = entries.filter((e) => e.date);
    for (let i = 1; i < dated.length; i++) {
      if (compareSemver(dated[i - 1].version, dated[i].version) <= 0) {
        problems.push(`CHANGELOG.md: ${dated[i].version} is listed after ${dated[i - 1].version}; entries go newest first`);
      }
    }
    if (valid) {
      for (const e of dated) {
        if (compareSemver(e.version, version) > 0) problems.push(`CHANGELOG.md: dated entry ${e.version} is newer than the version ${version}`);
      }
      if (release) {
        const own = datedEntry(entries, version);
        if (!own) problems.push(`CHANGELOG.md has no dated entry for ${version}`);
        else if (own.body === '') problems.push(`the CHANGELOG.md entry for ${version} is empty`);
      }
    }
  }

  if (tag !== undefined && valid && tag !== version) {
    problems.push(`tag '${tag}' does not equal the version '${version}' (tags carry no prefix)`);
  }
  return problems;
}

/** The SBOM asset names every release carries, one per package. */
export function sbomNames(version) {
  return PACKAGE_IDS.map((id) => `${id}.${version}.sbom.cdx.json`);
}

/**
 * Parses `git ls-remote --tags` output for `tag`: the tag's commit (the peeled `^{}` one for an
 * annotated tag) or null when the tag is not on the remote.
 */
export function parseLsRemoteTag(output, tag) {
  let direct = null;
  let peeled = null;
  for (const line of output.split(/\r?\n/)) {
    const [sha, ref] = line.trim().split(/\s+/);
    if (ref === `refs/tags/${tag}`) direct = sha;
    else if (ref === `refs/tags/${tag}^{}`) peeled = sha;
  }
  return { tagExists: direct !== null || peeled !== null, tagCommit: peeled ?? direct };
}

/**
 * Interprets a `gh release view <tag> --json assets` result (`{ error, status, stdout, stderr }`): the asset names, or
 * null when the release does not exist. Any other failure (auth, rate limit, network) throws instead of reading as "no release".
 */
export function parseReleaseView({ error, status, stdout, stderr }) {
  if (error) throw new VersionError(`cannot run gh: ${error.message}`);
  if (status !== 0) {
    if (/release not found/i.test(stderr ?? '')) return null;
    throw new VersionError(`cannot read the GitHub Release: ${(stderr ?? '').trim() || `exit code ${status}`}`);
  }
  try {
    return (JSON.parse(stdout).assets ?? []).map((a) => a.name);
  } catch {
    throw new VersionError('cannot read the GitHub Release: gh returned unparseable output');
  }
}

/**
 * The release decision. `facts`: `{ version, dated, tagExists, releaseAssets, packagesOnNuGet }`.
 * A release is needed exactly when the version is dated and it is not already fully released, meaning
 * the tag exists, the GitHub Release carries all three SBOMs, and all three packages are on NuGet.
 */
export function decideRelease(facts) {
  if (!facts.dated) return { release: false, reason: `version ${facts.version} is not dated in CHANGELOG.md, so this is not a release` };
  const assets = new Set(facts.releaseAssets ?? []);
  const missingSboms = sbomNames(facts.version).filter((n) => !assets.has(n));
  const missingPackages = PACKAGE_IDS.filter((id) => !facts.packagesOnNuGet?.[id]);
  const missing = [];
  if (!facts.tagExists) missing.push('the tag is not on the remote');
  if (missingSboms.length) missing.push(`the GitHub Release lacks ${missingSboms.join(', ')}`);
  if (missingPackages.length) missing.push(`NuGet lacks ${missingPackages.join(', ')}`);
  if (missing.length === 0) return { release: false, reason: `version ${facts.version} is already fully released` };
  return { release: true, reason: `version ${facts.version} is dated and not fully released: ${missing.join('; ')}` };
}
