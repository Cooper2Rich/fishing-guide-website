#Requires -Version 7.0
<#
.SYNOPSIS
Runs the unchanged offline check in a fresh, hash-verified packaging directory.
.DESCRIPTION
Requires installed production/node_modules, Node 24, npm 11, and Python 3.
Keeps all output and evidence; never deletes outputs, changes ACLs, or stops apps.
#>
[CmdletBinding()]
param([ValidatePattern('^[A-Za-z0-9-]+$')][string]$EvidenceLabel = 'isolated-check')

$ErrorActionPreference = 'Stop'
$workspace = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$production = Join-Path $workspace 'production'
$dependencies = Join-Path $production 'node_modules'
if (-not (Test-Path -LiteralPath $dependencies -PathType Container)) { throw 'Run npm --prefix production ci first.' }
$runId = $EvidenceLabel + '-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ') + '-' + [guid]::NewGuid().ToString('N')
$sandbox = Join-Path ([System.IO.Path]::GetTempPath()) ('tyson-' + $runId)
$evidence = Join-Path $workspace ('.codex/ralph/logs/isolated-check/' + $runId)
New-Item -ItemType Directory -Path $sandbox, $evidence | Out-Null
$sandboxProduction = Join-Path $sandbox 'production'
$originalPath = $env:PATH
$checkExit = $null
$failure = $null
$drift = @()
$artifacts = @()
$manifest = @()

function Get-CheckInputs {
    $inputs = [System.Collections.Generic.List[string]]::new()
    foreach ($scope in @('src', 'test', 'scripts', 'migrations', 'public')) {
        Get-ChildItem -LiteralPath (Join-Path $production $scope) -Recurse -Force | ForEach-Object {
            $relative = [System.IO.Path]::GetRelativePath($workspace, $_.FullName)
            # Only application inputs; never follow links or copy env/private state.
            # OneDrive cloud placeholders also carry ReparsePoint; LinkType
            # distinguishes actual symlinks/junctions without rejecting hydration.
            if ($relative -match '(^|[\\/])\.' -or $_.LinkType) {
                throw "Unexpected hidden or linked application input: $relative"
            }
            if (-not $_.PSIsContainer) { $inputs.Add($relative) }
        }
    }
    Get-ChildItem -LiteralPath $production -File | Where-Object {
        $_.Name -in @('package.json', 'package-lock.json', 'tsconfig.json', 'eslint.config.mjs') -or
        $_.Name -like 'wrangler*.jsonc' -or $_.Extension -eq '.md'
    } | ForEach-Object {
        if ($_.LinkType) { throw "Linked root input: $($_.Name)" }
        $inputs.Add([System.IO.Path]::GetRelativePath($workspace, $_.FullName))
    }
    # Existing provenance regression compares this one bundled Java asset.
    $inputs.Add('src/main/resources/assets/tyson-rich-outdoors-logo.png')
    return @($inputs | Sort-Object -Unique)
}

try {
    $manifest = @(foreach ($relative in (Get-CheckInputs)) {
        $source = Join-Path $workspace $relative
        $destination = Join-Path $sandbox $relative
        $hash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
        New-Item -ItemType Directory -Force -Path ([System.IO.Path]::GetDirectoryName($destination)) | Out-Null
        Copy-Item -LiteralPath $source -Destination $destination
        if ((Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -ne $hash) { throw "Snapshot differs: $relative" }
        [pscustomobject]@{ path = $relative; sha256 = $hash }
    })
    $manifest | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $evidence 'inputs.json')
    New-Item -ItemType Junction -Path (Join-Path $sandboxProduction 'node_modules') -Target $dependencies | Out-Null
    # Prefer the repository's existing Python, otherwise leave normal PATH lookup.
    $localPython = Join-Path $workspace '.tools/python-3.13.9'
    if (Test-Path -LiteralPath (Join-Path $localPython 'python.exe')) { $env:PATH = $localPython + ';' + $originalPath }
    Push-Location $sandbox
    try {
        & npm --prefix production run check *> (Join-Path $evidence 'check.log')
        $checkExit = $LASTEXITCODE
    } finally { Pop-Location }
    foreach ($relative in @('dist/index.js', 'dist/tyson-public-review.zip', 'dist/public-review-worker/public-review.js', 'dist/public-review-release-manifest.json')) {
        $path = Join-Path $sandboxProduction $relative
        if (Test-Path -LiteralPath $path -PathType Leaf) {
            $artifacts += [pscustomobject]@{ path = $path; bytes = (Get-Item -LiteralPath $path).Length; sha256 = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash }
        }
    }
    if ($checkExit -eq 0 -and $artifacts.Count -ne 4) { throw 'Check exited successfully but expected packaging artifacts are missing.' }
} catch { $failure = $_.Exception.Message }
finally {
    $env:PATH = $originalPath
    # Detect additions/removals as well as changed bytes during the check.
    try {
        $currentInputs = @(Get-CheckInputs)
        if ($manifest.Count) { $drift += @(Compare-Object @($manifest.path) $currentInputs | ForEach-Object { $_.InputObject }) }
    } catch { $failure = $_.Exception.Message }
    foreach ($photoInput in $manifest) {
        foreach ($root in @($workspace, $sandbox)) {
            $path = Join-Path $root $photoInput.path
            if (-not (Test-Path -LiteralPath $path -PathType Leaf) -or (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $photoInput.sha256) { $drift += $path }
        }
    }
    $receipt = [ordered]@{
        command = 'npm --prefix production run check'; exitCode = $checkExit; failure = $failure
        workspace = $workspace; sandbox = $sandbox; evidence = $evidence; nodeModulesTarget = $dependencies
        inputFiles = $manifest.Count; sourceDrift = @($drift); artifacts = @($artifacts)
        inputsManifest = (Join-Path $evidence 'inputs.json'); log = (Join-Path $evidence 'check.log')
    }
    $receipt | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence 'receipt.json')
    Write-Output (Join-Path $evidence 'receipt.json')
}
if ($failure) { throw $failure }
if ($drift.Count) { throw 'Inputs changed during the check; see receipt.json.' }
if ($checkExit -ne 0) { exit $checkExit }
