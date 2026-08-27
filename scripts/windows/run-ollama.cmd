@echo off
REM Wrapper used by the PGExplorer-Ollama scheduled task.
where ollama >nul 2>&1
if errorlevel 1 (
  echo ollama.exe not on PATH
  exit /b 1
)
ollama serve
