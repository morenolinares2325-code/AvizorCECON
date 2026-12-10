@echo off
cd /d "%~dp0"
echo Subiendo cambios a AvizorCECON...
git push origin main
echo.
echo Hecho. Revisa en unos segundos: https://avizorcecon.morenolorenzo1982.workers.dev/app
pause
