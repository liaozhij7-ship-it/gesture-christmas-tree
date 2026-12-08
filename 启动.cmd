@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo.
echo   ============================================
echo      手势粒子圣诞树 - 一键启动
echo   ============================================
echo.

where node >nul 2>nul
if %errorlevel%==0 (
  echo   [1/2] 正在启动本地服务...
  start "" cmd /c "timeout /t 2 >nul"
  node server.js
  goto :eof
)

echo   未检测到 Node.js，改用 Python 启动...
where python >nul 2>nul
if %errorlevel%==0 (
  start "" cmd /c "timeout /t 2 >nul"
  python -m http.server 8000
  goto :eof
)

where py >nul 2>nul
if %errorlevel%==0 (
  start "" cmd /c "timeout /t 2 >nul"
  py -m http.server 8000
  goto :eof
)

echo.
echo   [错误] 没有找到 Node.js 或 Python。
echo   请任选一种方式运行：
echo     - 安装 Node.js 后重新双击本文件
echo     - 或在有 Python 的机器上执行: python -m http.server 8000
echo.
pause
