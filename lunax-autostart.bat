@echo off
chcp 65001 >nul
title Lunax Autostart
REM Usage: lunax-autostart.bat install | uninstall | status
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0lunax-autostart.ps1" %1
