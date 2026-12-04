@echo off
REM Copies the running app's database to backups\ in this project folder.
cd /d "%~dp0.."
if not exist backups mkdir backups
for /f %%t in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set STAMP=%%t
docker exec kanvas-studio python backup.py /app/data/backup.db
if errorlevel 1 exit /b 1
docker cp kanvas-studio:/app/data/backup.db "backups\kanvas-%STAMP%.db"
if errorlevel 1 exit /b 1
echo Backup saved: backups\kanvas-%STAMP%.db
