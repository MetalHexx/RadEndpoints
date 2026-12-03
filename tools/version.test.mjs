import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PACKAGE_IDS,
  VersionError,
  changelogEntries,
  checkRepo,
  compareSemver,
  decideRelease,
  incrementPrerelease,
  nextVersion,
  parseLsRemoteTag,
  parseReleaseView,
  parseSemver,
  readPropsVersion,
  releaseChangelog,
  sbomNames,
  writePropsVersion,
} from './lib/version-core.mjs';

const props = (version = '1.0.0-alpha.22') => `<Project>\n  <PropertyGroup>\n    <Version>${version}</Version>\n  </PropertyGroup>\n</Project>\n`;
const packable = (id) => ({
  path: `${id}/${id}.csproj`,
  text: `<Project><PropertyGroup><IsPackable>true</IsPackable><PackageId>${id}</PackageId></PropertyGroup></Project>`,
});
const plain = (name) => ({ path: `${name}/${name}.csproj`, text: '<Project><PropertyGroup><IsPackable>false</IsPackable></PropertyGroup></Project>' });
const csprojs = () => [...PACKAGE_IDS.map(packable), plain('MinimalApi')];
const changelog = `# Changelog\n\nPreamble.\n\n## [Unreleased]\n\n### Added\n\n- A thing\n\n## [1.0.0-alpha.21] - 2026-11-01\n\n### Added\n\n- Older\n`;
const healthy = () => ({ propsText: props(), csprojs: csprojs(), changelogText: changelog });

describe('SemVer', () => {
  it('parses core, prerelease and build parts', () => {
    assert.deepEqual(parseSemver('1.2.3-alpha.4+sha.5'), { major: 1, minor: 2, patch: 3, prerelease: ['alpha', '4'], build: 'sha.5' });
  });

  it('rejects invalid versions', () => {
    for (const bad of ['1.0', 'v1.0.0', '01.0.0', '1.0.0-', '1.0.0-01', '1.0.0-a..b', '', null]) assert.equal(parseSemver(bad), null, String(bad));
  });

  it('orders per SemVer 2.0, comparing numeric identifiers numerically', () => {
    const ascending = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.9', '1.0.0-alpha.10', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-rc.1', '1.0.0', '1.0.1'];
    for (let i = 1; i < ascending.length; i++) {
      assert.ok(compareSemver(ascending[i - 1], ascending[i]) < 0, `${ascending[i - 1]} < ${ascending[i]}`);
      assert.ok(compareSemver(ascending[i], ascending[i - 1]) > 0);
    }
    assert.equal(compareSemver('1.0.0+a', '1.0.0+b'), 0);
  });
});

describe('prerelease increment and nextVersion', () => {
  it('increments the trailing numeric identifier', () => {
    assert.equal(incrementPrerelease('1.0.0-alpha.22'), '1.0.0-alpha.23');
    assert.equal(incrementPrerelease('1.0.0-alpha.9'), '1.0.0-alpha.10');
  });

  it('refuses a version with nothing to increment', () => {
    assert.throws(() => incrementPrerelease('1.0.0'), /no trailing numeric/);
    assert.throws(() => incrementPrerelease('1.0.0-alpha'), /no trailing numeric/);
  });

  it('accepts an exact newer version and rejects an older one', () => {
    assert.equal(nextVersion('1.0.0-alpha.22', '1.0.0-beta.1'), '1.0.0-beta.1');
    assert.equal(nextVersion('1.0.0-alpha.22', 'prerelease'), '1.0.0-alpha.23');
    assert.throws(() => nextVersion('1.0.0-alpha.22', '1.0.0-alpha.9'), /not newer/);
    assert.throws(() => nextVersion('1.0.0-alpha.22', 'banana'), /not 'prerelease'/);
  });

  it('allows the current version only while it is undated', () => {
    assert.equal(nextVersion('1.0.0-alpha.22', '1.0.0-alpha.22', { allowEqual: true }), '1.0.0-alpha.22');
    assert.throws(() => nextVersion('1.0.0-alpha.22', '1.0.0-alpha.22'), /not newer/);
  });
});

describe('Directory.Build.props version', () => {
  it('reads and rewrites the single element, keeping the rest', () => {
    assert.equal(readPropsVersion(props()), '1.0.0-alpha.22');
    assert.equal(writePropsVersion(props(), '1.0.0-alpha.23'), props('1.0.0-alpha.23'));
  });

  it('reads nothing when there are zero or several elements', () => {
    assert.equal(readPropsVersion('<Project/>'), null);
    assert.equal(readPropsVersion('<Version>1.0.0</Version><Version>1.0.1</Version>'), null);
  });
});

