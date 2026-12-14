@echo off
setlocal
set "DIR=%~dp0"
echo Starting Blightwick Dev Server on http://127.0.0.1:18765/
echo   Game:   http://127.0.0.1:18765/
echo   Studio: http://127.0.0.1:18765/studio.html
echo.
python "%DIR%dev_server.py"
pause
