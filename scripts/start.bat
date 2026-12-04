@echo off
cd /d "%~dp0.."
echo Building and starting Kanvas Studio...

REM Build Docker image
docker build -t kanvas-studio .
if errorlevel 1 exit /b 1

REM AI settings (provider, model, API key) and the invite code are kept in a folder in your user directory
if not exist "%USERPROFILE%\.kanvas-studio" mkdir "%USERPROFILE%\.kanvas-studio"

REM First run: set the admin password and create the invite code (asks nothing afterwards)
docker run --rm -it -v kanvas-studio-data:/app/data -v "%USERPROFILE%\.kanvas-studio:/app/config" kanvas-studio python setup_team.py
if errorlevel 1 exit /b 1

REM Stop any existing container
docker stop kanvas-studio 2>nul
docker rm kanvas-studio 2>nul

REM Load env file if present
set ENV_FILE_ARG=
if exist .env (
  set ENV_FILE_ARG=--env-file .env
) else (
  echo Note: .env not found. Set the AI API key in the app ^(AI chat - settings^) or add OPENROUTER_API_KEY to .env.
)

REM Run container
docker run -d ^
  --name kanvas-studio ^
  --restart unless-stopped ^
  -p 8000:8000 ^
  -v kanvas-studio-data:/app/data ^
  -v "%USERPROFILE%\.kanvas-studio:/app/config" ^
  %ENV_FILE_ARG% ^
  --env-file "%USERPROFILE%\.kanvas-studio\team.env" ^
  kanvas-studio
if errorlevel 1 exit /b 1

echo.
echo App is running at http://localhost:8000
echo Team members on the same network use this PC's IPv4 address (run: ipconfig), port 8000
echo To stop, run: scripts\stop.bat
