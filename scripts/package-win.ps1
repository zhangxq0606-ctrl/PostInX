$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ExtDir = Join-Path $RootDir 'extension'
$HostDir = Join-Path $RootDir 'native-host'
$OutRoot = Join-Path $RootDir 'dist'
$BundleDir = Join-Path $OutRoot 'postinx-win-x64'
$ZipPath = Join-Path $OutRoot 'postinx-win-x64.zip'

Push-Location $ExtDir
try {
  npm run typecheck
  if ($LASTEXITCODE -ne 0) { throw 'Extension typecheck failed' }
  npm run test
  if ($LASTEXITCODE -ne 0) { throw 'Extension tests failed' }
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'Extension build failed' }
} finally {
  Pop-Location
}

Push-Location $HostDir
try {
  cargo test
  if ($LASTEXITCODE -ne 0) { throw 'Rust tests failed' }
  cargo build --release
  if ($LASTEXITCODE -ne 0) { throw 'Rust release build failed' }
} finally {
  Pop-Location
}

if (Test-Path -LiteralPath $BundleDir) {
  Remove-Item -LiteralPath $BundleDir -Recurse -Force
}
if (Test-Path -LiteralPath $ZipPath) {
  Remove-Item -LiteralPath $ZipPath -Force
}

$ExtOut = Join-Path $BundleDir 'extension'
$HostOut = Join-Path $BundleDir 'native-host'
New-Item -ItemType Directory -Path $ExtOut -Force | Out-Null
New-Item -ItemType Directory -Path $HostOut -Force | Out-Null

Copy-Item -Path (Join-Path $ExtDir 'dist\*') -Destination $ExtOut -Recurse -Force
Copy-Item -LiteralPath (Join-Path $HostDir 'target\release\postinx-host.exe') -Destination $HostOut -Force
Copy-Item -LiteralPath (Join-Path $HostDir 'scripts\install-win.ps1') -Destination $HostOut -Force
Copy-Item -LiteralPath (Join-Path $HostDir 'scripts\install-win.bat') -Destination $HostOut -Force
Copy-Item -LiteralPath (Join-Path $HostDir 'scripts\uninstall-win.ps1') -Destination $HostOut -Force
Copy-Item -LiteralPath (Join-Path $RootDir 'LICENSE') -Destination $BundleDir -Force

Compress-Archive -Path "$BundleDir\*" -DestinationPath $ZipPath -Force
Write-Host "Release bundle ready: $ZipPath"
