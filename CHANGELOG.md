# Changelog

All notable changes to RadEndpoints, RadEndpoints.Testing and RadEndpoints.Cli, which share one version, are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

History before this file is on [GitHub Releases](https://github.com/MetalHexx/RadEndpoints/releases).

## [Unreleased]

## [1.0.0-alpha.22] - 2026-12-03

### Added

- All three packages (`RadEndpoints`, `RadEndpoints.Testing`, `RadEndpoints.Cli`) target `net10.0` and `net11.0`.
- **Debuggable packages:** symbol packages (`.snupkg`) and SourceLink repository metadata for all three packages, so debuggers can step into library source.
- **Verifiable releases:** build provenance attestations for the packages, and a CycloneDX SBOM for each package on the GitHub Release.
- **Automated release:** one merge releases a dated version. The release workflow builds, tests and packs it, publishes all three packages to nuget.org through trusted publishing (no API key is stored), tags the commit and creates the GitHub Release. The steps are in the repo's `release` skill (`.claude/skills/release/`).
- **CI and dependency review:** CI builds, tests and packs every change, and reviews the dependencies of every pull request.
- **Code scanning and updates:** CodeQL scans the C# code and the GitHub Actions workflows, and Dependabot updates NuGet packages, GitHub Actions and the .NET SDK.
- **Security policy:** `SECURITY.md` explains how to report a vulnerability privately through GitHub.

### Changed

- **Breaking:** The CLI refuses unsafe input. Invalid identifiers and namespaces, and paths that escape the output folder, are rejected with a clear error and a non-zero exit code.
- **Breaking:** The CLI never overwrites an existing endpoint file or saved definitions file.
- **Breaking:** FluentValidation moves to 12.x. It reaches consumers transitively, so projects that pin an older FluentValidation must move to 12.
- **Breaking:** A request type with no registered validator now returns a generic 500 response titled "An unexpected error occurred." and logs the request type and route, instead of leaking type names to the caller.
- The CLI shares the library packages' version number: all three ship the same version.
- The CLI reads and writes its definitions files with `System.Text.Json` instead of Newtonsoft.Json.
- `RadEndpoints.Testing` now depends on NSubstitute 6.x; projects that pin NSubstitute 5 must move to 6.
- The CLI no longer normalizes the casing of `--tag` and `--entity`: both are used exactly as given.

### Fixed

- Mapping endpoints from more than one host in the same process (for example parallel `WebApplicationFactory` test hosts) is now thread-safe. It could previously throw `InvalidOperationException` from the route cache.

### Removed

- **Breaking:** `net8.0` is no longer a target; applications must run on .NET 10 or .NET 11.
- The `Microsoft.AspNetCore.OpenApi` dependency and `WithOpenApi()`. `WithDocument` remains and works with the built-in ASP.NET Core OpenAPI generator. Add `Microsoft.AspNetCore.OpenApi` to your own API project if you want it.
- `RadEndpoints.Testing` no longer depends on `xunit.extensibility.core`.
- The CLI no longer depends on Newtonsoft.Json.

### Security

- Dependency vulnerability auditing (NuGet Audit) now fails the build on known advisories.
- A missing validator no longer exposes internal type names in responses.
- Every GitHub Action is pinned to a full commit SHA, and workflows run with read-only permissions, except the publish job and the CodeQL job's `security-events: write` for uploading results.
