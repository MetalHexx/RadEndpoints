# Releasing

RadEndpoints, RadEndpoints.Testing and RadEndpoints.Cli share one version and release together. A release is one merge to `main`: the `release` workflow builds, tests and packs the commit, then publishes to nuget.org through trusted publishing (no API key exists), tags the commit and creates the GitHub Release with the SBOMs. Tags are created by that workflow. The `release-tags` ruleset makes every tag immutable (no update or delete, and no bypass), but it does not restrict who may create one; see the tracked exception in `.github/settings/README.md`.

## Releasing

1. Run `node tools/version.mjs bump prerelease` (or `bump <X.Y.Z>`). It sets the version in `Directory.Build.props` and dates the `[Unreleased]` section of `CHANGELOG.md`.
2. Open a pull request with the bump and merge it once `build` and `dependency-review` pass.
3. The `release` workflow runs on the merge. Approve the `release` deployment in the run. A merge whose version is not dated runs only the `decide` job and asks for no approval.

The run publishes the three packages with symbols, attests the packages' build provenance, tags the commit with the bare version (no `v`), and attaches one CycloneDX SBOM per package to the GitHub Release.

## First release: after the merge

The `1.0.0-alpha.22` bump is already in the final pull request. Its merge starts the first real release:

1. Mark the final pull request ready and merge it with a merge commit once `build` and `dependency-review` are green. Evidence: the pull request shows as merged by a merge commit, with both checks passing.
2. The `release` run shows `decide` with `release:true` and waits for approval. Before approving, the owner signs in at nuget.org, opens Trusted Publishing and confirms the policy "RadEndpoints release (GitHub Actions)" is Active for `MetalHexx/RadEndpoints`, workflow `release.yml`, environment `release`, covering `RadEndpoints`, `RadEndpoints.Testing` and `RadEndpoints.Cli`. Then the owner approves the `release` deployment. Evidence: the `decide` job output is `release:true`, and the run proceeds after the approval.
3. Afterwards check each of the following:
   - The tag `1.0.0-alpha.22` sits on the merge commit. Evidence: `git rev-parse 1.0.0-alpha.22^{commit}` matches the merge commit.
   - The GitHub Release "RadEndpoints 1.0.0-alpha.22" is a pre-release with the three CycloneDX SBOMs and the changelog notes attached.
   - `gh attestation verify <nupkg> -R MetalHexx/RadEndpoints` passes for each `.nupkg` in the run's `release-1.0.0-alpha.22` artifact, fetched with `gh run download`. Never verify the copy downloaded from nuget.org: its repository signature (`.signature.p7s`) changes the file hash, so verification fails even when the release is fine.
   - All three packages, and their symbol packages, show `1.0.0-alpha.22` on nuget.org.
   - A fresh `dotnet add package RadEndpoints --version 1.0.0-alpha.22` restores.
4. If a step fails partway, open the same run and choose **Re-run failed jobs**. Do not start a new run.

## Pinned on purpose

Two test packages are deliberately not at their newest major version. Dependabot is told to skip the FluentAssertions major bump; see the comments in `Directory.Packages.props`.

- **FluentAssertions stays on 6.12.x.** 8.x appears to carry commercial license terms, and the public assertions of `RadEndpoints.Testing` extend 6.x types.
- **xunit stays on the latest v2.** Moving to xunit v3 is a separate migration, so `dotnet list package --deprecated` reporting xunit as legacy is expected.

## Rehearsing

`gh workflow run release.yml -f rehearse=true` builds, tests, packs and generates SBOMs on `main` and publishes nothing. It never waits for an approval.

## Finishing a half-finished release

Open the original run and choose **Re-run failed jobs**. That keeps the release commit's SHA, and every step is safe to repeat: the tag is reused when it is at that SHA, `--skip-duplicate` skips packages already on nuget.org, and the GitHub Release is updated rather than recreated.

Do not start a new `workflow_dispatch` run with `rehearse` off once `main` has moved on: the tag step correctly stops with "already exists at ... not at ...".

## A stuck tag

A tag can exist while nothing was published, when the fix needs a new commit. Either:

- bump to the next prerelease (`node tools/version.mjs bump prerelease`) and release that, or
- have the repository owner temporarily lift the `release-tags` ruleset, delete the tag, and restore the ruleset with `node tools/github-settings.mjs apply`.

## The unlisted CLI 1.0.0

`RadEndpoints.Cli` has an old, **unlisted** `1.0.0` on nuget.org (2024-04-29) that sorts above every `1.0.0-alpha.N`. It must stay unlisted. Users install the CLI with `--prerelease` or an explicit `--version`, for example `dotnet tool install -g RadEndpoints.Cli --prerelease`.

## Repository settings

The rulesets, Actions permissions and `release` environment this flow relies on are defined in [`.github/settings`](.github/settings/README.md).
