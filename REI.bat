@echo off
chcp 65001 >nul
title Rei
cd /d "%~dp0"

REM Rei on Windows 11. Binds every interface so the LAN can open the dashboard.
REM Public IPs are refused unless REI_EXPOSE_PUBLIC=1. Token file: %USERPROFILE%\.rei\token

if not exist "%USERPROFILE%\.rei" mkdir "%USERPROFILE%\.rei"
if not exist "%USERPROFILE%\.rei\token" powershell -NoProfile -Command "[guid]::NewGuid().ToString('N') | Set-Content -NoNewline -Encoding ascii '%USERPROFILE%\.rei\token'"
set /p REI_TOKEN=<"%USERPROFILE%\.rei\token"
set REI_LAN_ONLY=1
set REI_REQUIRE_TOKEN=1
set REI_AUTO_UPDATE=1
set JAVIS_HOST=0.0.0.0
if "%JAVIS_PORT%"=="" set JAVIS_PORT=7777
set "URL=http://127.0.0.1:%JAVIS_PORT%/?rei_token=%REI_TOKEN%"

curl -sf -m 2 -o nul http://127.0.0.1:%JAVIS_PORT%/health 2>nul
if %errorlevel%==0 goto :open

echo Rei basliyor (log: server\javis.log)...
wscript //nologo start-javis.vbs

where curl >nul 2>&1
if not %errorlevel%==0 (
  timeout /t 8 >nul
  goto :open
)
set /a _thu=0
:wait
set /a _thu+=1
if %_thu% gtr 45 goto :open
timeout /t 1 >nul
curl -sf -m 2 -o nul http://127.0.0.1:%JAVIS_PORT%/health 2>nul
if not %errorlevel%==0 goto :wait

:open
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if exist "%EDGE%" ( start "" "%EDGE%" --app=%URL% & goto :eof )
set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if exist "%EDGE%" ( start "" "%EDGE%" --app=%URL% & goto :eof )
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if exist "%CHROME%" ( start "" "%CHROME%" --app=%URL% & goto :eof )
set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if exist "%CHROME%" ( start "" "%CHROME%" --app=%URL% & goto :eof )
start "" %URL%
