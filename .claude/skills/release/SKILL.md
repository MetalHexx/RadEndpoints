---
name: release
description: Cut a release of RadEndpoints, RadEndpoints.Testing and RadEndpoints.Cli, which share one version. See where the release stands, pick the version with the user, write the changelog and have the user review the notes, bump and check, rehearse the release workflow, merge on the user's go, have the owner approve the deployment, and verify what was published. Also finishes a half-finished release, fixes a stuck tag and checks release state. Use when the user wants to release, publish, ship or tag a version, bump the version, write the changelog or release notes, rehearse the release workflow, or asks whether a version is released.
---

# release

How a release works here:

- **One version.** The three packages share one version: the single `<Version>` in `Directory.Build.props`.
- **The signal is a dated entry.** A dated `## [<version>] - YYYY-MM-DD` entry in `CHANGELOG.md` marks that version as a release.
- **Merging starts it.** A merge to `main` runs `.github/workflows/release.yml`: `decide`, then `build`, then `publish`.
- **The owner approves.** `publish` waits for the repository owner to approve the `release` environment.
- **What publishing does.** It pushes the three packages and their symbols to nuget.org through trusted publishing, so no API key exists. It tags the merge commit with the bare version, with no `v`. It creates the GitHub Release "RadEndpoints <version>" with one SBOM per package, marked pre-release when the version has a `-`.

A person can follow these steps by hand. An agent follows them with the user, and stops wherever a step needs the user or the owner.

| Need | Reference |
|---|---|
| The commands, the workflows and what each one checks | [references/tooling.md](references/tooling.md) |
| How to write the changelog entry | [references/changelog.md](references/changelog.md) |
| When a release goes wrong | [references/recovery.md](references/recovery.md) |

## Always

- **Merging starts a release.** Merging a dated version into `main` releases it, and a version on nuget.org can never be reused. Never mark the pull request ready, merge it, or push to `main` without the user's explicit go for this release.
- **Only the owner approves.** Only the repository owner approves the `release` deployment. An agent never approves it, and never changes anything on nuget.org.
- **Publish only through `release.yml`.** Never run `dotnet nuget push` by hand. There is no API key, by design.
- **Tags.** Never move or delete a published tag. Tags carry no `v` prefix.
- **Settings.** `node tools/github-settings.mjs apply` changes the repository's rulesets. Run it only on the owner's go.

## Steps

### 1. See where things stand

Run these:

```
git fetch origin --tags
git status --short --branch
gh pr list --author @me
node tools/version.mjs show
node tools/version.mjs release-state
git log --oneline $(git describe --tags --abbrev=0 origin/main)..origin/main
```

They show the current branch and any open pull request. They also show the version, whether it is dated, and whether it still needs publishing. The last command lists what has reached `main` since the last tag.

- If you're on `main`, create a branch first.
- If `show` reports `dated: true` and `release-state` says `release`, the release was prepared earlier. Read its entry with `node tools/version.mjs notes <version>`, then go to the checks in step 4.
- If `release-state` reports a half-finished release, the tag or some packages exist but not all. Go to [references/recovery.md](references/recovery.md).

### 2. Pick the version, with the user

- `node tools/version.mjs bump prerelease` raises the last number: `1.0.0-alpha.22` becomes `1.0.0-alpha.23`.
- `node tools/version.mjs bump X.Y.Z[-label.N]` sets an exact version. Use it to leave the alpha line or to cut a stable release. It must be newer than the current version.

A breaking change is called out in the changelog whatever the number says.

### 3. Write the changelog, and have the user review it

1. Rewrite the `## [Unreleased]` section of `CHANGELOG.md` for the packages' consumers, following [references/changelog.md](references/changelog.md).
2. Preview it with `node tools/version.mjs notes --unreleased`. That text becomes the GitHub Release body.
3. Show the user the preview and wait for their OK before bumping.

### 4. Bump and check

