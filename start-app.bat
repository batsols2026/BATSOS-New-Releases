@echo off
REM BATPOS Application Launcher
REM Checks if app is installed, launches it. Otherwise launches installer.

setlocal enabledelayedexpansion

REM Check if app is installed in Program Files
if exist "%PROGRAMFILES%\BATPOS\BATPOS.exe" (
    start "" "%PROGRAMFILES%\BATPOS\BATPOS.exe"
    exit /b 0
)

REM Check alternate location
if exist "%PROGRAMFILES(X86)%\BATPOS\BATPOS.exe" (
    start "" "%PROGRAMFILES(X86)%\BATPOS\BATPOS.exe"
    exit /b 0
)

REM App not installed, launch installer
echo BATPOS is not installed. Starting installer...
cd /d "%~dp0dist-electron"
if exist "BATPOS Setup 2.0.0.exe" (
    start "" "BATPOS Setup 2.0.0.exe"
    exit /b 0
) else (
    echo Error: Installer not found at dist-electron\BATPOS Setup 2.0.0.exe
    pause
    exit /b 1
)
