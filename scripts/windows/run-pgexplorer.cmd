@echo off
REM Wrapper used by the PGExplorer scheduled task. Paths are filled in by install-services.ps1 if needed.
cd /d "%~dp0..\.."
if not exist logs mkdir logs
"node.exe" server\index.js >> logs\pgexplorer.log 2>&1
