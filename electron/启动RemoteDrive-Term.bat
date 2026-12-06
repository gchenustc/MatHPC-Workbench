@echo off
chcp 65001 >nul
cd /d "%~dp0"
title RemoteDrive-Term
rem Some shells export ELECTRON_RUN_AS_NODE, which would stop Electron from opening a
rem window and run it as plain Node instead. Clear it for this process only.
set ELECTRON_RUN_AS_NODE=
if not exist "RemoteDrive-Term.exe" (
  echo 找不到 RemoteDrive-Term.exe，请确认解压完整。
  pause
  exit /b 1
)
start "" "RemoteDrive-Term.exe" %*
exit /b 0
