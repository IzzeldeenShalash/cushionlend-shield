@echo off
rem Double-click to share this PC's AI model with the CushionLend server.
set SERVER=%1
if "%SERVER%"=="" set /p SERVER=Server name (for example cushionlend.duckdns.org): 
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0model-tunnel.ps1" -Server %SERVER%
