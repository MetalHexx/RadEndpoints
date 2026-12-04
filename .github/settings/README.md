# GitHub settings

The JSON files here are the desired state of the repository's GitHub-side settings, and the single source of truth. `tools/github-settings.mjs` compares the live repository with them through the GitHub CLI (`gh`, signed in as a repository admin). It compares only the fields a definition sets, so ids, timestamps and links the server adds are ignored.

| File | What it defines | Applied by the tool |
|------|-----------------|---------------------|
| `ruleset-main.json` | The `main` branch ruleset: no deletion or force push, pull requests required, `build` and `dependency-review` required and up to date, no bypass actors | Yes |
| `ruleset-tags.json` | The `release-tags` ruleset: no tag can be updated or deleted once created, with no bypass actors (see the tag-creation exception below) | Yes |
| `actions-permissions.json` | Actions enabled, SHA pinning required, read-only workflow token, workflows cannot approve pull requests | Yes |
| `environment-release.json` | The `release` environment: deploys from `main` only, the owner approves, administrators cannot bypass | Verified only |

```
node tools/github-settings.mjs plan     # read-only diff of the live settings against these files
node tools/github-settings.mjs apply    # create or update the two rulesets and the Actions permissions
node tools/github-settings.mjs verify   # plan, plus the checks below; exit 1 on any drift
```

`--repo owner/name` selects another repository; the default is `MetalHexx/RadEndpoints`.

`verify` also checks, read-only, settings that are enabled outside these files: secret scanning and push protection, Dependabot security updates and alerts, private vulnerability reporting, code scanning default setup staying `not-configured` (it conflicts with `codeql.yml`), and that no `NUGET_API_KEY` secret exists on the repository or the `release` environment.

The job names `build` and `dependency-review` in `ruleset-main.json` must match the jobs in `.github/workflows/ci.yml`.

## Tracked exception: tag creation

GitHub rejects the GitHub Actions integration (`actor_id` 15368) as a bypass actor on a personal repository ("Actor GitHub Actions integration must be part of the ruleset source or owner organization"). `release-tags` therefore restricts `update` and `deletion` only, with no bypass actors, so created tags are immutable. Tag creation is not restricted: it stays limited to people with write access, which today is the repository owner, plus the release workflow.
