@echo off
echo Stopping Kanvas Studio...

docker stop kanvas-studio 2>nul
docker rm kanvas-studio 2>nul

echo App stopped.
