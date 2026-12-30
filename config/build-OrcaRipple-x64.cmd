@echo off
setlocal
pushd "%~dp0.." || exit /b 1
node config\scripts\desktop-distribution\windows\build-orcaripple.mjs
set "result=%ERRORLEVEL%"
popd
if not "%result%"=="0" echo OrcaRipple build failed. Check the first error above.
if not defined CI pause
exit /b %result%
