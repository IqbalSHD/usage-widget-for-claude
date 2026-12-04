@echo off
rem Double-click to run the widget from this source folder.
rem This window closes by itself once the widget starts. Quit from the tray icon.
cd /d "%~dp0"

where npm >nul 2>nul || (
  echo Node.js is not installed. Get it from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo First run: installing dependencies...
  call npm ci || (pause & exit /b 1)
)

rem Makes assets\tray.ico, the same step "npm start" runs first.
call npm run assets --silent || (pause & exit /b 1)

start "" "node_modules\electron\dist\electron.exe" .
