@echo off
rem Double-click to put CushionLend Shield online (website on Cloudflare Pages,
rem server, database and AI model on this PC). Keep this window open.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0host.ps1" %*
pause
