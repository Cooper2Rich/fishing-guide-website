$ErrorActionPreference = 'Stop'
$taskRoot = $PSScriptRoot
$mavenPath = Join-Path $taskRoot '.tools\maven\bin\mvn.cmd'
if (Test-Path -LiteralPath (Join-Path $taskRoot '.tools\jdk')) {
    $env:JAVA_HOME = Join-Path $taskRoot '.tools\jdk'
}
if (-not (Test-Path -LiteralPath $mavenPath)) { $mavenPath = (Get-Command mvn -ErrorAction Stop).Source }
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
Push-Location $taskRoot
try { & $mavenPath --batch-mode verify; $verifyExit = $LASTEXITCODE } finally { Pop-Location }
exit $verifyExit
