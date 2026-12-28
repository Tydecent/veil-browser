@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "target=build:win"
if not "%~2"=="" goto usage
if /i "%~1"=="--help" goto help
if /i "%~1"=="--signed" (
    set "target=build:win:signed"
) else if not "%~1"=="" goto usage

pushd "%~dp0.." || exit /b 1
if not exist "package.json" goto missing
if not exist "package-lock.json" goto missing
where.exe node.exe >nul 2>&1 || goto tools
where.exe npm.cmd >nul 2>&1 || goto tools

if not exist "node_modules\.bin\electron-builder.cmd" goto install
if not exist "node_modules\.bin\electron.cmd" goto install
call npm.cmd ls --depth=0 --include=dev >nul 2>&1
if not errorlevel 1 goto test

:install
echo Installing locked dependencies...
call npm.cmd ci --include=dev
if errorlevel 1 goto failed

:test
echo Running network tests...
call npm.cmd test
if errorlevel 1 goto failed
echo Building Windows x64 installer and ZIP...
call npm.cmd run %target%
if errorlevel 1 goto failed
echo Build complete. Output directory: "%CD%\dist"
popd
exit /b 0

:failed
set "rc=%errorlevel%"
echo Build failed with exit code %rc%. 1>&2
popd
exit /b %rc%

:missing
echo Missing package.json or package-lock.json in "%CD%". 1>&2
popd
exit /b 1

:tools
echo Install Node.js 24 with npm and reopen the terminal. 1>&2
popd
exit /b 1

:usage
echo Usage: build-win.bat [--signed] 1>&2
exit /b 2

:help
echo Usage: build-win.bat [--signed]
echo Build the Windows x64 installer and ZIP in dist.
echo --signed requires a configured code signing certificate.
exit /b 0
