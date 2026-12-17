@echo off
REM BATSOS Application Launcher
REM Launches the installed app, otherwise starts the newest installer in dist-electron.

setlocal enabledelayedexpansion

for %%P in ("%LOCALAPPDATA%\Programs\BATSOS\BATSOS.exe" "%PROGRAMFILES%\BATSOS\BATSOS.exe" "%PROGRAMFILES(X86)%\BATSOS\BATSOS.exe") do (
    if exist %%P (
        start "" %%P
        exit /b 0
    )
)

echo BATSOS is not installed. Starting installer...
cd /d "%~dp0dist-electron"
set "INSTALLER="
for /f "delims=" %%F in ('dir /b /o:d "BATSOS-Setup-*.exe" 2^>nul') do set "INSTALLER=%%F"
if defined INSTALLER (
    start "" "!INSTALLER!"
    exit /b 0
)
echo Error: no BATSOS-Setup-*.exe found in dist-electron. Run "npm run build:installer" first.
pause
exit /b 1
