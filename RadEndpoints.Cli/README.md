# RadEndpoints CLI
_The RadEndpoints CLI tool will help scaffold endpoints very rapidly with a single command, guided wizard or in bulk with a JSON definition._

## Installing RadEndpoints CLI

#### Installing from NuGet
- **From the command line run:** `dotnet tool install -g RadEndpoints.Cli --prerelease`
- **Pass `--prerelease` (or an explicit `--version <v>`).** nuget.org still has an old, unlisted `1.0.0` of `RadEndpoints.Cli` (2024-04-29) that sorts above every `1.0.0-alpha.N`, so a plain `dotnet tool install` does not find the current alpha releases.


#### Installing from Source
- **From the /RadEndpoint.Cli folder run:** `install.bat` 
- Manual Instructions:
  - If installed, unintall it: `dotnet tool uninstall -g RadEndpoints.Cli`
  - Rebuild the CLI code and package it: `dotnet pack -c Release -o nupkg`
  - Install: `dotnet tool install --global --configfile local-tool.nuget.config --prerelease RadEndpoints.Cli`
  - `--add-source` does not work inside this repo because the root `nuget.config` uses package source mapping. `local-tool.nuget.config` maps `RadEndpoints.Cli` to the local `nupkg` folder and everything else to nuget.org. Pass `--prerelease` (or `--version <v>`) so a prerelease build is found.

#### Uninstalling RadEndpoints CLI
- **From the /RadEndpoint.Cli folder run:** `uninstall.bat` 
- Manual Instructions:
  - `dotnet tool uninstall -g RadEndpoints.Cli`

## Generating Endpoints

- Navigate to the project folder where you want to generate the endpoints

#### Generate Endpoint with Wizard

- `rad generate endpoint` to run the guided endpoint wizard
- You can save the endpoint definition to a .json file for later use

#### Generate Endpoints with JSON Definition File
- `rad generate endpoint -f <input file>` to run the endpoint generation tool with an endpoint definition json file        
- Use this format in the JSON file:
```json
[
  {
    "BaseNamepace": "Your.Project.Namespace.Endpoints",
    "ResourceName": "Resource",
    "Verb": "Get",
    "EndpointName": "GetResource",
    "Path": "/resources/{id}",
    "Tag": "Resource",
    "Description": "Get Resource by ID",
    "WithMapper": true,
    "ImportPath": null
  },
  ...add more endpoints here
]
```

#### What the generator rejects
Definitions from the wizard, quick mode and imported JSON files are all validated before anything is written. An endpoint that fails any check writes no files, the error is printed, and the command exits with code 1.

- `EndpointName` and `ResourceName` must be C# identifiers (letters, digits, `_`, not starting with a digit) and not C# keywords.
- `BaseNamepace` must be dot-separated identifiers with no empty segments. (The property name keeps its historical spelling because it is stored in saved definition files.)
- `Entity` (when `WithMapper` is true) must be an identifier or a dotted type name.
- `Verb` must be one of `Get`, `Post`, `Put`, `Patch`, `Delete`.
- `Path` must start with `/`.
- Output paths are confined to the current folder: names that are rooted (`/x`, `\x`, `C:\x`), contain `..`, or contain `< > : " | ? *` are refused.
- `Path`, `Tag` and `Description` are escaped before they are written into string literals, so quotes, backslashes and line breaks cannot break out of the generated code.

#### Existing files are never overwritten
If any file an endpoint would write already exists, the existing files are listed, left byte-for-byte unchanged, and nothing is written for that endpoint. The same applies to the saved `<ResourceName>Endpoints.json` definitions file.
