@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0desfazer.ps1" %*
echo.
pause
