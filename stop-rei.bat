@echo off
chcp 65001 >nul
title Lunax
echo Dang tim va tat Lunax...
REM Logic giet nam trong stop-rei.ps1 (giet theo dung python cua venv + chu port 7777).
REM KHONG dung timeout o day: chay an qua VBS se loi "Input redirection is not supported".
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-rei.ps1"
REM Don cua so CMD den "Rei" kieu cu con sot (flow moi chay an, khong tao cua so nay).
taskkill /F /FI "IMAGENAME eq cmd.exe" /FI "WINDOWTITLE eq Lunax*" >nul 2>&1
echo Xong.
exit /b 0
