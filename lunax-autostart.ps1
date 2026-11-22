# ============================================================
# Lunax - Windows sign-in autostart manager (HKCU Run, no admin required).
# Usage: lunax-autostart.bat install | uninstall | status
# Cleans up legacy REI Run entries and Startup shortcuts so two instances
# never race for port 7777.
# ============================================================
param([string]$Action = "status")

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Startup = [Environment]::GetFolderPath("Startup")
$LegacyLnks = @(
  (Join-Path $Startup "REI.lnk"),
  (Join-Path $Startup "Lunax.lnk")
)
$RunKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$Approved = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
$Name = "Lunax"
$LegacyName = "Rei"

switch ($Action.ToLower()) {
  "install" {
    $exe = Join-Path $Root "Lunax.exe"
    $vbs = Join-Path $Root "open-lunax.vbs"
    if (Test-Path $exe) {
      $cmd = "`"$exe`" --minimized"
    } elseif (Test-Path $vbs) {
      $cmd = "wscript.exe //nologo `"$vbs`""
    } else {
      Write-Host "Could not find Lunax.exe or open-lunax.vbs next to this script."
      exit 1
    }
    if (-not (Test-Path $RunKey)) { New-Item -Path $RunKey -Force | Out-Null }
    Set-ItemProperty -Path $RunKey -Name $Name -Value $cmd
    Remove-ItemProperty -Path $RunKey -Name $LegacyName -ErrorAction SilentlyContinue
    try {
      $raw = (Get-ItemProperty -Path $Approved -Name $Name -ErrorAction Stop).$Name
      if ($raw -and ($raw[0] -band 1)) {
        Set-ItemProperty -Path $Approved -Name $Name -Value ([byte[]](2,0,0,0,0,0,0,0,0,0,0,0))
      }
    } catch { }
    foreach ($lnk in $LegacyLnks) {
      if (Test-Path $lnk) { Remove-Item $lnk -Force -ErrorAction SilentlyContinue }
    }
    Write-Host "Lunax autostart enabled: $cmd"
    Write-Host "Disable with: lunax-autostart.bat uninstall"
  }
  "uninstall" {
    Remove-ItemProperty -Path $RunKey -Name $Name -ErrorAction SilentlyContinue
    Remove-ItemProperty -Path $RunKey -Name $LegacyName -ErrorAction SilentlyContinue
    foreach ($lnk in $LegacyLnks) {
      if (Test-Path $lnk) { Remove-Item $lnk -Force -ErrorAction SilentlyContinue }
    }
    Write-Host "Lunax autostart disabled."
  }
  default {
    $val = (Get-ItemProperty -Path $RunKey -Name $Name -ErrorAction SilentlyContinue).$Name
    $old = (Get-ItemProperty -Path $RunKey -Name $LegacyName -ErrorAction SilentlyContinue).$LegacyName
    if ($val) {
      Write-Host "Autostart ENABLED (Lunax): $val"
    } elseif ($old) {
      Write-Host "Legacy REI autostart entry active ($old). Run 'lunax-autostart.bat install' to migrate."
    } else {
      Write-Host "Autostart DISABLED. Enable with: lunax-autostart.bat install"
    }
  }
}
