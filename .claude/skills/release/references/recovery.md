# When a release goes wrong

Start with `node tools/version.mjs release-state --json`. It shows what exists: the tag, the GitHub Release and its SBOMs, and each package on nuget.org. It also says whether the version still needs publishing.

## The merge did not start a release

`decide` reported `release: false`. Its reason tells you why:

- **"not dated".** The version has no dated changelog entry, so the merge was not a release. Prepare the release in a new pull request (steps 2 to 4 of the skill).
- **"already fully released".** There is nothing left to do.

## A half-finished release

`publish` failed partway, for example after the tag but before every package was pushed.

1. Fix the cause. For example, the owner corrects the nuget.org trusted-publishing policy.
2. Open the **original run** and choose **Re-run failed jobs**. That keeps the release commit's SHA, and every step is safe to repeat:
   - the tag is reused when it is already at that SHA;
   - `--skip-duplicate` skips packages already on nuget.org;
   - an existing GitHub Release gets its SBOMs re-uploaded rather than being recreated.

Do not start a new manual run with `rehearse` off once `main` has moved on. The tag step correctly stops with "already exists at ... not at ...".

**A login failure.** If `publish` failed at "Log in to nuget.org", the trust policy did not match. No tag was made, because login runs first. The owner checks the policy on nuget.org: repository `MetalHexx/RadEndpoints`, workflow `release.yml`, environment `release`. Then re-run the failed jobs.

## A stuck tag

A tag exists, nothing was published, and the fix needs a new commit. A tag cannot be moved, so either:

- **Ship the next version.** Bump to the next prerelease (`node tools/version.mjs bump prerelease`) and release that; or
- **Delete the tag, with the owner.** On the owner's go, the owner temporarily lifts the `release-tags` ruleset, deletes the tag, and restores the ruleset with `node tools/github-settings.mjs apply`. Then run `node tools/github-settings.mjs verify`, which must pass.

## A broken release on nuget.org

A version on nuget.org is permanent and can never be reused. Ship the fix as the next version.

Unlisting a version hides it from search. It is the owner's call, made on nuget.org. The trusted-publishing policy cannot unlist, by design.

## The unlisted CLI 1.0.0

`RadEndpoints.Cli` has an old, **unlisted** `1.0.0` on nuget.org, from 2024-04-29. It sorts above every `1.0.0-alpha.N`, so it must stay unlisted.

Users install the CLI with `--prerelease` or an explicit `--version`, for example:

```
dotnet tool install -g RadEndpoints.Cli --prerelease
```

## Settings drift

`node tools/github-settings.mjs verify` exits 1 when a live setting differs from `.github/settings`.

1. Run `node tools/github-settings.mjs plan` to see the difference.
2. Run `node tools/github-settings.mjs apply` only on the owner's go.
