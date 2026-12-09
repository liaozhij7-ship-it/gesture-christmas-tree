import * as THREE from 'three';
import { CONFIG } from './config.js';
import { rand, TAU, damp, clamp } from './utils.js';

/* ------------------------------------------------------------------
 * 照片墙：上传的照片做成金框挂饰，沿螺旋线挂在树身；
 * 捏合手势可把某张照片拉到眼前聚焦。
 * ------------------------------------------------------------------ */

const FRAME_OUTER = 26;  // 金边宽度
const FRAME_MAT = 18;    // 内白卡纸宽度

/** 把一张图片画进「金框 + 白卡纸」的画布，生成纹理 */
function makeFramedTexture(img) {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');

  // 相框渐变（配色在 config.palette 里，可改回金色）
  const FO = CONFIG.palette.frameOuter || ['#f6e2a8', '#d4af37', '#8f6f1c', '#d4af37', '#f6e2a8'];
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, FO[0]);
  g.addColorStop(0.28, FO[1]);
  g.addColorStop(0.5, FO[2]);
  g.addColorStop(0.72, FO[3]);
  g.addColorStop(1, FO[4]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  // 白卡纸
  ctx.fillStyle = CONFIG.palette.frameMat || '#f6f2e8';
  ctx.fillRect(FRAME_OUTER, FRAME_OUTER, S - FRAME_OUTER * 2, S - FRAME_OUTER * 2);

  // 图片主体（等比裁切填满卡纸内区）
  const ix = FRAME_OUTER + FRAME_MAT;
  const iy = FRAME_OUTER + FRAME_MAT;
  const iw = S - (FRAME_OUTER + FRAME_MAT) * 2;
  const ih = iw * 1.14;
  const ratio = Math.max(iw / img.width, ih / img.height);
  const dw = img.width * ratio;
  const dh = img.height * ratio;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ix, iy, iw, ih);
  ctx.clip();
  ctx.drawImage(img, ix + (iw - dw) / 2, iy + (ih - dh) / 2, dw, dh);
  ctx.restore();

  // 内描边
  ctx.strokeStyle = CONFIG.palette.frameStroke || 'rgba(60,45,10,.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(ix, iy, iw, ih);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export class PhotoWall {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.photos = [];
    this.focused = null;
    this.held = null;                 // 正被手捏住的照片
    this.handNdc = { x: 0, y: 0 };    // 手掌在屏幕上的位置（NDC）
    this._raycaster = new THREE.Raycaster();
    this._v = new THREE.Vector3();
    this._dest = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._m = new THREE.Matrix4();
    this._target = new THREE.Vector3();
    this._hand = new THREE.Vector3();
  }

  get count() {
    return this.photos.length;
  }

  /** 载入 File 对象数组 */
  async addFiles(files) {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    return this._add(
      list.map((f) => ({ name: f.name, src: () => URL.createObjectURL(f), revoke: true }))
    );
  }

  /** 载入 images/ 目录下已固化的照片（URL 数组或 {name, url} 数组） */
  async addUrls(items) {
    const list = items.map((it) =>
      typeof it === 'string' ? { name: decodeURIComponent(it.split('/').pop()), src: () => it } : it
    );
    return this._add(list.map((it) => ({ name: it.name, src: () => it.src || it.url })));
  }

  async _add(list) {
    const room = CONFIG.photos.maxCount - this.photos.length;
    if (room <= 0) {
      return { added: 0, skipped: list.length, reason: 'max' };
    }
    const usable = list.slice(0, room);
    let added = 0;
    for (const item of usable) {
      try {
        const img = await this._decode(item.src(), item.revoke);
        this._create(img, item.name);
        added++;
      } catch (e) {
        console.warn('照片解码失败', item.name, e);
      }
    }
    this._layout();
    return {
      added,
      skipped: list.length - added,
      reason: list.length > usable.length ? 'max' : null,
    };
  }

  _decode(url, revoke) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        // 限制最大边，控制显存
        const max = CONFIG.photos.maxEdge;
        if (Math.max(img.width, img.height) > max) {
          const s = max / Math.max(img.width, img.height);
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * s);
          c.height = Math.round(img.height * s);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          if (revoke) URL.revokeObjectURL(url);
          resolve(c);
        } else {
          if (revoke) URL.revokeObjectURL(url);
          resolve(img);
        }
      };
      img.onerror = (e) => {
        if (revoke) URL.revokeObjectURL(url);
        reject(e);
      };
      img.src = url;
    });
  }

  _create(img, name) {
    const tex = makeFramedTexture(img);
    const size = CONFIG.photos.frameSize;
    const geo = new THREE.PlaneGeometry(size, size * 1.14);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      side: THREE.DoubleSide,
      transparent: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.isPhoto = true;

    this.group.add(mesh);
    this.photos.push({
      mesh,
      name: name || 'photo',
      pos: new THREE.Vector3(),
      scatter: new THREE.Vector3(),
      home: new THREE.Vector3(),
      scale: 1,
      targetScale: 1,
      bob: rand(0, TAU),
    });
  }

  /** 沿螺旋线重排所有照片 */
  _layout() {
    const n = this.photos.length;
    const C = CONFIG.photos;
    const H = CONFIG.tree.height;
    for (let i = 0; i < n; i++) {
      const p = this.photos[i];
      const t = n === 1 ? 0.45 : i / (n - 1);
      const angle = t * C.helixTurn * TAU + 0.4;
      const radius = C.helixRadius * (0.82 + 0.18 * Math.sin(t * Math.PI));
      const y = 2.2 + t * (H * 0.88);
      p.home = new THREE.Vector3(
        Math.cos(angle) * radius,
        y,
        Math.sin(angle) * radius
      );
      // 星云态下的散开位置
      const r = rand(16, 29);
      const u = rand(-1, 1);
      const th = rand(0, TAU);
      const s = Math.sqrt(1 - u * u);
      p.scatter = new THREE.Vector3(
        r * s * Math.cos(th),
        H * 0.5 + u * r * 0.6,
        r * s * Math.sin(th)
      );
    }
  }

  /** 找到离给定 NDC 坐标最近的照片 */
  nearest(ndcX, ndcY) {
    let best = null;
    let bestD = Infinity;
    for (const p of this.photos) {
      this._v.copy(p.pos).project(this.camera);
      const d = Math.hypot(this._v.x - ndcX, this._v.y - ndcY);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  focus(photo) {
    if (!photo) return;
    this.held = null;
    this.focused = photo;
  }

  clearFocus() {
    this.focused = null;
  }

  /* ---------------- 抓放：捏住跟手，松开挂回树上 ---------------- */

  /** 捏住一张照片（之后它会跟着手移动） */
  grab(photo) {
    if (!photo) return;
    this.focused = null;
    this.held = photo;
  }

  /** 更新手在屏幕上的位置（NDC，-1~1） */
  setHand(ndcX, ndcY) {
    this.handNdc.x = clamp(ndcX, -1, 1);
    this.handNdc.y = clamp(ndcY, -1, 1);
  }

  /**
   * 松手：把照片挂到树上，位置由松手时手的位置决定
   * （左右 → 绕树的方位角，上下 → 高度），半径贴合树身轮廓。
   * @returns {boolean} 是否真的挂回了一张
   */
  release() {
    const p = this.held;
    if (!p) return false;
    this.held = null;

    const C = CONFIG.photos;
    const T = CONFIG.tree;
    // 手的高低 → 树身高度（留出底部和树尖）
    const t = clamp((this.handNdc.y + 1) / 2, 0.08, 0.9);
    const y = 2.2 + t * (T.height * 0.88);
    // 手的左右 → 相对当前相机方位的方位角
    const camAz = Math.atan2(this.camera.position.z, this.camera.position.x);
    const angle = camAz + this.handNdc.x * 1.5;
    const radius = Math.max(1.2, C.helixRadius * 0.9 * Math.pow(1 - t, 0.8));
    p.home = new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    return true;
  }

  /** 射线拾取：返回被点中的照片 */
  pick(clientX, clientY) {
    if (!this.photos.length) return null;
    const nx = (clientX / window.innerWidth) * 2 - 1;
    const ny = -(clientY / window.innerHeight) * 2 + 1;
    this._raycaster.setFromCamera({ x: nx, y: ny }, this.camera);
    const hits = this._raycaster.intersectObjects(
      this.photos.map((p) => p.mesh),
      false
    );
    if (!hits.length) return null;
    return this.photos.find((p) => p.mesh === hits[0].object) || null;
  }

  update(dt, time, morph) {
    const cam = this.camera;
    // 相机前方的聚焦位置
    cam.getWorldDirection(this._v);
    this._target.copy(cam.position).addScaledVector(this._v, CONFIG.photos.focusDistance);

    // 手的位置：沿「相机 → 手所在屏幕点」的射线，取同样距离
    this._v
      .set(this.handNdc.x, this.handNdc.y, 0.5)
      .unproject(cam)
      .sub(cam.position)
      .normalize();
    this._hand.copy(cam.position).addScaledVector(this._v, CONFIG.photos.focusDistance);

    for (const p of this.photos) {
      const isFocus = this.focused === p;
      const isHeld = this.held === p;

      // 目标点：捏在手里 / 聚焦 / 树上 / 星云
      const home = p.home || new THREE.Vector3();
      const dest = this._dest;
      if (isHeld) {
        dest.copy(this._hand);
      } else if (isFocus) {
        dest.copy(this._target);
      } else {
        dest.copy(home).lerp(p.scatter, morph);
      }

      // 悬浮呼吸（手里的照片不晃，方便对准）
      if (!isHeld) dest.y += Math.sin(time * 1.1 + p.bob) * 0.28;

      const k = isFocus || isHeld ? 5.5 : 3.2;
      p.pos.x = damp(p.pos.x, dest.x, k, dt);
      p.pos.y = damp(p.pos.y, dest.y, k, dt);
      p.pos.z = damp(p.pos.z, dest.z, k, dt);
      p.mesh.position.copy(p.pos);

      // 朝向相机
      this._m.lookAt(p.pos, cam.position, cam.up);
      this._q.setFromRotationMatrix(this._m);
      p.mesh.quaternion.slerp(this._q, 1 - Math.exp(-6 * dt));

      const want = isHeld
        ? CONFIG.photos.holdScale
        : isFocus
        ? CONFIG.photos.focusScale
        : 1;
      p.scale = damp(p.scale, want, 5, dt);
      p.mesh.scale.setScalar(p.scale);

      // 聚焦或捏住时其它照片压暗
      const dim = (this.focused || this.held) && !isFocus && !isHeld ? 0.32 : 1;
      p.mesh.material.opacity = damp(p.mesh.material.opacity, dim, 5, dt);
    }
  }
}
