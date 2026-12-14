@echo off
setlocal
set "DIR=%~dp0"
where pythonw >nul 2>&1
if %errorlevel%==0 (
  start "" pythonw "%DIR%launcher.pyw"
  exit /b 0
)
where pyw >nul 2>&1
if %errorlevel%==0 (
  start "" pyw "%DIR%launcher.pyw"
  exit /b 0
)
start "" python "%DIR%launcher.pyw"
exit /b 0
