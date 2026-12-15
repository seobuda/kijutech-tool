@echo off
setlocal
cd /d "%~dp0"
for /f "delims=" %%i in ('%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -Command "(Get-AppxPackage OpenAI.Codex).InstallLocation"') do set "PATH=%%i\app\resources;%PATH%"
if /i "%~1"=="nativo" (
  title Brain F0 - Avisos
  python -I -B -X utf8 scripts\brain_nativo.py
) else (
  python -I -B -X utf8 scripts\brain_terminales.py
)
if errorlevel 1 pause
