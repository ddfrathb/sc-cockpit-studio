@echo off
setlocal
title Star Citizen 5.0 Cockpit Studio - Local Desktop Mode

set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..") do set "APP_ROOT=%%~fI"

echo.
echo ==============================================================
echo   Star Citizen 5.0 Cockpit Studio - Local Companion Launcher
echo ==============================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js was not found on your PATH.
    echo.
    echo Please install Node.js LTS from https://nodejs.org/ and re-run this launcher.
    echo Or use the instant hosted Web App version in Chrome/Edge!
    echo.
    pause
    exit /b 1
)

pushd "%APP_ROOT%"

if not exist "dist\index.html" (
    echo [INFO] First-time setup: building the Cockpit Studio web bundle...
    if not exist "node_modules" (
        echo [INFO] Installing dependencies...
        call npm install
        if errorlevel 1 (
            echo [ERROR] npm install failed.
            popd
            pause
            exit /b 1
        )
    )
    call npm run build
    if errorlevel 1 (
        echo [ERROR] Production build failed.
        popd
        pause
        exit /b 1
    )
)

echo [INFO] Starting local bridge on http://127.0.0.1:4173 ...
node "%APP_ROOT%\launcher\sc-cockpit-bridge.mjs" %*
set "EXIT_CODE=%ERRORLEVEL%"

popd
if not "%EXIT_CODE%"=="0" (
    echo.
    echo [WARN] Bridge exited with code %EXIT_CODE%.
    pause
)
exit /b %EXIT_CODE%
