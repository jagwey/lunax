@echo off
chcp 65001 >nul
title Lunax
cd /d "%~dp0"
REM Legacy backwards-compatible launcher wrapper. Prefer Lunax.bat.
call "%~dp0Lunax.bat" %*
