# Packs RadEndpoints, RadEndpoints.Testing and RadEndpoints.Cli (with symbols) into a local feed folder.
# The default version is the repo version plus a ".local.<timestamp>" suffix, which is still valid SemVer.

param(
    [string]$PackageVersion,
    [string]$AssemblyVersion = "1.0.1.0",
    [string]$OutputPath = ".\local-packages"
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not $PackageVersion) {
    $props = Get-Content -Raw (Join-Path $PSScriptRoot 'Directory.Build.props')
    if ($props -notmatch '<Version>\s*([^<\s]+)\s*</Version>') { Write-Error 'No <Version> found in Directory.Build.props'; exit 1 }
    $PackageVersion = "$($Matches[1]).local.$(Get-Date -Format 'yyyyMMddHHmmss')"
}

Write-Host "Building local NuGet packages..." -ForegroundColor Green
Write-Host "Package Version: $PackageVersion" -ForegroundColor Yellow
Write-Host "Assembly Version: $AssemblyVersion" -ForegroundColor Yellow
Write-Host "Output Path: $OutputPath" -ForegroundColor Yellow

if (!(Test-Path $OutputPath)) {
    New-Item -ItemType Directory -Path $OutputPath -Force | Out-Null
    Write-Host "Created output directory: $OutputPath" -ForegroundColor Blue
}

# A solution-level pack builds RadEndpoints first because the other two packages depend on it.
Write-Host "`nPacking RadEndpoints, RadEndpoints.Testing and RadEndpoints.Cli..." -ForegroundColor Yellow
dotnet pack .\MinimalApiPoc.sln `
    --configuration Release `
    --output $OutputPath `
    --property:PackageVersion=$PackageVersion `
    --property:AssemblyVersion=$AssemblyVersion `
    --property:FileVersion=$AssemblyVersion `
    --verbosity minimal

if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to pack the RadEndpoints packages"
    exit 1
}

Write-Host "`nPackages built successfully!" -ForegroundColor Green
Write-Host "Location: $OutputPath" -ForegroundColor Blue

Write-Host "`nCreated packages:" -ForegroundColor Blue
Get-ChildItem -Path $OutputPath -Filter "*$PackageVersion.*nupkg" | ForEach-Object {
    Write-Host "  - $($_.Name)" -ForegroundColor Cyan
}

Write-Host "`nTo use these packages in another solution:" -ForegroundColor Yellow
Write-Host "1. Add a local package source:" -ForegroundColor White
Write-Host "   dotnet nuget add source `"$(Resolve-Path $OutputPath)`" --name `"RadEndpoints-Local-Test`"" -ForegroundColor Gray
Write-Host "`n2. In your project, reference the packages:" -ForegroundColor White
Write-Host "   <PackageReference Include=`"RadEndpoints`" Version=`"$PackageVersion`" />" -ForegroundColor Gray
Write-Host "   <PackageReference Include=`"RadEndpoints.Testing`" Version=`"$PackageVersion`" />" -ForegroundColor Gray
Write-Host "`n3. Restore packages:" -ForegroundColor White
Write-Host "   dotnet restore" -ForegroundColor Gray
Write-Host "`nTo remove the local package source later:" -ForegroundColor Yellow
Write-Host "   dotnet nuget remove source `"RadEndpoints-Local-Test`"" -ForegroundColor Gray
