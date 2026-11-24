# Stop Lunax desktop shell, backend server, and legacy REI processes cleanly.
$killed = $false
$portRaw = if ($env:LUNAX_PORT) { $env:LUNAX_PORT } elseif ($env:REI_PORT) { $env:REI_PORT } else { "7777" }
$port = 7777
[void][int]::TryParse($portRaw, [ref]$port)

Get-CimInstance Win32_Process -Filter "Name='python.exe' OR Name='pythonw.exe'" -ErrorAction SilentlyContinue | Where-Object {
  $_.CommandLine -like '*server\main.py*' -or
  $_.CommandLine -like '*lunax_desktop.py*' -or
  $_.CommandLine -like '*rei_desktop.py*'
} | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  Write-Host "  - Stopped python PID $($_.ProcessId)"
  $killed = $true
}

Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
  Write-Host "  - Stopped PID $($_.OwningProcess) (port $port)"
  $killed = $true
}

foreach ($procName in @("Lunax", "REI")) {
  Get-Process -Name $procName -ErrorAction SilentlyContinue | ForEach-Object {
    Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
    Write-Host "  - Stopped $procName.exe PID $($_.Id)"
    $killed = $true
  }
}

if (-not $killed) { Write-Host '  (No running Lunax server or desktop process found)' }
exit 0
