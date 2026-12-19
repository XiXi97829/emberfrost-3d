@echo off
rem Emberfrost 3D - one-click launcher for Windows (local + online co-op, port 8787)
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
if not exist dist\index.html (
  echo Building the game...
  call npm run build
)
echo.
echo Starting Emberfrost 3D at http://localhost:8787 ...
start "" "http://localhost:8787"
node server/index.mjs
pause
