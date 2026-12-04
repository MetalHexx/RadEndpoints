# Writing the changelog

`CHANGELOG.md` follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/). Each release's entry is also its GitHub Release body.

## Format

- **`## [Unreleased]`** appears exactly once and is the first entry. `node tools/version.mjs check` enforces it. Between releases it stays, empty or holding the next release's notes.
- **Release headings** read `## [<SemVer>] - YYYY-MM-DD`, newest first. Only `node tools/version.mjs bump` writes one: never hand-write or hand-date a heading.
- **Sections**, in this order and only when they have lines:
  - `### Added`
  - `### Changed`
  - `### Fixed`
  - `### Removed`
  - `### Security`

  Add `### Deprecated` before `Removed` when something still works but will go.

## Who reads it

Write for the people who consume the three packages, not for the maintainers.

- **Breaking changes first.** A breaking change starts with `**Breaking:**` and goes first in its section. Say what a consumer must do, for example "projects that pin an older FluentValidation must move to 12".
- **One bullet, one change.** Each bullet is a short bold lead and one plain sentence. Several commits for one change make one bullet.
- **Name the package.** Name it when the change is not to all three: `RadEndpoints.Testing`, or "the CLI".
- **Leave out the internals.** Tests, refactors and internal tooling stay out. A maintainer-facing change, such as CI or the release workflow, gets one short line at most.

## Gathering the changes

Read what reached `main` since the last tag:

```
git log --oneline $(git describe --tags --abbrev=0 origin/main)..origin/main
```

Also read the merged pull requests. Then write `[Unreleased]` from what changed for a consumer, not from the commit list.

## Previewing

- Before the bump, run `node tools/version.mjs notes --unreleased`.
- After the bump, run `node tools/version.mjs notes <version>`.

The output is exactly what the GitHub Release shows. Have the user read it before bumping.

## Example

From the `1.0.0-alpha.22` entry:

```markdown
### Changed

- **Breaking:** FluentValidation moves to 12.x. It reaches consumers transitively, so projects that pin an older FluentValidation must move to 12.
- `RadEndpoints.Testing` now depends on NSubstitute 6.x; projects that pin NSubstitute 5 must move to 6.

### Fixed

- Mapping endpoints from more than one host in the same process (for example parallel `WebApplicationFactory` test hosts) is now thread-safe. It could previously throw `InvalidOperationException` from the route cache.
```
