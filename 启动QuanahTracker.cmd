@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul

rem Resolve everything from this script's own folder.
set "APP_ROOT=%~dp0"
if not exist "%APP_ROOT%runtime\node.exe" goto :missing_runtime
if not exist "%APP_ROOT%dist\server.mjs" goto :missing_build

pushd "%APP_ROOT%" >nul 2>nul
if errorlevel 1 goto :missing_folder
title Quanah Tracker Local Service
echo [Quanah Tracker] Launching the local service...
echo The browser will open automatically. Close this window to stop the service.
echo.
"%APP_ROOT%runtime\node.exe" "%APP_ROOT%dist\server.mjs" --open
set "APP_EXIT=%ERRORLEVEL%"
popd >nul 2>nul
if not "%APP_EXIT%"=="0" goto :service_failed
endlocal & exit /b 0

:missing_runtime
echo [Quanah Tracker] runtime\node.exe was not found next to this launcher.
echo Extract the complete ZIP to a real folder first, then run this launcher there.
echo Do not run this launcher inside a ZIP preview and do not copy the launcher alone.
echo The extracted folder must keep runtime and dist next to this launcher.
goto :hold

:missing_build
echo [Quanah Tracker] dist\server.mjs was not found.
echo Run "pnpm build" first.
goto :hold

:missing_folder
echo [Quanah Tracker] Could not enter the application folder.
goto :hold

:service_failed
echo.
echo [Quanah Tracker] The local service stopped with an error (code %APP_EXIT%).
goto :hold

:hold
echo.
pause
endlocal & exit /b 1
