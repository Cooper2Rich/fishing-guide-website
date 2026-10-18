param([ValidateRange(1,65535)][int]$Port = 8080)
$ErrorActionPreference = 'Stop'
$taskRoot = $PSScriptRoot
$javaPath = Join-Path $taskRoot '.tools\jdk\bin\java.exe'
$javacPath = Join-Path $taskRoot '.tools\jdk\bin\javac.exe'
if (-not (Test-Path -LiteralPath $javacPath)) {
    $javacPath = (Get-Command javac -ErrorAction Stop).Source
    $javaPath = (Get-Command java -ErrorAction Stop).Source
}
$classesPath = Join-Path $taskRoot '.build'
New-Item -ItemType Directory -Force -Path $classesPath | Out-Null
$sourceFiles = Get-ChildItem -LiteralPath (Join-Path $taskRoot 'src\main\java') -Filter '*.java' -Recurse | ForEach-Object FullName
& $javacPath --release 21 --add-modules jdk.httpserver -d $classesPath @sourceFiles
if ($LASTEXITCODE -ne 0) { throw 'Java compilation failed.' }
$resourcePath = Join-Path $taskRoot 'src\main\resources'
$dataPath = Join-Path $taskRoot '.data'
# A stable socket directory avoids Windows packaged-app TEMP redirection.
& $javaPath "-Djdk.net.unixdomain.tmpdir=$env:USERPROFILE" "-Dfishing.data.dir=$dataPath" --add-modules jdk.httpserver -cp "$classesPath;$resourcePath" fishing.Main $Port
exit $LASTEXITCODE
