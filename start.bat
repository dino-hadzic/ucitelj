@echo off
rem Ucitelj - start on Windows. Double-click this file (or a shortcut to it).
rem Finds Node.js 20.10+ (or downloads a private copy into .ucitelj\node), then opens the launcher.
setlocal EnableExtensions
cd /d "%~dp0"
title Ucitelj launcher

if exist "%~dp0.ucitelj\node\node.exe" set "PATH=%~dp0.ucitelj\node;%PATH%"

call :node_ok
if not errorlevel 1 goto run

echo.
echo   Node.js 20.10 or newer (with npm) was not found.
choice /c YN /m "  Download a private copy of Node.js (about 30 MB) into this folder"
if errorlevel 2 goto manual
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launcher\install-node.ps1"
if errorlevel 1 goto failed
set "PATH=%~dp0.ucitelj\node;%PATH%"
call :node_ok
if errorlevel 1 goto failed

:run
node "%~dp0scripts\launcher\launcher.mjs" %*
if errorlevel 1 goto failed
exit /b 0

:node_ok
where node >nul 2>nul || exit /b 1
where npm >nul 2>nul || exit /b 1
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=10)?0:1)" >nul 2>nul
exit /b %errorlevel%

:manual
echo.
echo   Install Node.js 20.10+ from https://nodejs.org (LTS), or run:
echo     winget install OpenJS.NodeJS.LTS
echo   then double-click start.bat again. See docs\SETUP-WINDOWS.md.
echo.
pause
exit /b 1

:failed
echo.
echo   The launcher stopped with an error. Read the messages above or .ucitelj\launcher.log
echo.
pause
exit /b 1
