# Changelog

All notable changes to RadEndpoints, RadEndpoints.Testing and RadEndpoints.Cli, which share one version, are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

History before this file is on [GitHub Releases](https://github.com/MetalHexx/RadEndpoints/releases).

## [Unreleased]

### Added

- All three packages (`RadEndpoints`, `RadEndpoints.Testing`, `RadEndpoints.Cli`) target `net10.0` and `net11.0`.
- Symbol packages (`.snupkg`) and SourceLink repository metadata for all three packages, so debuggers can step into library source.
- The CLI refuses unsafe input: invalid identifiers and namespaces, and paths that escape the output folder, are rejected with a clear error and a non-zero exit code.
- The CLI never overwrites an existing endpoint file or saved definitions file.
- One merge releases a dated version: the release workflow builds, tests and packs it, publishes all three packages to nuget.org through trusted publishing (no API key is stored), tags the commit and creates the GitHub Release. See `RELEASING.md`.
- Build provenance attestations for the packages, and a CycloneDX SBOM for each package on the GitHub Release.
- CI builds, tests and packs every change, and reviews the dependencies of every pull request.
- CodeQL scanning of the C# code and the GitHub Actions workflows, and Dependabot updates for NuGet packages, GitHub Actions and the .NET SDK.
- `SECURITY.md`: vulnerabilities are reported privately through GitHub.

### Changed

- **Breaking:** FluentValidation moves to 12.x. It reaches consumers transitively, so projects that pin an older FluentValidation must move to 12.
- A request type with no registered validator now returns a generic 500 response titled "An unexpected error occurred." and logs the request type and route, instead of leaking type names to the caller.
- The CLI reads and writes its definitions files with `System.Text.Json` instead of Newtonsoft.Json.

### Removed

- **Breaking:** `net8.0` is no longer a target; applications must run on .NET 10 or .NET 11.
- The `Microsoft.AspNetCore.OpenApi` dependency and `WithOpenApi()`. `WithDocument` remains and works with the built-in ASP.NET Core OpenAPI generator. Add `Microsoft.AspNetCore.OpenApi` to your own API project if you want it.
- The Swashbuckle/Swagger dependency and the Newtonsoft.Json dependency of the CLI.

### Security

- Dependency vulnerability auditing (NuGet Audit) now fails the build on known advisories.
- A missing validator no longer exposes internal type names in responses.
- Every GitHub Action is pinned to a full commit SHA, and workflows run with read-only permissions except the publish job.
