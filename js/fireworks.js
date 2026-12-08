import * as THREE from 'three';
import { CONFIG } from './config.js';
import { rand, pick, TAU } from './utils.js';

/* ------------------------------------------------------------------
 * 烟花：比心手势（或按 F）触发。
 * 一批粒子从爆点向四周炸开，受重力下落并逐渐熄灭。
 * 粒子池固定大小，循环复用，不在运行中分配内存。
 * ------------------------------------------------------------------ */

const COLORS = [0xffd98a, 0xff6b6b, 0x8fd3ff, 0xf3e2b8, 0xff9ecb, 0x9dffb0];

export function createFireworks(scene) {
  const F = CONFIG.fireworks;
  const MAX = F.particles * F.bursts * 3; // 允许几发同时在场
  const positions = new Float32Array(MAX * 3);
  const colors = new Float32Array(MAX * 3);
  const alphas = new Float32Array(MAX);
  const sizes = new Float32Array(MAX);

  // 每个粒子的运动状态（CPU 端积分）
  const vel = new Float32Array(MAX * 3);
  const life = new Float32Array(MAX);   // 剩余寿命
  const span = new Float32Array(MAX);   // 总寿命

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const uniforms = { uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aAlpha;
      attribute float aSize;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uPixelRatio * (200.0 / max(0.001, -mv.z));
        vColor = aColor;
        vAlpha = aAlpha;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5 || vAlpha <= 0.001) discard;
        float a = exp(-5.5 * d * d);
        gl_FragColor = vec4(vColor * (0.35 + 0.85 * a), a * vAlpha * 0.55);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  let cursor = 0;
  let cooldown = 0;
  let alive = 0;
  const pending = []; // 待发射的烟花（用于错开时间）
  const c = new THREE.Color();

  function spawnOne(x, y, z) {
    const color = c.set(pick(COLORS));
    const n = F.particles;
    for (let i = 0; i < n; i++) {
      const idx = cursor;
      cursor = (cursor + 1) % MAX;

      // 球面均匀方向
      const u = rand(-1, 1);
      const th = rand(0, TAU);
      const s = Math.sqrt(1 - u * u);
      const sp = F.speed * rand(0.35, 1.0);

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      vel[idx * 3] = sp * s * Math.cos(th);
      vel[idx * 3 + 1] = sp * u;
      vel[idx * 3 + 2] = sp * s * Math.sin(th);

      // 同一发里带一点色差
      const k = rand(0.75, 1.15);
      colors[idx * 3] = color.r * k;
      colors[idx * 3 + 1] = color.g * k;
      colors[idx * 3 + 2] = color.b * k;

      span[idx] = F.life * rand(0.7, 1.0);
      life[idx] = span[idx];
      sizes[idx] = rand(0.8, 1.6);
      alphas[idx] = 1;
    }
    alive = Math.max(alive, 1);
  }

  return {
    points,
    /** 放一组烟花（在树的上方和两侧随机位置） */
    launch(count = F.bursts) {
      if (cooldown > 0) return false;
      cooldown = F.cooldown;
      const H = CONFIG.tree.height;
      for (let i = 0; i < count; i++) {
        // 第一发固定在树顶附近，其余在两侧散开
        const first = i === 0;
        pending.push({
          t: i * 0.22,
          x: first ? rand(-5, 5) : rand(-24, 24),
          y: first ? H * rand(1.2, 1.4) : H * rand(0.8, 1.45),
          z: first ? rand(-4, 4) : rand(-16, 16),
        });
      }
      return true;
    },
    update(dt) {
      cooldown = Math.max(0, cooldown - dt);
      uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, 2);

      for (let i = pending.length - 1; i >= 0; i--) {
        const p = pending[i];
        p.t -= dt;
        if (p.t <= 0) {
          spawnOne(p.x, p.y, p.z);
          pending.splice(i, 1);
        }
      }

      let any = false;
      const drag = Math.exp(-1.1 * dt);
      for (let i = 0; i < MAX; i++) {
        if (life[i] <= 0) {
          if (alphas[i] !== 0) alphas[i] = 0;
          continue;
        }
        any = true;
        life[i] -= dt;
        const k = Math.max(0, life[i] / span[i]);
        vel[i * 3] *= drag;
        vel[i * 3 + 1] = vel[i * 3 + 1] * drag - F.gravity * dt;
        vel[i * 3 + 2] *= drag;
        positions[i * 3] += vel[i * 3] * dt;
        positions[i * 3 + 1] += vel[i * 3 + 1] * dt;
        positions[i * 3 + 2] += vel[i * 3 + 2] * dt;
        alphas[i] = Math.pow(k, 1.4);
      }

      if (any || alive) {
        geo.attributes.position.needsUpdate = true;
        geo.attributes.aColor.needsUpdate = true;
        geo.attributes.aAlpha.needsUpdate = true;
        geo.attributes.aSize.needsUpdate = true;
        alive = any ? 1 : 0;
      }
    },
    get busy() {
      return pending.length > 0 || alive > 0;
    },
  };
}
