#!/bin/sh
# 手势粒子圣诞树 - Linux / macOS 启动脚本
cd "$(dirname "$0")" || exit 1

echo ""
echo "  ============================================"
echo "     手势粒子圣诞树 - 启动中"
echo "  ============================================"
echo ""

if command -v node >/dev/null 2>&1; then
  node server.js
elif command -v python3 >/dev/null 2>&1; then
  python3 -m http.server 8000
elif command -v python >/dev/null 2>&1; then
  python -m http.server 8000
else
  echo "  [错误] 没有找到 Node.js 或 Python。"
  echo "  请安装其一，或手动执行: python3 -m http.server 8000"
  exit 1
fi
