@echo off
chcp 65001 >nul
cd /d "%~dp0"
start "" /b cmd /c "ping -n 10 127.0.0.1 >nul & start http://localhost:8600"
.venv\Scripts\python.exe web\server.py
pause
