@echo off
rem Install the always-on-top schedule/memo window
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f=Join-Path $env:TEMP 'pin_window.ps1'; Invoke-WebRequest -UseBasicParsing 'https://caterjuni9048-cell.github.io/ai-biseo-release/pc/pin_window.ps1' -OutFile $f; & $f -Install"
pause
