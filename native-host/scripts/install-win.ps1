$ErrorActionPreference = 'Stop'

$HostName = 'com.postinx.host'
$ExtensionOrigin = 'chrome-extension://icphdjpgoejfabfckjnlcphgopogfpgo/'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoHostDir = Split-Path -Parent $ScriptDir

$Candidates = @(
  (Join-Path $ScriptDir 'postinx-host.exe'),
  (Join-Path $RepoHostDir 'postinx-host.exe'),
  (Join-Path $RepoHostDir 'target\release\postinx-host.exe'),
  (Join-Path $RepoHostDir 'target\debug\postinx-host.exe')
)

$ExePath = $Candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $ExePath) {
  throw "未找到 postinx-host.exe，请先在 native-host 目录运行 cargo build --release"
}
$ExePath = (Resolve-Path -LiteralPath $ExePath).Path

$InstallDataDir = Join-Path $env:LOCALAPPDATA 'postinx'
New-Item -ItemType Directory -Path $InstallDataDir -Force | Out-Null
$ManifestPath = Join-Path $InstallDataDir "$HostName.json"

$ManifestObj = [ordered]@{
  name = $HostName
  description = 'PostInX local CLI Native Messaging host'
  path = $ExePath
  type = 'stdio'
  allowed_origins = @($ExtensionOrigin)
}

$JsonText = $ManifestObj | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($ManifestPath, $JsonText, [System.Text.UTF8Encoding]::new($false))

$RegistryTargets = @(
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName",
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
)

foreach ($RegPath in $RegistryTargets) {
  New-Item -Path $RegPath -Force | Out-Null
  Set-ItemProperty -LiteralPath $RegPath -Name '(Default)' -Value $ManifestPath
}

Write-Host "PostInX Native Host registered successfully."
Write-Host "  Exe     : $ExePath"
Write-Host "  Manifest: $ManifestPath"
Write-Host "  Origin  : $ExtensionOrigin"
