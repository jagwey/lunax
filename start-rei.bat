@echo off
chcp 65001 >nul
title Lunax
cd /d "%~dp0"

echo Bat Lunax chay NEN - khong con cua so den (port 7777)...
REM Viec tat instance cu + chay server AN giao het cho start-rei.vbs (cua so an hoan toan).
REM Log ghi vao server\rei.log (mo file do neu can xem loi). Tat server: stop-rei.bat.
wscript //nologo start-rei.vbs

echo.
echo Da bat. Cho ~10 giay roi mo http://localhost:7777 va bam Ctrl+Shift+R.
echo (Tat server: chay stop-rei.bat. Xem loi: mo file server\rei.log)
timeout /t 4 >nul