describe('changelog parsing', () => {
  it('lists headings with dates and bodies, ignoring link references', () => {
    const entries = changelogEntries(`${changelog}\n[Unreleased]: https://example.test/compare\n`);
    assert.deepEqual(entries.map((e) => [e.version, e.date]), [['Unreleased', null], ['1.0.0-alpha.21', '2026-11-01']]);
    assert.equal(entries[0].body, '### Added\n\n- A thing');
    assert.equal(entries[1].body, '### Added\n\n- Older');
  });

  it('marks malformed headings as null versions', () => {
    const entries = changelogEntries('## [Unreleased]\n\n## [1.0] - 2026-01-01\n\n## [1.0.0] - 2026-13-45\n\n## Notes\n');
    assert.deepEqual(entries.map((e) => e.version), ['Unreleased', null, null, null]);
  });
});

describe('releaseChangelog (bump text)', () => {
  it('moves the Unreleased body under the new dated heading and leaves an empty Unreleased', () => {
    const { text, moved } = releaseChangelog(changelog, '1.0.0-alpha.22', '2026-12-04');
    const entries = changelogEntries(text);
    assert.deepEqual(entries.map((e) => [e.version, e.date]), [['Unreleased', null], ['1.0.0-alpha.22', '2026-12-04'], ['1.0.0-alpha.21', '2026-11-01']]);
    assert.equal(entries[0].body, '');
    assert.equal(entries[1].body, '### Added\n\n- A thing');
    assert.equal(entries[2].body, '### Added\n\n- Older');
    assert.equal(moved, 3);
    assert.ok(text.startsWith('# Changelog\n\nPreamble.\n\n## [Unreleased]\n\n## [1.0.0-alpha.22] - 2026-12-04\n'));
  });

  it('keeps CRLF line endings', () => {
    const { text } = releaseChangelog(changelog.replaceAll('\n', '\r\n'), '1.0.0', '2026-12-04');
    assert.ok(!/(?<!\r)\n/.test(text));
  });

  it('throws when Unreleased is empty or missing', () => {
    assert.throws(() => releaseChangelog('# C\n\n## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n\n- x\n', '1.0.1', '2026-12-04'), /empty/);
    assert.throws(() => releaseChangelog('# C\n', '1.0.1', '2026-12-04'), /no "## \[Unreleased\]"/);
  });
});

describe('checkRepo', () => {
  const problemsFor = (patch, options) => checkRepo({ ...healthy(), ...patch }, options);

  it('passes a healthy repo', () => {
    assert.deepEqual(problemsFor({}), []);
  });

  it('flags an invalid or duplicated version', () => {
    assert.match(problemsFor({ propsText: props('1.0') }).join('\n'), /not valid SemVer/);
    assert.match(problemsFor({ propsText: '<Project/>' }).join('\n'), /exactly one <Version> element \(found 0\)/);
    assert.match(problemsFor({ propsText: props() + props() }).join('\n'), /found 2/);
  });

  it('flags a project that sets its own version', () => {
    const bad = { path: 'X/X.csproj', text: '<Project><PropertyGroup><Version>1.0.0</Version></PropertyGroup></Project>' };
    assert.match(problemsFor({ csprojs: [...csprojs(), bad] }).join('\n'), /X\/X\.csproj: sets its own version/);
  });

  it('flags a wrong set of packable projects', () => {
    assert.match(problemsFor({ csprojs: csprojs().slice(1) }).join('\n'), /exactly three projects/);
    assert.match(problemsFor({ csprojs: [...csprojs(), packable('Extra')] }).join('\n'), /exactly three projects/);
    const noId = { path: 'RadEndpoints.Cli/RadEndpoints.Cli.csproj', text: '<Project><PropertyGroup><IsPackable>true</IsPackable></PropertyGroup></Project>' };
    assert.match(problemsFor({ csprojs: [packable('RadEndpoints'), packable('RadEndpoints.Testing'), noId] }).join('\n'), /no PackageId/);
  });

  it('flags missing, duplicate and misplaced Unreleased headings', () => {
    assert.match(problemsFor({ changelogText: null }).join('\n'), /CHANGELOG\.md is missing/);
    assert.match(problemsFor({ changelogText: '# C\n' }).join('\n'), /exactly one "## \[Unreleased\]" heading \(found 0\)/);
    assert.match(problemsFor({ changelogText: `${changelog}\n## [Unreleased]\n` }).join('\n'), /found 2/);
    assert.match(problemsFor({ changelogText: '## [1.0.0-alpha.21] - 2026-11-01\n\n- x\n\n## [Unreleased]\n' }).join('\n'), /must be the first entry/);
  });

  it('flags malformed dated headings', () => {
    assert.match(problemsFor({ changelogText: `${changelog}\n## [1.0.0-alpha.20] 2026-10-01\n` }).join('\n'), /is not "## \[Unreleased\]" or/);
  });

  it('flags entries out of order and entries newer than the version', () => {
    const unordered = `## [Unreleased]\n\n## [1.0.0-alpha.20] - 2026-10-01\n\n- a\n\n## [1.0.0-alpha.21] - 2026-11-01\n\n- b\n`;
    assert.match(problemsFor({ changelogText: unordered }).join('\n'), /newest first/);
    const newer = `## [Unreleased]\n\n## [1.0.0-alpha.23] - 2026-11-01\n\n- b\n`;
    assert.match(problemsFor({ changelogText: newer }).join('\n'), /newer than the version/);
  });

  it('with release, needs a dated non-empty entry for the version', () => {
    assert.match(problemsFor({}, { release: true }).join('\n'), /no dated entry for 1\.0\.0-alpha\.22/);
    const empty = '## [Unreleased]\n\n## [1.0.0-alpha.22] - 2026-12-04\n';
    assert.match(problemsFor({ changelogText: empty }, { release: true }).join('\n'), /is empty/);
    const dated = '## [Unreleased]\n\n## [1.0.0-alpha.22] - 2026-12-04\n\n- x\n';
    assert.deepEqual(problemsFor({ changelogText: dated }, { release: true }), []);
  });

  it('requires the tag to equal the version exactly', () => {
    assert.deepEqual(problemsFor({}, { tag: '1.0.0-alpha.22' }), []);
    assert.match(problemsFor({}, { tag: 'v1.0.0-alpha.22' }).join('\n'), /does not equal the version/);
  });
});

