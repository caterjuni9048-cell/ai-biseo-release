@echo off
chcp 65001 >nul
set PYTHONIOENCODING=utf-8
python "%~dp0chatgpt_pc.py" --login
echo.
pause
