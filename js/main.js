import * as THREE from 'three';
import { CONFIG } from './config.js';
import { createStage, OrbitRig } from './stage.js';
import { createTree } from './tree.js';
import { PhotoWall } from './photos.js';
import { GestureReader } from './gestures.js';
import { createFireworks } from './fireworks.js';
import { clamp, damp } from './utils.js';

/* ------------------------------------------------------------------
 * 主控：状态机 + 渲染循环 + UI
 * 状态：TREE（聚成树） / SCATTER（散成星云） / FOCUS（聚焦照片）
 * ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);

const canvas = $('stage');
const stage = createStage(canvas);
const { renderer, scene, camera, composer } = stage;

const rig = new OrbitRig(camera, canvas);
const tree = createTree(scene);
const wall = new PhotoWall(scene, camera);
const fireworks = createFireworks(scene);

/* ---------------- 状态 ---------------- */
const state = {
  mode: 'TREE',       // TREE | SCATTER
  morph: 0,           // 0 = 树, 1 = 星云
  morphTarget: 0,
  focusMode: false,   // 照片聚焦模式
  holding: false,     // 正捏着一张照片
  demoFired: false,   // 演示模式本轮是否已放过烟花
  demo: false,
  demoT: 0,
  demoIndex: 0,
};

const GESTURE_LABEL = {
  none: '—',
  fist: '✊ 握拳',
  open: '🖐️ 张手',
  pinch: '🤏 捏合',
  heart: '🫶 比心',
};
const MODE_LABEL = { TREE: '树形态', SCATTER: '星云形态' };

/* ---------------- 手势 ---------------- */
const video = $('cam');
const reader = new GestureReader(video, $('camOverlay'));

// 摄像头预览小窗：默认不显示（config.js 里 ui.showCameraPreview 可打开）
if (!CONFIG.ui?.showCameraPreview) {
  reader.showOverlay = false;
  $('camBox').classList.add('hidden');
}

reader.onGesture = (g) => {
  if (g === 'fist') {
    setMode('TREE');
  } else if (g === 'open') {
    setMode('SCATTER');
  } else if (g === 'heart') {
    fireFireworks();
  }
};

reader.onPinchStart = () => {
  // 捏住 → 抓起离手最近的一张照片，之后跟着手移动
  if (!wall.count) return;
  const p = wall.nearest(reader.palmX * 2 - 1, -(reader.palmY * 2 - 1));
  if (!p) return;
  wall.grab(p);
  state.holding = true;
  toast(`抓住：${p.name}（松手挂回树上）`);
};

reader.onPinchEnd = () => {
  // 松手 → 挂到树上，位置由松手时手的位置决定
  if (!state.holding) return;
  const dropped = wall.release();
  state.holding = false;
  if (dropped) toast('已挂回树上');
};

function fireFireworks() {
  if (fireworks.launch()) toast('🫶 烟花！');
}

function setMode(mode) {
  if (state.mode === mode) return;
  state.mode = mode;
  state.morphTarget = mode === 'SCATTER' ? 1 : 0;
  if (mode === 'TREE') {
    wall.clearFocus();
    state.focusMode = false;
    if (state.holding) {
      wall.release();
      state.holding = false;
    }
  }
  updateStatus();
}

/* ---------------- UI ---------------- */
const els = {
  title: $('title'),
  camBtn: $('btnCam'),
  photoBtn: $('btnPhoto'),
  saveBtn: $('btnSave'),
  resetBtn: $('btnReset'),
  fileInput: $('fileInput'),
  camBox: $('camBox'),
  camStatus: $('camStatus'),
  stateLabel: $('stateLabel'),
  gestureLabel: $('gestureLabel'),
  photoLabel: $('photoLabel'),
  saveInfo: $('saveInfo'),
  fpsLabel: $('fpsLabel'),
  toast: $('toast'),
  loader: $('loader'),
  dropHint: $('dropHint'),
  focusCaption: $('focusCaption'),
};

let toastTimer = null;
function toast(msg, ms = 2200) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
}

/** 把摄像头/模型加载的失败原因翻译成人话，并给出下一步 */
function describeCameraError(e, stage) {
  const name = e?.name || '';
  if (stage === 'init') {
    return '手势模型加载失败（模型约 27MB）：请检查网络后重试，或换用系统自带浏览器';
  }
  if (name === 'UnsupportedError' || !window.isSecureContext) {
    return '这个浏览器拿不到摄像头：如果你是在微信/QQ/微博等 App 里打开的，请点右上角「在浏览器中打开」；也必须是 https 或 localhost 地址';
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return '浏览器没给摄像头权限：点地址栏左边的图标 → 允许摄像头，然后重新点「开启摄像头」';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return '没检测到摄像头：确认设备有摄像头且未被系统禁用';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return '摄像头被其他应用占着：先关掉相机、微信视频、腾讯会议等，再重试';
  }
  return '摄像头不可用：' + (e?.message || e);
}

