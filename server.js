#!/usr/bin/env node
/**
 * 零依赖本地静态服务器
 * 为什么需要它：浏览器只允许在 http://localhost 或 https:// 下
 *   ① 用 ES Module + importmap 加载 Three.js
 *   ② 调用摄像头 getUserMedia
 * 直接双击 index.html（file://）会被浏览器拦截，所以必须走这个脚本。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = __dirname;
const START_PORT = Number(process.env.PORT || 8000);
const HOST = '127.0.0.1';

const IMAGE_DIR = path.join(ROOT, 'images');
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function send(res, code, body, headers = {}) {
  res.writeHead(code, {
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    ...headers,
  });
  res.end(body);
}

function serve(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return send(res, 400, 'Bad Request');
  }
  if (urlPath === '/') urlPath = '/index.html';

  // 固化照片清单：返回 images/ 目录下的所有图片文件名（排序稳定）
  if (urlPath === '/api/images') {
    return fs.readdir(IMAGE_DIR, { withFileTypes: true }, (err, entries) => {
      if (err) return send(res, 200, JSON.stringify({ files: [], total: 0 }), {
        'Content-Type': 'application/json; charset=utf-8',
      });
      const files = entries
        .filter((e) => e.isFile() && IMAGE_EXT.has(path.extname(e.name).toLowerCase()))
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true }));

      // 顺手把清单写回 images/manifest.json，供 GitHub Pages 等纯静态托管使用。
      // 只在内容变化时写；写失败（只读目录等）不影响接口本身。
      const manifestPath = path.join(IMAGE_DIR, 'manifest.json');
      const manifest = JSON.stringify({ files }, null, 2) + '\n';
      fs.readFile(manifestPath, 'utf8', (rErr, current) => {
        if (rErr || current !== manifest) {
          fs.writeFile(manifestPath, manifest, (wErr) => {
            if (wErr) console.warn('（提示）manifest.json 写入失败：', wErr.code || wErr.message);
          });
        }
      });

      return send(res, 200, JSON.stringify({ files, total: files.length }), {
        'Content-Type': 'application/json; charset=utf-8',
      });
    });
  }

  const filePath = path.join(ROOT, urlPath);
  // 防目录穿越
  if (!filePath.startsWith(ROOT)) return send(res, 403, 'Forbidden');

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      return send(res, 404, `404 Not Found: ${urlPath}`);
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function openBrowser(url) {
  const cmd =
    process.platform === 'win32'
      ? { file: 'cmd', args: ['/c', 'start', '""', url.replace(/&/g, '^&')] }
      : process.platform === 'darwin'
      ? { file: 'open', args: [url] }
      : { file: 'xdg-open', args: [url] };
  try {
    spawn(cmd.file, cmd.args, { detached: true, stdio: 'ignore' }).unref();
  } catch (e) {
    console.log('（无法自动打开浏览器，请手动访问上面的地址）');
  }
}

function listen(port, attempt = 0) {
  const server = http.createServer(serve);
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && attempt < 20) {
      listen(port + 1, attempt + 1);
    } else {
      console.error('启动失败：', e.message);
      process.exit(1);
    }
  });
  server.listen(port, HOST, () => {
    const url = `http://${HOST}:${port}/`;
    console.log('');
    console.log('  🎄  手势粒子圣诞树已启动');
    console.log('  ───────────────────────────────────');
    console.log(`  访问地址： ${url}`);
    console.log(`  演示模式： ${url}?demo=1`);
    console.log('  停止服务： Ctrl + C');
    console.log('');
    openBrowser(url);
  });
}

listen(START_PORT);
