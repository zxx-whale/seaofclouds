@echo off
node "%~dp0fake-agent.mjs" %*
exit /b %errorlevel%
