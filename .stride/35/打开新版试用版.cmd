@echo off
cd /d "%~dp0"
set BEAN35_BUILD_SLOT=preview-align10
python preview.py reopen
if errorlevel 1 pause
