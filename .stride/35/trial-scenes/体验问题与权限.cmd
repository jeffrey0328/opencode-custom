@echo off
cd /d "%~dp0"
python cards.py
if errorlevel 1 pause
