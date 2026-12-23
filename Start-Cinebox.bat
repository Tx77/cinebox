@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\cinebox-desktop.ps1" -Action start -AppWindow
