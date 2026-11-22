@echo off
chcp 65001 >nul
title Lunax
cd /d "%~dp0"

if exist "%~dp0Lunax.exe" (
  start "" "%~dp0Lunax.exe" %*
  goto :eof
)

REM ============================================================
REM  Lunax - Windows native desktop and app launcher.
REM  1. Uses Lunax.exe when packaged.
REM  2. Otherwise launches lunax_desktop.py (PySide6) using the local
REM     .venv, %USERPROFILE%\Lunax\.venv, or legacy %USERPROFILE%\Rei\.venv.
REM  3. Falls back to starting the local server silently and opening an
REM     Edge/Chrome --app window if PySide6 is not installed.
REM ============================================================

set "PYW_EXE="
set "PY_EXE="
for %%P in (
  "%~dp0.venv\Scripts"
  "%USERPROFILE%\Lunax\.venv\Scripts"
  "%USERPROFILE%\Rei\.venv\Scripts"
  "%LOCALAPPDATA%\Programs\Lunax\.venv\Scripts"
  "%LOCALAPPDATA%\Programs\REI\.venv\Scripts"
) do (
  if not defined PY_EXE (
    if exist "%%~P\python.exe" (
      set "PY_EXE=%%~P\python.exe"
      if exist "%%~P\pythonw.exe" set "PYW_EXE=%%~P\pythonw.exe"
    )
  )
)

if exist "%~dp0lunax_desktop.py" (
  if defined PY_EXE (
    "%PY_EXE%" -c "import PySide6" >nul 2>&1
    if %errorlevel%==0 (
      if defined PYW_EXE (
        start "" "%PYW_EXE%" "%~dp0lunax_desktop.py" %*
      ) else (
        start "" "%PY_EXE%" "%~dp0lunax_desktop.py" %*
      )
      goto :eof
    )
  )
)

set "PORT=%LUNAX_PORT%"
if "%PORT%"=="" set "PORT=%REI_PORT%"
if "%PORT%"=="" set "PORT=7777"
set "URL=http://127.0.0.1:%PORT%"

REM Probe /health before starting hidden server so a second click does not kill active work.
curl -sf -m 2 -o nul %URL%/health 2>nul
if %errorlevel%==0 goto :open

echo Starting Lunax in background (log: server\lunax.log)...
wscript //nologo "%~dp0start-lunax.vbs"

where curl >nul 2>&1
if not %errorlevel%==0 (
  timeout /t 8 >nul
  goto :open
)
set /a _try=0
:wait
set /a _try+=1
if %_try% gtr 45 goto :open
timeout /t 1 >nul
curl -sf -m 2 -o nul %URL%/health 2>nul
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
