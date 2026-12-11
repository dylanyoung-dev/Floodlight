@echo off
rem Starts Floodlight from source (npm run dev). The dev window pins to the taskbar with this as its
rem relaunch command, so the pin starts the dev app (see devTaskbar in src/main/index.ts).
cd /d "%~dp0.."
title Floodlight (dev)
npm run dev
