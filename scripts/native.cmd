@echo off
setlocal
call "%~1\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
cl /nologo /std:c++17 /EHsc /bigobj /MT /O1 /LD /utf-8 /DHOST_BINARY=\"node.exe\" /I"node-v22.24.0\include\node" "%~dp0..\native\gsmtc.cpp" "%~2" /link /OUT:gsm.node /DELAYLOAD:node.exe delayimp.lib cache\node.lib windowsapp.lib
exit /b %errorlevel%
