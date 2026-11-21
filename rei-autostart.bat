@echo off
chcp 65001 >nul
title Tu khoi dong Lunax
REM Tu khoi dong Rei cung Windows. Dung: rei-autostart.bat install | uninstall | status
REM Logic nam trong rei-autostart.ps1 (ghi/xoa muc Rei trong HKCU Run, khong can quyen
REM admin). Bat roi thi dang nhap may la server tu chay nen va tu mo dashboard (0.306.0).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0rei-autostart.ps1" %1
