@echo off
cd /d "%~dp0"
git pull --ff-only
if errorlevel 1 echo Aggiornamento fallito: avvio la versione locale.
npm start
pause
