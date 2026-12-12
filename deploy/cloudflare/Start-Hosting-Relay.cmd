@echo off
rem Double-click to put CushionLend Shield online with chain reads from this PC
rem (the Preprod relay in WSL, no daily limit) instead of public Koios.
rem Keep this window open.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0host.ps1" -Relay %*
pause
