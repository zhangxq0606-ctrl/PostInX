$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$Version = if ($env:POSTINX_VERSION) { $env:POSTINX_VERSION } else { 'v0.1.1' }
$Repo = 'zhangxq0606-ctrl/PostInX'
$Asset = 'postinx-win-x64.zip'
$InstallDir = if ($env:POSTINX_INSTALL_DIR) { $env:POSTINX_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'PostInX' }

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072
} catch {}

$TempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("postinx-install-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null

try {
  $ZipPath = Join-Path $TempRoot $Asset
  if ($env:POSTINX_INSTALL_ZIP -and (Test-Path -LiteralPath $env:POSTINX_INSTALL_ZIP)) {
    Copy-Item -LiteralPath $env:POSTINX_INSTALL_ZIP -Destination $ZipPath -Force
  } else {
    $Urls = @(
      "https://postinx.captainxq.me/dl/$Version/$Asset",
      "https://ghfast.top/https://github.com/$Repo/releases/download/$Version/$Asset",
      "https://github.com/$Repo/releases/download/$Version/$Asset"
    )
    $Downloaded = $false
    $CurlExe = Get-Command curl.exe -ErrorAction SilentlyContinue
    foreach ($Url in $Urls) {
      Write-Host "Downloading PostInX $Version from $Url ..."
      try {
        if ($CurlExe) {
          & $CurlExe.Source -fsSL --connect-timeout 15 --max-time 180 $Url -o $ZipPath
          if ($LASTEXITCODE -ne 0) { throw "curl exited with $LASTEXITCODE" }
        } else {
          Invoke-WebRequest -Uri $Url -OutFile $ZipPath -UseBasicParsing -TimeoutSec 180
        }
        if ((Get-Item -LiteralPath $ZipPath).Length -gt 1024) {
          $Downloaded = $true
          break
        }
      } catch {
        Remove-Item -LiteralPath $ZipPath -Force -ErrorAction SilentlyContinue
      }
    }
    if (-not $Downloaded) {
      throw "Failed to download $Asset ($Version) from all mirrors."
    }
  }

  $StageDir = Join-Path $TempRoot 'stage'
  Expand-Archive -LiteralPath $ZipPath -DestinationPath $StageDir -Force

  $StageExt = Join-Path $StageDir 'extension'
  $StageHost = Join-Path $StageDir 'native-host'
  if (-not (Test-Path -LiteralPath (Join-Path $StageExt 'manifest.json')) -or -not (Test-Path -LiteralPath (Join-Path $StageHost 'install-win.ps1'))) {
    throw 'Downloaded archive layout is incomplete.'
  }

  $ExtTarget = Join-Path $InstallDir 'extension'
  $HostTarget = Join-Path $InstallDir 'native-host'
  $IsUpgrade = Test-Path -LiteralPath $ExtTarget

  Get-Process -Name 'postinx-host' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  if (Test-Path -LiteralPath $ExtTarget) { Remove-Item -LiteralPath $ExtTarget -Recurse -Force }
  if (Test-Path -LiteralPath $HostTarget) { Remove-Item -LiteralPath $HostTarget -Recurse -Force }

  Copy-Item -LiteralPath $StageExt -Destination $ExtTarget -Recurse -Force
  Copy-Item -LiteralPath $StageHost -Destination $HostTarget -Recurse -Force

  $LicenseSrc = Join-Path $StageDir 'LICENSE'
  if (Test-Path -LiteralPath $LicenseSrc) {
    Copy-Item -LiteralPath $LicenseSrc -Destination (Join-Path $InstallDir 'LICENSE') -Force
  }

  & (Join-Path $HostTarget 'install-win.ps1')

  Write-Host ''
  Write-Host "PostInX $Version ready at: $InstallDir"

  if ($env:POSTINX_SKIP_GUI -ne '1') {
    try { Set-Clipboard -Value 'chrome://extensions' } catch {}
    if (-not $IsUpgrade) {
      Start-Process explorer.exe -ArgumentList "/select,`"$ExtTarget`""
    }
  }

  if ($IsUpgrade) {
    Write-Host 'Updated in place. Open chrome://extensions (already copied) and click reload on PostInX.'
  } else {
    Write-Host 'Next (first time only):'
    Write-Host '  1. Paste chrome://extensions in Chrome/Edge (already copied to clipboard) and enable Developer mode.'
    Write-Host '  2. Drag the highlighted "extension" folder from Explorer into the extensions page.'
  }
} finally {
  Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
}
