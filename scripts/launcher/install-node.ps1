# Downloads a private copy of Node.js into .ucitelj\node (no admin rights needed).
# Called by start.bat when Node.js 20.10+ is missing.
param([string]$Version = "22.21.1")
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$state = Join-Path $root ".ucitelj"
$target = Join-Path $state "node"
# Always x64: Windows 11 on ARM runs it emulated, and the portable PostgreSQL only ships x64 Windows binaries.
$arch = "x64"
$name = "node-v$Version-win-$arch"
$base = "https://nodejs.org/dist/v$Version"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("ucitelj-node-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  Write-Host "  Downloading $name.zip (about 30 MB)..."
  Invoke-WebRequest -UseBasicParsing -Uri "$base/$name.zip" -OutFile (Join-Path $tmp "node.zip")
  $sums = (Invoke-WebRequest -UseBasicParsing -Uri "$base/SHASUMS256.txt").Content
  $line = ($sums -split "`n") | Where-Object { $_ -match "\s$name\.zip$" } | Select-Object -First 1
  if (-not $line) { throw "No checksum published for $name.zip" }
  $expected = ($line -split "\s+")[0].ToLower()
  $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp "node.zip")).Hash.ToLower()
  if ($expected -ne $actual) { throw "Checksum mismatch for $name.zip - download aborted." }
  Write-Host "  Unpacking..."
  Expand-Archive -Path (Join-Path $tmp "node.zip") -DestinationPath $tmp -Force
  New-Item -ItemType Directory -Force -Path $state | Out-Null
  if (Test-Path $target) { Remove-Item -Recurse -Force $target }
  Move-Item (Join-Path $tmp $name) $target
  Write-Host "  Node.js $Version installed in .ucitelj\node"
} catch {
  Write-Host "  Could not install Node.js: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "  Install Node.js 20.10+ yourself from https://nodejs.org (LTS) or run: winget install OpenJS.NodeJS.LTS"
  exit 1
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
