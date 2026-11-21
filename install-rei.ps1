# Rei setup for Windows 11. Uses uv when it is on PATH.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
if (Get-Command uv -ErrorAction SilentlyContinue) {
  uv venv .venv
  uv pip install -r requirements.txt
} else {
  python -m venv .venv
  .\.venv\Scripts\python.exe -m pip install -r requirements.txt
}
$dir = Join-Path $env:USERPROFILE ".rei"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$tokenFile = Join-Path $dir "token"
if (-not (Test-Path $tokenFile)) {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [Convert]::ToBase64String($bytes).TrimEnd("=") | Set-Content -Path $tokenFile -Encoding ascii -NoNewline
}
Write-Host "Lunax hazir. REI.bat ile acin."
Write-Host "Lunax is ready. Start it with REI.bat."
