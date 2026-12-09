@echo off
chcp 65001 >nul
cd /d "%~dp0"
title MatHPC Workbench
rem Some shells export ELECTRON_RUN_AS_NODE, which would stop Electron from opening a
rem window and run it as plain Node instead. Clear it for this process only.
set ELECTRON_RUN_AS_NODE=
if not exist "MatHPC-Workbench.exe" (
  echo MatHPC-Workbench.exe was not found. Extract the complete ZIP first.
  pause
  exit /b 1
)
start "" "MatHPC-Workbench.exe" %*
exit /b 0
