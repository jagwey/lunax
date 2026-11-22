@echo off
chcp 65001 >nul
title Lunax
echo Stopping Lunax...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-lunax.ps1"
taskkill /F /FI "IMAGENAME eq cmd.exe" /FI "WINDOWTITLE eq Lunax*" >nul 2>&1
echo Done.
exit /b 0
