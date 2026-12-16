@echo off
title Code Garden Adventure Server
cd /d "%~dp0"
set PATH=C:\Program Files\nodejs;%PATH%
if not exist "node_modules" (
    echo Installing Node.js dependencies...
    call npm.cmd install
)
echo Starting Code Garden Adventure at http://localhost:8080/
start "" "http://localhost:8080/"
node backend\server.js 8080
pause
