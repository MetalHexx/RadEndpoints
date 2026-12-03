# Releasing

RadEndpoints, RadEndpoints.Testing and RadEndpoints.Cli share one version and release together. A release is one merge to `main`: the `release` workflow builds, tests and packs the commit, then publishes to nuget.org through trusted publishing (no API key exists), tags the commit and creates the GitHub Release with the SBOMs. Tags are created only by that workflow; the `release-tags` ruleset blocks everyone else.

## Releasing

1. Run `node tools/version.mjs bump prerelease` (or `bump <X.Y.Z>`). It sets the version in `Directory.Build.props` and dates the `[Unreleased]` section of `CHANGELOG.md`.
2. Open a pull request with the bump and merge it once `build` and `dependency-review` pass.
3. The `release` workflow runs on the merge. Approve the `release` deployment in the run. A merge whose version is not dated runs only the `decide` job and asks for no approval.

The run publishes the three packages with symbols, attests the packages' build provenance, tags the commit with the bare version (no `v`), and attaches one CycloneDX SBOM per package to the GitHub Release.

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
