# Rei setup for Windows 11. Uses uv when it is on PATH.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
$py = Join-Path $root ".venv\Scripts\python.exe"
if (Get-Command uv -ErrorAction SilentlyContinue) {
  if (-not (Test-Path $py)) { uv venv --seed .venv }
  uv pip install --python $py -r requirements.txt
} else {
  if (-not (Test-Path $py)) { python -m venv .venv }
  & $py -m ensurepip --upgrade
  & $py -m pip install -r requirements.txt
}
$dir = Join-Path $env:USERPROFILE ".rei"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$tokenFile = Join-Path $dir "token"
if (-not (Test-Path $tokenFile)) {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [Convert]::ToBase64String($bytes).TrimEnd("=") | Set-Content -Path $tokenFile -Encoding ascii -NoNewline
}
Write-Host "Rei hazir. REI.bat ile acin."
Write-Host "Rei is ready. Start it with REI.bat."