function updateStatus() {
  els.stateLabel.textContent = MODE_LABEL[state.mode];
  els.gestureLabel.textContent = GESTURE_LABEL[reader.gesture] || '—';
  els.photoLabel.textContent = `照片 ${wall.count}`;
}

els.camBtn.addEventListener('click', async () => {
  if (reader.running) {
    reader.stop();
    els.camBtn.textContent = '开启摄像头';
    els.camBtn.classList.remove('on');
    els.camBox.classList.add('off');
    els.camStatus.textContent = '摄像头未开启';
    els.camStatus.classList.remove('on', 'err');
    toast('摄像头已关闭');
    return;
  }
  els.camBtn.textContent = '加载模型中…';
  els.camStatus.classList.remove('err');
  let stage = 'init';
  try {
    await reader.init();
    stage = 'camera';
    els.camBtn.textContent = '启动摄像头…';
    await reader.startCamera();
    els.camBtn.textContent = '关闭摄像头';
    els.camBtn.classList.add('on');
    els.camBox.classList.remove('off');
    els.camStatus.textContent = '手势识别运行中';
    els.camStatus.classList.add('on');
    if (!CONFIG.ui?.showCameraPreview) els.camBox.classList.add('hidden');   // 成功后再按配置收起小窗
    toast('摄像头已开启 · 试试握拳 / 张手');
  } catch (e) {
    console.error(e);
    els.camBtn.textContent = '开启摄像头';
    // 失败原因留在界面上（不只弹一下就消失），手机上一眼能看到
    const msg = describeCameraError(e, stage);
    // 预览小窗默认是隐藏的（showCameraPreview=false），失败时必须显示出来，否则看不到原因
    els.camBox.classList.remove('off', 'hidden');
    els.camStatus.textContent = msg;
    els.camStatus.classList.remove('on');
    els.camStatus.classList.add('err');
    toast(msg, 8000);
  }
});

els.photoBtn.addEventListener('click', () => els.fileInput.click());

els.fileInput.addEventListener('change', async (e) => {
  const files = e.target.files;
  if (files?.length) await ingest(files);
  e.target.value = '';
});

async function ingest(files) {
  const res = await wall.addFiles(files);
  if (res.added) toast(`已挂上 ${res.added} 张照片`);
  if (res.reason === 'max') toast(`照片最多 ${CONFIG.photos.maxCount} 张，多余的已跳过`);
  updateStatus();
}

// 拖拽上传
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;
  els.dropHint.classList.add('show');
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) els.dropHint.classList.remove('show');
});
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  els.dropHint.classList.remove('show');
  const files = e.dataTransfer?.files;
  if (files?.length) await ingest(files);
});

// 保存图片
els.saveBtn.addEventListener('click', () => {
  try {
    composer.render();
    const dataURL = renderer.domElement.toDataURL('image/png');
    const bin = atob(dataURL.split(',')[1]);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    const blob = new Blob([buf], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `christmas-tree-${Date.now()}.png`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
    const mb = (blob.size / 1024 / 1024).toFixed(1);
    els.saveInfo.textContent = `上次导出 ${mb} MB`;
    toast(`已保存当前画面 · ${mb} MB`);
  } catch (e) {
    console.error('保存失败', e);
    toast('保存失败：' + (e?.message || e));
  }
});

// 重置
els.resetBtn.addEventListener('click', () => {
  setMode('TREE');
  wall.clearFocus();
  toast('已重置为树形态');
});

// 标题可编辑，存本地
els.title.addEventListener('blur', () => {
  localStorage.setItem('gtx-title', els.title.textContent.trim() || 'Merry Christmas');
});
const savedTitle = localStorage.getItem('gtx-title');
if (savedTitle) els.title.textContent = savedTitle;

/* ---------------- 键盘 ---------------- */
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 't') setMode('TREE');
  else if (k === 's') setMode('SCATTER');
  else if (k === 'f') fireFireworks();
  else if (k === 'h') document.body.classList.toggle('ui-hidden');
  else if (k === 'escape') {
    wall.clearFocus();
    if (state.holding) {
      wall.release();
      state.holding = false;
    }
  }
  else if (k === 'd') {
    console.log('[gesture]', reader.gesture, reader.raw, {
      palmX: reader.palmX,
      palmY: reader.palmY,
    });
  }
});

// 点击照片 → 聚焦
canvas.addEventListener('click', (e) => {
  if (state.holding) {
    wall.release();
    state.holding = false;
  }
  const p = wall.pick(e.clientX, e.clientY);
  if (p) {
    wall.focus(p);
    state.focusMode = true;
    toast(`聚焦：${p.name}`);
  } else {
    wall.clearFocus();
    state.focusMode = false;
  }
});

/* ---------------- 演示模式 ?demo=1 ---------------- */
if (new URLSearchParams(location.search).get('demo') === '1') {
  state.demo = true;
  document.body.classList.add('ui-hidden');
}