describe('parseLsRemoteTag', () => {
  it('reports a missing tag', () => {
    assert.deepEqual(parseLsRemoteTag('', '1.0.0'), { tagExists: false, tagCommit: null });
  });

  it('reports a lightweight tag commit', () => {
    assert.deepEqual(parseLsRemoteTag('aaa\trefs/tags/1.0.0\n', '1.0.0'), { tagExists: true, tagCommit: 'aaa' });
  });

  it('prefers the peeled commit of an annotated tag and ignores other tags', () => {
    const out = 'tag1\trefs/tags/1.0.0\nbbb\trefs/tags/1.0.0^{}\nccc\trefs/tags/1.0.0-rc.1\n';
    assert.deepEqual(parseLsRemoteTag(out, '1.0.0'), { tagExists: true, tagCommit: 'bbb' });
  });
});

describe('parseReleaseView', () => {
  const ok = (assets) => ({ status: 0, stdout: JSON.stringify({ assets }), stderr: '' });

  it('returns the asset names of an existing release', () => {
    assert.deepEqual(parseReleaseView(ok([{ name: 'a.json' }, { name: 'b.json' }])), ['a.json', 'b.json']);
  });

  it('reads a release that does not exist as absent', () => {
    assert.equal(parseReleaseView({ status: 1, stdout: '', stderr: 'release not found\n' }), null);
  });

  it('throws on any other gh failure instead of reading it as no release', () => {
    assert.throws(() => parseReleaseView({ status: 1, stdout: '', stderr: 'HTTP 403: API rate limit exceeded' }), VersionError);
    assert.throws(() => parseReleaseView({ error: new Error('spawn gh ENOENT') }), VersionError);
    assert.throws(() => parseReleaseView({ status: 0, stdout: 'not json', stderr: '' }), VersionError);
  });
});

describe('decideRelease', () => {
  const version = '1.0.0-alpha.22';
  const onNuGet = (...ids) => Object.fromEntries(PACKAGE_IDS.map((id) => [id, ids.includes(id)]));
  const facts = (over) => ({ version, dated: true, tagExists: false, releaseAssets: [], packagesOnNuGet: onNuGet(), ...over });

  it('is not a release when the version is not dated, whatever else is true', () => {
    const result = decideRelease(facts({ dated: false }));
    assert.equal(result.release, false);
    assert.match(result.reason, /not dated/);
  });

  it('releases a dated version with nothing published', () => {
    const result = decideRelease(facts());
    assert.equal(result.release, true);
    assert.match(result.reason, /tag is not on the remote/);
  });

  it('releases when partly published', () => {
    assert.equal(decideRelease(facts({ tagExists: true, packagesOnNuGet: onNuGet(...PACKAGE_IDS) })).release, true);
    assert.equal(decideRelease(facts({ tagExists: true, releaseAssets: sbomNames(version).slice(0, 2), packagesOnNuGet: onNuGet(...PACKAGE_IDS) })).release, true);
    assert.equal(decideRelease(facts({ tagExists: true, releaseAssets: sbomNames(version), packagesOnNuGet: onNuGet('RadEndpoints', 'RadEndpoints.Testing') })).release, true);
    assert.equal(decideRelease(facts({ tagExists: false, releaseAssets: sbomNames(version), packagesOnNuGet: onNuGet(...PACKAGE_IDS) })).release, true);
  });

  it('does not release when tag, all three SBOMs and all three packages exist', () => {
    const result = decideRelease(facts({ tagExists: true, releaseAssets: [...sbomNames(version), 'extra.zip'], packagesOnNuGet: onNuGet(...PACKAGE_IDS) }));
    assert.equal(result.release, false);
    assert.match(result.reason, /fully released/);
  });
});

describe('sbomNames', () => {
  it('names one CycloneDX JSON per package', () => {
    assert.deepEqual(sbomNames('1.0.0-alpha.22'), [
      'RadEndpoints.1.0.0-alpha.22.sbom.cdx.json',
      'RadEndpoints.Testing.1.0.0-alpha.22.sbom.cdx.json',
      'RadEndpoints.Cli.1.0.0-alpha.22.sbom.cdx.json',
    ]);
  });
});
