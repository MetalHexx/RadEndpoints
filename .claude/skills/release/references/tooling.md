# Release tooling

The commands and workflows a release relies on, and what each one checks.

## One version for three packages

`RadEndpoints`, `RadEndpoints.Testing` and `RadEndpoints.Cli` share one version, written in one place: the `<Version>` element in `Directory.Build.props`. The version is used for:
- the three packages, including the CLI tool;
- the tag, which is the bare version with no `v` prefix;
- the GitHub Release title, "RadEndpoints <version>";
- the dated changelog heading.

`node tools/version.mjs check` fails when:
- a `.csproj` sets its own `<Version>` or `<PackageVersion>`;
- anything other than exactly those three projects is packable;
- the changelog is out of shape.

CI runs `check` on every push and pull request. The release build runs `check --release --tag <version>`.

## `tools/version.mjs`

```
node tools/version.mjs show [--json]
node tools/version.mjs check [--release] [--tag <tag>]
node tools/version.mjs bump <X.Y.Z[-label.N] | prerelease> [--date YYYY-MM-DD] [--dry-run]
node tools/version.mjs notes <version> | --unreleased
node tools/version.mjs release-state [--json] [--offline]
```

- **`show`** prints the version, the tag, whether `CHANGELOG.md` dates it, the date, and whether it is a prerelease.
- **`check`** checks that the version, the projects and the changelog agree.
  - `--release` also requires a dated, non-empty entry for the version.
  - `--tag` requires the tag to equal the version exactly.
- **`bump`** sets the new version and dates the `[Unreleased]` section. It writes only `Directory.Build.props` and `CHANGELOG.md`, then re-runs `check`.
  - `prerelease` raises the last numeric part, so `1.0.0-alpha.22` becomes `1.0.0-alpha.23`.
  - An exact version must be newer than the current one. It may equal the current version only while that version is not yet dated, which is how a release is prepared on the version already in `Directory.Build.props`.
  - The new version must be newer than the newest dated changelog entry.
  - It refuses when `[Unreleased]` is empty.
  - `--date` defaults to today.
  - `--dry-run` reports what it would do and writes nothing.
- **`notes`** prints a dated entry's body, or `[Unreleased]`'s body. It drops link-reference lines. That text is the GitHub Release body.
- **`release-state`** decides whether this version still needs publishing.
  - It reads the tag on `origin` (`git ls-remote`), the GitHub Release's assets (`gh release view`), and each package's versions on nuget.org.
  - It prints `release` or `no release`, with the reason.
  - `--json` adds the facts: `tagExists`, `tagCommit`, `releaseExists`, `releaseAssets` and `packagesOnNuGet`.
  - `--offline` skips the remote reads.
  - The answer is `release` when the version is dated and any of these is missing: the tag, one of the three SBOMs on the Release, or one of the three packages on nuget.org.

## `.github/workflows/release.yml`

- **Triggers.** It runs on a push to `main`, and on a manual run (`workflow_dispatch`) with a `rehearse` input. Every job runs only on `main`.
- **One at a time.** The `release` concurrency group serializes runs and never cancels one in progress.
- **Jobs.**
  - **`decide`** runs `release-state --json` and outputs `version`, `tag`, `dated`, `release` and `rehearse`. It holds no environment, so a merge that is not a release never asks for approval.
  - **`build`** runs only for a release or a rehearsal. It checks the version, restores in locked mode, builds, runs the four test projects, and packs (3 `.nupkg` and 3 `.snupkg`, or it fails). It then makes one CycloneDX SBOM per package and writes `NOTES.md`. It uploads everything as the artifact `release-<version>`.
  - **`publish`** runs only for a real release, never a rehearsal. It uses the `release` environment, so the owner must approve it. It is the only job with write access. In order, it:
    1. attests the build provenance of the `.nupkg` files;
    2. logs in to nuget.org with `NuGet/login`, which is trusted publishing, so no API key is stored. This comes before the tag, so a login failure leaves no tag behind;
    3. tags the commit. If the tag already exists at this commit it is reused; if it exists anywhere else, the step fails;
    4. pushes the `.nupkg` and `.snupkg` files with `--skip-duplicate`;
    5. creates the GitHub Release with the SBOMs and `NOTES.md`. If the Release already exists, it re-uploads the SBOMs with `--clobber`.
- **Do not rename.** The nuget.org trusted-publishing policy names the workflow file `release.yml` and the environment `release`. Renaming either one breaks publishing.

## `.github/workflows/ci.yml`

- **`build`** runs on every push to `main` and every pull request. It runs:
  - `version.mjs check` and the tool tests;
  - a locked restore, the build and the four test projects;
  - a pack (3 + 3 files) and the SBOMs.

  It uploads them as `build-output`.
- **`dependency-review`** runs on pull requests.

The `main` ruleset requires both checks, and requires the branch to be up to date with `main` before merging.

## Local scripts

- **`pwsh tools/verify-local-feed.ps1`** proves the packages the way a consumer gets them. It:
  - packs into `artifacts/local-feed`;
  - runs the reference API tests against the packages on net11 and net10;
  - installs the CLI from the feed and scaffolds into a fresh web project that must build clean;
  - runs the benchmark once.

  Options: `-SkipNet10`, `-SkipBenchmark` (for quick re-runs only) and `-ReportPath <file>`.
- **`pwsh build-local-packages.ps1`** packs the three packages into `local-packages/` with a `<version>.local.<timestamp>` version. Options: `-PackageVersion`, `-AssemblyVersion` and `-OutputPath`.

## Repository settings

```
node tools/github-settings.mjs plan     # read-only diff of the live settings against .github/settings
node tools/github-settings.mjs apply    # create or update the two rulesets and the Actions permissions
node tools/github-settings.mjs verify   # plan, plus the settings already enabled; exit 1 on any drift
```

- `apply` writes only the `main` and `release-tags` rulesets and the Actions permissions. It needs the owner's go.
- The `release` environment is verified, never written.
- **A tracked exception.** `release-tags` makes a tag immutable once it exists: no update and no delete. It does not restrict who can create a tag, which stays limited to people with write access plus the release workflow.

[`.github/settings/README.md`](../../../../.github/settings/README.md) has the details.
