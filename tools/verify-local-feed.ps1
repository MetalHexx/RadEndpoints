#requires -Version 7
<#
.SYNOPSIS
  Packs the three RadEndpoints packages into a local feed and proves them the way a consumer gets them.

.DESCRIPTION
  1. packs into artifacts/local-feed with a unique local version
  2. runs the reference API tests against the packages on net11 and net10
  3. installs the CLI from the feed, starts both of its target assets, and scaffolds into a fresh web project that must build clean
  4. runs the performance benchmark once (building and producing both results gates; the 5 microsecond tolerance is informational)
  Exits non-zero on any gating failure. The tracked working tree must be unchanged by the run.

.PARAMETER SkipNet10
  Skip the net10 test run.
.PARAMETER SkipBenchmark
  Skip the benchmark; only for quick re-runs, not the recorded proof run.
.PARAMETER ReportPath
  Optional path to write the run's markdown report to.
#>
param(
    [switch]$SkipNet10,
    [switch]$SkipBenchmark,
    [string]$ReportPath
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$artifacts = Join-Path $repo 'artifacts'
$feed = Join-Path $artifacts 'local-feed'
$work = Join-Path ([IO.Path]::GetTempPath()) "rad-verify-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
$results = [System.Collections.Generic.List[object]]::new()
$notes = [System.Collections.Generic.List[string]]::new()
$testProjects = @('MinimalApi.Tests.Unit', 'MinimalApi.Tests.Integration', 'RadEndpoints.Testing.Tests')

function Get-TrackedState {
    $diff = (git -C $repo diff HEAD 2>$null | Out-String)
    $bytes = [Text.Encoding]::UTF8.GetBytes($diff)
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
}

function Invoke-Step {
    param([string]$Name, [scriptblock]$Body, [bool]$Gating = $true)
    Write-Host "`n=== $Name" -ForegroundColor Cyan
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $status = 'pass'
    $detail = ''
    try {
        $out = & $Body
        if ($out) { $detail = ($out | Select-Object -Last 1).ToString() }
    }
    catch {
        $status = if ($Gating) { 'FAIL' } else { 'info' }
        $detail = $_.Exception.Message
        Write-Host "  $status : $detail" -ForegroundColor Red
    }
    $watch.Stop()
    $results.Add([pscustomobject]@{ Step = $Name; Status = $status; Seconds = [math]::Round($watch.Elapsed.TotalSeconds, 1); Detail = $detail; Gating = $Gating })
}

function Invoke-Native {
    param([string]$What, [string]$File, [string[]]$Arguments, [string]$WorkingDirectory = $repo)
    Write-Host "  > $File $($Arguments -join ' ')" -ForegroundColor DarkGray
    Push-Location $WorkingDirectory
    try {
        $output = & $File @Arguments 2>&1 | Out-String
        $code = $LASTEXITCODE
    }
    finally { Pop-Location }
    if ($code -ne 0) {
        $tail = ($output -split "`r?`n" | Select-Object -Last 40) -join "`n"
        throw "$What failed with exit code $code`n$tail"
    }
    $output
}

function Write-NuGetConfig {
    param([string]$Path, [string]$Feed)
    @"
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
    <add key="local-feed" value="$Feed" />
  </packageSources>
  <packageSourceMapping>
    <packageSource key="local-feed">
      <package pattern="RadEndpoints" />
      <package pattern="RadEndpoints.*" />
    </packageSource>
    <packageSource key="nuget.org">
      <package pattern="*" />
    </packageSource>
  </packageSourceMapping>
</configuration>
"@ | Set-Content -Path $Path -Encoding utf8
}

function Invoke-Tests {
    param([string]$Label, [string[]]$Extra, [string]$ArtifactsPath)
    foreach ($project in $testProjects) {
        $output = Invoke-Native "$Label dotnet test $project" 'dotnet' (@(
                'test', (Join-Path $repo "$project/$project.csproj"),
                '-p:RadEndpointsSource=Package', "-p:RadEndpointsPackageVersion=$script:version",
                "-p:RestoreConfigFile=$script:feedConfig", '--artifacts-path', $ArtifactsPath) + $Extra)
        $summary = ($output -split "`r?`n" | Where-Object { $_ -match 'Passed!|Failed!' } | Select-Object -Last 1)
        Write-Host "  $project : $summary"
    }
    "$($testProjects.Count) test projects passed"
}

$exitCode = 0
$startedAt = Get-Date
$trackedBefore = Get-TrackedState

try {
    New-Item -ItemType Directory -Path $work -Force | Out-Null
    $baseVersion = (node (Join-Path $repo 'tools/version.mjs') show --json | ConvertFrom-Json).version
    $script:version = "$baseVersion.local.$(Get-Date -Format 'yyyyMMddHHmmss')"
    $script:feedConfig = Join-Path $feed 'nuget.config'
    Write-Host "Verifying RadEndpoints $script:version from $feed"

    Invoke-Step 'Pack the three packages' {
        if (Test-Path $feed) { Remove-Item $feed -Recurse -Force }
        Invoke-Native 'build-local-packages.ps1' 'pwsh' @('-NoProfile', '-File', (Join-Path $repo 'build-local-packages.ps1'),
            '-PackageVersion', $script:version, '-OutputPath', $feed) | Out-Null
        $files = Get-ChildItem $feed -File | Where-Object { $_.Name -like "*$script:version.nupkg" -or $_.Name -like "*$script:version.snupkg" }
        if ($files.Count -ne 6) { throw "expected 3 .nupkg and 3 .snupkg, found $($files.Count): $($files.Name -join ', ')" }
        Write-NuGetConfig -Path $script:feedConfig -Feed $feed
        "$($files.Count) package files at $script:version"
    }

    Invoke-Step 'Tests against the packages (net11)' {
        Invoke-Tests -Label 'net11' -Extra @() -ArtifactsPath (Join-Path $artifacts 'verify/net11')
    }

    if ($SkipNet10) {
        $results.Add([pscustomobject]@{ Step = 'Tests against the packages (net10)'; Status = 'skipped'; Seconds = 0; Detail = '-SkipNet10'; Gating = $true })
    }
    else {
        Invoke-Step 'Tests against the packages (net10)' {
            $index = Invoke-RestMethod 'https://api.nuget.org/v3-flatcontainer/microsoft.aspnetcore.mvc.testing/index.json'
            $latest = $index.versions | Where-Object { $_ -match '^10\.0\.\d+$' } |
                Sort-Object { [version]$_ } | Select-Object -Last 1
            if (-not $latest) { throw 'no stable 10.0.x Microsoft.AspNetCore.Mvc.Testing on nuget.org' }
            $notes.Add("net10 run used ASP.NET Core packages $latest")
            Invoke-Tests -Label 'net10' -ArtifactsPath (Join-Path $artifacts 'verify/net10') `
                -Extra @('-p:RadAppTargetFramework=net10.0', "-p:RadAspNetCoreVersion=$latest")
        }
    }

    $toolPath = Join-Path $work 'tool'
    Invoke-Step 'Install the CLI from the feed and start both assets' {
        Invoke-Native 'dotnet tool install' 'dotnet' @('tool', 'install', 'RadEndpoints.Cli', '--tool-path', $toolPath,
            '--configfile', $script:feedConfig, '--version', $script:version) | Out-Null
        $help = Invoke-Native 'rad --help' (Join-Path $toolPath 'rad') @('--help')
        if ($help -notmatch 'USAGE|Usage|rad') { throw "rad --help printed nothing recognisable`n$help" }
        $dll = Get-ChildItem $toolPath -Recurse -Filter 'RadEndpoints.Cli.dll' |
            Where-Object { $_.FullName -replace '\\', '/' -like '*/tools/net10.0/any/RadEndpoints.Cli.dll' } | Select-Object -First 1
        if (-not $dll) { throw 'the installed package has no tools/net10.0/any/RadEndpoints.Cli.dll' }
        Invoke-Native 'net10 asset --help' 'dotnet' @($dll.FullName, '--help') | Out-Null
        'rad --help and the net10.0 asset start'
    }

    Invoke-Step 'Scaffold an endpoint into a fresh net11 web project and build it' {
        $name = 'ScaffoldCheck'
        $project = Join-Path $work $name
        Invoke-Native 'dotnet new web' 'dotnet' @('new', 'web', '-f', 'net11.0', '-n', $name, '-o', $project) | Out-Null
        Write-NuGetConfig -Path (Join-Path $project 'nuget.config') -Feed $feed
        $csproj = Join-Path $project "$name.csproj"
        $xml = Get-Content -Raw $csproj
        $reference = "  <ItemGroup>`n    <PackageReference Include=`"RadEndpoints`" Version=`"$script:version`" />`n  </ItemGroup>`n`n</Project>"
        Set-Content -Path $csproj -Value ($xml -replace '</Project>\s*$', $reference) -Encoding utf8
        Set-Content -Path (Join-Path $project 'Widget.cs') -Encoding utf8 -Value "namespace $name;`n`npublic class Widget`n{`n    public int Id { get; set; }`n    public string Name { get; set; } = string.Empty;`n}"
        Invoke-Native 'rad g e' (Join-Path $toolPath 'rad') @('g', 'e', '-q', '-v', 'Post', '-r', 'Widget', '-n', "$name.Features", '--entity', 'Widget') -WorkingDirectory $project | Out-Null
        $generated = Get-ChildItem $project -Recurse -Filter '*.cs' | Where-Object { $_.FullName -notmatch '[\\/](obj|bin)[\\/]' -and $_.Name -ne 'Widget.cs' }
        if (-not $generated) { throw 'rad g e generated no files' }
        $build = Invoke-Native 'dotnet build of the scaffolded project' 'dotnet' @('build', $csproj, '-v', 'minimal', '-nologo')
        $warnings = $build -split "`r?`n" | Where-Object { $_ -match ': warning ' -and $_ -match 'Features' }
        if ($warnings) { throw "warnings from generated files:`n$($warnings -join "`n")" }
        "$($generated.Count) generated files built with no errors and no warnings from them"
    }

    if ($SkipBenchmark) {
        $results.Add([pscustomobject]@{ Step = 'Benchmark (RadEndpoints.Tests.Performance)'; Status = 'skipped'; Seconds = 0; Detail = '-SkipBenchmark'; Gating = $true })
    }
    else {
        Invoke-Step 'Benchmark (RadEndpoints.Tests.Performance)' {
            $project = Join-Path $repo 'RadEndpoints.Tests.Performance/RadEndpoints.Tests.Performance.csproj'
            Write-Host "  > dotnet test $project -c Release" -ForegroundColor DarkGray
            $output = & dotnet test $project -c Release --artifacts-path (Join-Path $artifacts 'verify/benchmark') `
                --logger 'console;verbosity=detailed' 2>&1 | Out-String
            $code = $LASTEXITCODE
            $rows = $output -split "`r?`n" | Where-Object { $_ -match '^\s*\|\s*Invoke(MinimalApi|Rad)Endpoint' }
            $minApi = $rows | Where-Object { $_ -match 'InvokeMinimalApiEndpoint' } | Select-Object -First 1
            $rad = $rows | Where-Object { $_ -match 'InvokeRadEndpoint' } | Select-Object -First 1
            if (-not $minApi -or -not $rad) {
                $tail = ($output -split "`r?`n" | Select-Object -Last 40) -join "`n"
                throw "the benchmark did not produce a summary for both benchmarks (exit code $code)`n$tail"
            }
            $notes.Add("Benchmark rows:`n    $($minApi.Trim())`n    $($rad.Trim())")
            if ($code -ne 0) {
                if ($output -notmatch 'to be within|BeApproximately|approximately') {
                    throw "the benchmark ran but the test failed for a reason other than the tolerance assertion (exit code $code)`n$(($output -split "`r?`n" | Select-Object -Last 40) -join "`n")"
                }
                $notes.Add('Tolerance assertion (RadEndpoints within 5 us of Minimal API) FAILED; informational only')
                "both benchmarks ran; tolerance assertion failed (informational)"
            }
            else { 'both benchmarks ran; within the 5 us tolerance' }
        }
    }

    Invoke-Step 'Tracked files unchanged by the run' {
        if ((Get-TrackedState) -ne $trackedBefore) { throw 'tracked files changed during the run (lock files?)' }
        'git diff HEAD identical before and after'
    }
}
finally {
    if (Test-Path $work) { Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue }
}

Write-Host "`n=== Summary ($script:version)" -ForegroundColor Cyan
$results | Format-Table Step, Status, Seconds, Detail -AutoSize -Wrap | Out-String | Write-Host
foreach ($note in $notes) { Write-Host $note }
$failed = @($results | Where-Object { $_.Status -eq 'FAIL' })
if ($failed.Count -gt 0) { $exitCode = 1 }

if ($ReportPath) {
    $lines = @(
        '# Local feed verification report', '',
        "- Run: $($startedAt.ToString('yyyy-MM-dd HH:mm:ss')) ($([math]::Round(((Get-Date) - $startedAt).TotalMinutes, 1)) min)",
        "- Package version: $script:version",
        "- SDK: $(dotnet --version); PowerShell $($PSVersionTable.PSVersion); Node $(node --version)",
        "- Result: $(if ($exitCode -eq 0) { 'PASS' } else { 'FAIL' })", '',
        '| Step | Status | Seconds | Detail |', '| --- | --- | --- | --- |'
    )
    foreach ($r in $results) { $lines += "| $($r.Step) | $($r.Status) | $($r.Seconds) | $(($r.Detail -split "`r?`n")[0] -replace '\|', '/') |" }
    if ($notes.Count) { $lines += ''; $lines += '## Notes'; $lines += ''; $notes | ForEach-Object { $lines += "- $_" } }
    New-Item -ItemType Directory -Path (Split-Path -Parent $ReportPath) -Force | Out-Null
    $lines | Set-Content -Path $ReportPath -Encoding utf8
}

exit $exitCode