1. Run `node tools/version.mjs bump <target> --dry-run`, then the same command without `--dry-run`. It writes only `Directory.Build.props` and `CHANGELOG.md`, and dates the `[Unreleased]` section with today's date (`--date YYYY-MM-DD` overrides it).
2. Run `node tools/version.mjs check --release --tag <version>`, which must pass. Then run `node tools/version.mjs release-state`, which must say `release`.
3. Run the same checks CI runs:

   ```
   dotnet restore MinimalApiPoc.sln --locked-mode
   dotnet build -c Release --no-restore
   dotnet test MinimalApi.Tests.Unit -c Release --no-build
   dotnet test MinimalApi.Tests.Integration -c Release --no-build
   dotnet test RadEndpoints.Testing.Tests -c Release --no-build
   dotnet test RadEndpoints.Cli.Tests -c Release --no-build
   node --test "tools/**/*.test.mjs"
   dotnet pack -c Release --no-build -o artifacts/packages
   ```

   `pack` must produce 3 `.nupkg` and 3 `.snupkg` files.
4. When target frameworks, packaging or the CLI changed, also run `pwsh tools/verify-local-feed.ps1`. It installs the packages the way a consumer gets them.
5. Commit as `chore: release <version>` and push. Open the pull request as a draft, or update it.

**Expected during checks.** Two test packages are pinned on purpose, and `Directory.Packages.props` records why:

- `dotnet list package --deprecated` reports xunit as legacy. The repo stays on xunit v2, because v3 is a separate migration.
- FluentAssertions stays on 6.12.x. Version 8.x carries commercial license terms, and the public assertions in `RadEndpoints.Testing` extend 6.x types. Dependabot skips its major updates.

### 5. Rehearse, when the release path changed

Rehearse when `release.yml`, `ci.yml`, `tools/version.mjs` or the packaging changed since the last release. A rehearsal runs on `main` only, so those changes reach `main` through their own pull request first.

```
gh workflow run release.yml --ref main -f rehearse=true
```

Expected:
- `decide` reports `rehearse: true`;
- `build` passes;
- `publish` is skipped;
- the run's `release-<version>` artifact holds 3 `.nupkg`, 3 `.snupkg`, 3 SBOMs and `NOTES.md`.

A rehearsal never asks for approval and publishes nothing.

### 6. Merge, on the user's go

Merge only when all of these hold:
- `build` and `dependency-review` are green on the pull request;
- the branch is up to date with `main`, which the `main` ruleset requires;
- the user has reviewed the notes;
- the user has given the go for this release.

Then mark the pull request ready and merge it with a merge commit:

```
gh pr ready <number>
gh pr merge <number> --merge
```

The user can do this themselves, or tell the agent to.

### 7. The owner approves the deployment

Find the run and watch it:

```
gh run list --workflow release.yml --limit 1
gh run watch <run-id>
```

`decide` must report `release: true`. `publish` then waits for approval.

**The policy check.** Re-read the nuget.org policy before the first release, and whenever the policy, the workflow file name or the environment changed.
- The owner signs in at nuget.org and opens **Trusted Publishing**.
- The policy "RadEndpoints release (GitHub Actions)" must be Active for `MetalHexx/RadEndpoints`, workflow `release.yml` and environment `release`.
- It must cover `RadEndpoints`, `RadEndpoints.Testing` and `RadEndpoints.Cli`.

Then the owner opens the run on GitHub, chooses **Review deployments**, and approves `release`.

### 8. Verify the result

When `publish` is green, check each of these:

- **The tag is on the merge commit.** Run `git fetch origin --tags`, then `git rev-parse <version>^{commit}`. It must equal the merge commit.
- **The GitHub Release is right.** `gh release view <version>` shows "RadEndpoints <version>", marked pre-release when the version has a `-`, with the three `.sbom.cdx.json` files and the changelog notes.
- **The packages are attested.** Run `gh run download <run-id> -n release-<version> -D <folder>`. Then, for each `<folder>/packages/*.nupkg`, run `gh attestation verify <file> -R MetalHexx/RadEndpoints`. Never verify a copy downloaded from nuget.org: its repository signature (`.signature.p7s`) changes the file's hash, so verification fails even when the release is fine.
- **Nothing is left to publish.** `node tools/version.mjs release-state` says `no release: version <version> is already fully released`. nuget.org can take some minutes to index a new version.
- **A consumer can get the packages.** In a fresh `dotnet new web` project, `dotnet add package RadEndpoints --version <version>` restores. The CLI installs with `dotnet tool install RadEndpoints.Cli --version <version> --tool-path <folder>`.

If any check fails, see [references/recovery.md](references/recovery.md).
