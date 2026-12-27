@echo off
setlocal
call "%~1\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
mt.exe -nologo "-inputresource:%~3;#1" -manifest "%~dp0..\native\dpi.manifest" -out:product.manifest || exit /b 1
rc /nologo /I. /fo product.res "%~dp0..\native\product.rc" || exit /b 1
cl /nologo /std:c++17 /EHsc /MT /O1 /utf-8 "%~dp0..\native\launcher.cpp" product.res user32.lib /link /SUBSYSTEM:WINDOWS /OUT:"NCM PixelBar Lyrics.exe" || exit /b 1
cl /nologo /std:c++17 /EHsc /bigobj /MT /O1 /LD /utf-8 /DHOST_BINARY=\"node.exe\" /I. /I"node-v22.24.0\include\node" "%~dp0..\native\gsmtc.cpp" "%~dp0..\native\win32.cpp" "%~2" /link /OUT:gsm.node /DELAYLOAD:node.exe delayimp.lib cache\node.lib windowsapp.lib user32.lib shell32.lib advapi32.lib gdi32.lib dwmapi.lib
exit /b %errorlevel%
