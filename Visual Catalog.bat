@echo off
cd /d "%~dp0"
start "" /B pythonw dev_server.py
timeout /t 1 /nobreak >nul
start "" "http://127.0.0.1:18765/catalog.html"