/* ---------------- 渲染循环 ---------------- */
const clock = new THREE.Clock();
let time = 0;
let fpsAcc = 0;
let fpsFrames = 0;

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  time += dt;

  // 演示模式：自动轮播（聚树 → 星云 → 抓放照片 → 聚焦照片 → 烟花）
  if (state.demo) {
    state.demoT += dt;
    const cycle = 11;
    const phase = state.demoT % cycle;
    const idx = Math.floor(state.demoT / cycle) % Math.max(1, wall.count);
    const p = wall.photos[idx];

    if (phase < cycle * 0.24) {
      setMode('TREE');
    } else if (phase < cycle * 0.44) {
      setMode('SCATTER');
    } else if (phase < cycle * 0.66) {
      // 抓放：抓起一张 → 带着它移动 → 松手挂回树上
      setMode('TREE');
      if (p && !state.holding) {
        wall.grab(p);
        state.holding = true;
      }
      if (state.holding) {
        const k = (phase - cycle * 0.44) / (cycle * 0.22);
        wall.setHand(Math.sin(k * Math.PI * 2) * 0.55, 0.35 - k * 0.7);
      }
    } else if (phase < cycle * 0.86) {
      if (state.holding) {
        wall.release();
        state.holding = false;
      }
      setMode('TREE');
      if (p) {
        wall.focus(p);
        state.focusMode = true;
      }
    } else {
      if (state.focusMode) {
        wall.clearFocus();
        state.focusMode = false;
      }
      if (!state.demoFired) {
        fireworks.launch();
        state.demoFired = true;
      }
    }
    if (phase < cycle * 0.86) state.demoFired = false;
  }

  // 形态插值
  state.morph = damp(state.morph, state.morphTarget, CONFIG.morph.speed, dt);
  if (Math.abs(state.morph - state.morphTarget) < 0.001) {
    state.morph = state.morphTarget;
  }
  tree.setMorph(state.morph);
  tree.update(dt, time);

  // 手势 → 视角
  if (reader.running && reader.landmarks) {
    rig.setHand((reader.palmX - 0.5) * 2, (reader.palmY - 0.5) * 2);
    wall.setHand(reader.palmX * 2 - 1, -(reader.palmY * 2 - 1));
  } else {
    rig.setHand(0, 0);
  }
  rig.update(dt);

  wall.update(dt, time, state.morph);
  fireworks.update(dt);

  // 聚焦 / 捏住提示
  if (state.holding && wall.held) {
    els.focusCaption.textContent = `✋ 捏住：${wall.held.name}`;
    els.focusCaption.classList.add('show');
  } else if (state.focusMode && wall.focused) {
    els.focusCaption.textContent = `📷 ${wall.focused.name}`;
    els.focusCaption.classList.add('show');
  } else {
    els.focusCaption.classList.remove('show');
  }

  composer.render();

  // FPS
  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc >= 0.5) {
    els.fpsLabel.textContent = `${Math.round(fpsFrames / fpsAcc)} FPS`;
    fpsAcc = 0;
    fpsFrames = 0;
    updateStatus();
  }
}

/* ---------------- 启动 ---------------- */
/** 读取已固化的照片清单并挂上树
 *  优先问本地服务器（server.js 的 /api/images，实时扫目录）；
 *  拿不到就退到 images/manifest.json（GitHub Pages 等纯静态托管用）。 */
async function fetchManifest() {
  const sources = [
    ['api/images', '本地服务器'],
    ['images/manifest.json', 'images/manifest.json'],
  ];
  for (const [url, label] of sources) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json(); // 服务器返回 404 页面时会在这里抛错
      const files = Array.isArray(data) ? data : data?.files;
      if (Array.isArray(files)) {
        return { files: files.filter((f) => typeof f === 'string' && f), label };
      }
      throw new Error('清单格式不对');
    } catch (e) {
      console.info(`[images] ${label} 不可用：${e?.message || e}`);
    }
  }
  return null;
}

async function loadFixedPhotos() {
  const manifest = await fetchManifest();
  if (!manifest) {
    console.info('[images] 未找到照片清单，固化照片未加载（仍可用「上传照片」临时添加）');
    return;
  }
  if (!manifest.files.length) return;
  const items = manifest.files.map((name) => ({ name, url: 'images/' + encodeURIComponent(name) }));
  const r = await wall.addUrls(items);
  if (r.added) toast(`已挂上 ${r.added} 张照片`);
  if (r.reason === 'max') {
    toast(`照片最多 ${CONFIG.photos.maxCount} 张，多余的 ${r.skipped} 张未加载`);
  }
  updateStatus();
}

async function boot() {
  try {
    // 预编译着色器，避免第一帧卡顿
    renderer.compile(scene, camera);
  } catch (e) {
    console.warn('预编译提示', e);
  }
  tick();
  setTimeout(() => {
    els.loader.classList.add('hide');
    setTimeout(() => els.loader.remove(), 700);
  }, 350);
  updateStatus();
  await loadFixedPhotos();
}

boot();
