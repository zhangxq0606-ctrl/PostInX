$ErrorActionPreference = 'Stop'

$HostName = 'com.postinx.host'
$RegistryTargets = @(
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName",
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
)

foreach ($RegPath in $RegistryTargets) {
  if (Test-Path -LiteralPath $RegPath) {
    Remove-Item -LiteralPath $RegPath -Recurse -Force
  }
}

$ManifestPath = Join-Path (Join-Path $env:LOCALAPPDATA 'postinx') "$HostName.json"
if (Test-Path -LiteralPath $ManifestPath) {
  Remove-Item -LiteralPath $ManifestPath -Force
}

Write-Host "PostInX Native Host unregistered."
