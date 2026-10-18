$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$taskRoot = Split-Path -Parent $PSScriptRoot
$toolsPath = Join-Path $taskRoot '.tools'
New-Item -ItemType Directory -Force -Path $toolsPath | Out-Null

function Get-CheckedArchive($Uri, $Destination, $ExpectedHash, $Algorithm) {
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $Destination
    $actualHash = (Get-FileHash -LiteralPath $Destination -Algorithm $Algorithm).Hash
    if ($actualHash -ne $ExpectedHash.Trim()) { throw "Checksum mismatch for $Destination" }
}

if (-not (Test-Path -LiteralPath (Join-Path $toolsPath 'jdk\bin\javac.exe'))) {
    $release = Invoke-RestMethod 'https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jdk&os=windows&vendor=eclipse'
    $package = $release[0].binary.package
    $archivePath = Join-Path $toolsPath 'jdk.zip'
    Write-Output 'Downloading and verifying portable Eclipse Temurin JDK 21...'
    Get-CheckedArchive $package.link $archivePath $package.checksum 'SHA256'
    Expand-Archive -LiteralPath $archivePath -DestinationPath $toolsPath -Force
    $extracted = Get-ChildItem -LiteralPath $toolsPath -Directory | Where-Object Name -Like 'jdk-*' | Select-Object -First 1
    if (-not $extracted.FullName.StartsWith($toolsPath + [IO.Path]::DirectorySeparatorChar)) { throw 'Unexpected Java archive path.' }
    Move-Item -LiteralPath $extracted.FullName -Destination (Join-Path $toolsPath 'jdk')
    Remove-Item -LiteralPath $archivePath
}
if (-not (Test-Path -LiteralPath (Join-Path $toolsPath 'maven\bin\mvn.cmd'))) {
    $mavenUrl = 'https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.9.12/apache-maven-3.9.12-bin.zip'
    $checksum = (Invoke-WebRequest -UseBasicParsing -Uri "$mavenUrl.sha512").Content
    $archivePath = Join-Path $toolsPath 'maven.zip'
    Write-Output 'Downloading and verifying portable Apache Maven 3.9.12...'
    Get-CheckedArchive $mavenUrl $archivePath $checksum 'SHA512'
    Expand-Archive -LiteralPath $archivePath -DestinationPath $toolsPath -Force
    $mavenSource = (Resolve-Path -LiteralPath (Join-Path $toolsPath 'apache-maven-3.9.12')).Path
    if (-not $mavenSource.StartsWith($toolsPath + [IO.Path]::DirectorySeparatorChar)) { throw 'Unexpected Maven archive path.' }
    Move-Item -LiteralPath $mavenSource -Destination (Join-Path $toolsPath 'maven')
    Remove-Item -LiteralPath $archivePath
}
Write-Output 'Portable tools are ready. Run .\run.ps1 or .\verify.ps1.'
