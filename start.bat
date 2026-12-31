@echo off
rem Double-click to run FoodRelay AI on this computer. It opens in your browser when it is ready.
rem Options: start.bat --no-ai            use the backup rules, no AI requests
rem          start.bat --host 0.0.0.0     let a phone on the same Wi-Fi open it
title FoodRelay AI
setlocal
cd /d "%~dp0"
set "URL=http://localhost:8010"

curl -s -f -m 3 %URL%/api/health >nul 2>&1
if not errorlevel 1 (
  echo FoodRelay is already running. Opening it now.
  if not defined NO_BROWSER start "" %URL%
  exit /b 0
)

if exist .venv\Scripts\python.exe goto :packages
echo First run: setting up Python. This takes a few minutes and needs the internet.
where python >nul 2>&1 || (echo Python is missing. Install Python 3.12 from python.org and tick "Add to PATH". & goto :failed)
python -m venv .venv || goto :failed

:packages
fc /b backend\requirements.txt .venv\installed.txt >nul 2>&1 && goto :website
echo Installing Python packages...
.venv\Scripts\python -m pip install -q --disable-pip-version-check -r backend\requirements.txt || goto :failed
copy /y backend\requirements.txt .venv\installed.txt >nul

:website
where npm >nul 2>&1 || goto :nobuild
if not exist frontend\node_modules (
  echo Installing website packages...
  pushd frontend
  call npm install --no-audit --no-fund
  popd
)
echo Preparing the website...
pushd frontend
call npm run build >"%TEMP%\foodrelay-build.log" 2>&1
set "BUILD=%errorlevel%"
popd
if "%BUILD%"=="0" goto :run
type "%TEMP%\foodrelay-build.log"
if not exist frontend\dist\index.html goto :failed
echo The new build failed, so the last working one will be used.
goto :run

:nobuild
if not exist frontend\dist\index.html (echo Node.js is missing. Install Node 22 from nodejs.org. & goto :failed)

:run
echo.
echo FoodRelay is starting at %URL%
echo Keep this window open. Close it to stop FoodRelay.
echo.
if not defined NO_BROWSER start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 60;$i++){curl.exe -s -f -m 3 -o NUL '%URL%/api/health'; if($LASTEXITCODE -eq 0){Start-Process '%URL%'; break}; Start-Sleep 1}"
.venv\Scripts\python backend\run.py %*
if errorlevel 1 goto :failed
exit /b 0

:failed
echo.
echo FoodRelay stopped. The message above says what went wrong.
pause
exit /b 1
