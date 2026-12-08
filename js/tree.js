import * as THREE from 'three';
import { CONFIG } from './config.js';
import { rand, randInt, TAU, makeGlowTexture, makeFloorGlowTexture } from './utils.js';

/* ------------------------------------------------------------------
 * 粒子圣诞树
 *  - 树体粒子：螺旋锥面分布，GPU 端在「树形态 ↔ 星云形态」间插值
 *  - 金尘：围绕树身的悬浮尘
 *  - 灯珠：沿锥面螺旋线的一串亮灯
 *  - 雪花：独立下落
 * ------------------------------------------------------------------ */

const PARTICLE_VERT = /* glsl */ `
  attribute vec3 aScatter;
  attribute vec3 aColor;
  attribute float aSeed;
  attribute float aSize;

  uniform float uMorph;     // 0 = 树, 1 = 星云
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uScale;

  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec3 p = mix(position, aScatter, uMorph);

    // 呼吸感：越散开抖动越大
    float br = sin(uTime * 1.1 + aSeed * 6.2831) * 0.16 * (1.0 - uMorph * 0.45);
    p += normalize(vec3(p.x, p.y * 0.25 + 0.001, p.z)) * br;

    // 星云态的缓慢漂移
    p += vec3(
      sin(uTime * 0.31 + aSeed * 6.2831),
      cos(uTime * 0.24 + aSeed * 4.1),
      sin(uTime * 0.21 + aSeed * 3.3)
    ) * uMorph * 1.35;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // 散开时粒子收缩成细尘，避免变成一堆大圆片
    gl_PointSize = aSize * uScale * uPixelRatio * (260.0 / max(0.001, -mv.z))
                 * mix(1.0, 0.52, uMorph);

    vColor = aColor;
    vTwinkle = 0.55 + 0.45 * sin(uTime * 2.1 + aSeed * 12.0);
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vTwinkle;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    // 高斯式柔和衰减：避免小点被 Bloom 放大成方块
    float a = exp(-4.2 * d * d);
    float core = exp(-26.0 * d * d);
    vec3 col = vColor * (0.40 + 0.60 * vTwinkle) + vec3(core) * 0.28;
    gl_FragColor = vec4(col, a);
  }
`;

/** 生成一棵「粒子树 + 星云」双形态的粒子系统 */
function buildParticleField(count, opts) {
  const {
    colorFn,
    sizeFn,
    scatterFn,
    treeFn,
    scale = 1,
    blending = THREE.AdditiveBlending,
  } = opts;

  const positions = new Float32Array(count * 3);
  const scatters = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);

  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const t = treeFn(i, count);
    const s = scatterFn(i, count);
    positions[i * 3] = t.x;
    positions[i * 3 + 1] = t.y;
    positions[i * 3 + 2] = t.z;
    scatters[i * 3] = s.x;
    scatters[i * 3 + 1] = s.y;
    scatters[i * 3 + 2] = s.z;

    colorFn(c, i, count);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;

    seeds[i] = Math.random();
    sizes[i] = sizeFn(i, count);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aScatter', new THREE.BufferAttribute(scatters, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const uniforms = {
    uMorph: { value: 0 },
    uTime: { value: 0 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    uScale: { value: scale },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    transparent: true,
    depthWrite: false,
    blending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, uniforms };
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function createTree(scene) {
  const group = new THREE.Group();
  scene.add(group);
  const C = CONFIG.tree;
  const P = CONFIG.palette;

  /* ---------- 树体粒子 ---------- */
  const bodyColors = [
    new THREE.Color(P.deepGreen),
    new THREE.Color(P.gold),
    new THREE.Color(P.champagne),
    new THREE.Color(P.red),
    new THREE.Color(0xa8791f),
  ];
  const bodyWeights = [0.4, 0.28, 0.08, 0.1, 0.14];

  const body = buildParticleField(C.ornamentCount, {
    scale: 1,
    colorFn: (c, i) => {
      let r = Math.random();
      let acc = 0;
      for (let k = 0; k < bodyWeights.length; k++) {
        acc += bodyWeights[k];
        if (r <= acc) {
          c.copy(bodyColors[k]);
          return;
        }
      }
      c.copy(bodyColors[0]);
    },
    sizeFn: () => rand(0.9, 2.1),
    treeFn: () => {
      // 锥面分布：底部宽顶部窄，加一点随机厚度
      const t = Math.pow(Math.random(), 0.78); // 偏向底部
      const y = t * C.height;
      const rMax = C.baseRadius * Math.pow(1 - t, 0.85);
      const r = rMax * rand(0.25, 1.0);
      const a = Math.random() * TAU + t * 6.0;
      return V(Math.cos(a) * r, y, Math.sin(a) * r);
    },
    scatterFn: () => {
      const r = rand(17, 33);
      const u = rand(-1, 1);
      const th = Math.random() * TAU;
      const s = Math.sqrt(1 - u * u);
      return V(
        r * s * Math.cos(th),
        CONFIG.tree.height * 0.5 + u * r * 0.62,
        r * s * Math.sin(th)
      );
    },
  });
  group.add(body.points);

  /* ---------- 螺旋灯珠 ---------- */
  const lights = buildParticleField(C.spiralCount, {
    scale: 1.55,
    colorFn: (c, i, n) => {
      // 越靠顶端越暗，避免锥尖聚成一团爆光
      const f = 1 - Math.pow(i / n, 2.2) * 0.75;
      c.set(P.champagne).multiplyScalar(f);
    },
    sizeFn: (i, n) => rand(0.9, 1.6) * (1 - (i / n) * 0.35),
    treeFn: (i, n) => {
      const t = 0.02 + (i / n) * 0.9;
      const y = t * C.height;
      const r = C.baseRadius * Math.pow(1 - t, 0.85) * 1.04;
      const a = t * TAU * 8.5;
      return V(Math.cos(a) * r, y, Math.sin(a) * r);
    },
    scatterFn: () => {
      const r = rand(14, 28);
      const u = rand(-1, 1);
      const th = Math.random() * TAU;
      const s = Math.sqrt(1 - u * u);
      return V(
        r * s * Math.cos(th),
        CONFIG.tree.height * 0.5 + u * r * 0.55,
        r * s * Math.sin(th)
      );
    },
  });
  group.add(lights.points);

  /* ---------- 金尘 ---------- */
  const dust = buildParticleField(C.dustCount, {
    scale: 0.55,
    colorFn: (c) => c.set(0x8a6a1e),
    sizeFn: () => rand(0.35, 0.95),
    treeFn: () => {
      const t = Math.random();
      const y = rand(0, C.height * 1.15);
      const r = C.baseRadius * rand(0.6, 2.5) * (1 - t * 0.25);
      const a = Math.random() * TAU;
      return V(Math.cos(a) * r, y, Math.sin(a) * r);
    },
    scatterFn: () => {
      const r = rand(20, 38);
      const u = rand(-1, 1);
      const th = Math.random() * TAU;
      const s = Math.sqrt(1 - u * u);
      return V(
        r * s * Math.cos(th),
        CONFIG.tree.height * 0.5 + u * r * 0.7,
        r * s * Math.sin(th)
      );
    },
  });
  group.add(dust.points);

  /* ---------- 实体内衬（让树有体积感） ---------- */
  const liner = new THREE.Group();
  const linerMat = new THREE.MeshStandardMaterial({
    color: P.deepGreen,
    roughness: 0.95,
    metalness: 0.05,
    envMapIntensity: 0.22,
    transparent: true,
    opacity: 0.92,
  });
  const step = (C.height * 0.72) / C.coneLayers;
  for (let i = 0; i < C.coneLayers; i++) {
    const r = C.baseRadius * (1 - i * 0.135);
    const h = C.height * 0.3;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 48, 1, true), linerMat);
    cone.position.y = i * step + h / 2;
    liner.add(cone);
  }
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(C.baseRadius * 0.09, C.baseRadius * 0.13, C.height * 0.1, 16),
    new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.95 })
  );
  trunk.position.y = C.height * 0.04;
  liner.add(trunk);
  group.add(liner);

  /* ---------- 树顶星 ---------- */
  const starShape = new THREE.Shape();
  const outer = 1.5;
  const inner = 0.62;
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / 10) * TAU - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) starShape.moveTo(x, y);
    else starShape.lineTo(x, y);
  }
  starShape.closePath();
  const starGeo = new THREE.ExtrudeGeometry(starShape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelSize: 0.12,
    bevelThickness: 0.1,
    bevelSegments: 3,
  });
  starGeo.center();
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffd98a,
    emissive: 0xffb545,
    emissiveIntensity: 1.25,
    metalness: 0.9,
    roughness: 0.22,
  });
  const star = new THREE.Mesh(starGeo, starMat);
  star.position.y = C.height + 1.5;
  group.add(star);

  const starGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeGlowTexture(256, 'rgba(255,224,160,1)'),
      color: 0xffc98a,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  starGlow.scale.set(4.6, 4.6, 1);
  starGlow.position.copy(star.position);
  group.add(starGlow);

  /* ---------- 地面光晕 ---------- */
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(C.baseRadius * 2.6, 64),
    new THREE.MeshBasicMaterial({
      map: makeFloorGlowTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.75,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.02;
  group.add(floor);

  /* ---------- 雪花 ---------- */
  const snowCount = C.snowCount;
  const snowPos = new Float32Array(snowCount * 3);
  const snowSpeed = new Float32Array(snowCount);
  const snowSize = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = rand(-45, 45);
    snowPos[i * 3 + 1] = rand(0, 52);
    snowPos[i * 3 + 2] = rand(-45, 45);
    snowSpeed[i] = rand(1.4, 4.2);
    snowSize[i] = rand(0.55, 1.5);
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  snowGeo.setAttribute('aSpeed', new THREE.BufferAttribute(snowSpeed, 1));
  snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSize, 1));

  const snowUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
  };
  const snowMat = new THREE.ShaderMaterial({
    uniforms: snowUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSpeed;
      attribute float aSize;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(p.y - uTime * aSpeed, 52.0);
        p.x += sin(uTime * 0.4 + position.z) * 1.6;
        p.z += cos(uTime * 0.33 + position.x) * 1.2;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uPixelRatio * (170.0 / max(0.001, -mv.z));
        vA = clamp(1.0 - p.y / 58.0, 0.15, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float a = exp(-5.0 * d * d);
        gl_FragColor = vec4(vec3(0.88, 0.93, 1.0), a * vA * 0.7);
      }
    `,
  });
  const snow = new THREE.Points(snowGeo, snowMat);
  snow.frustumCulled = false;
  scene.add(snow);

  const allUniforms = [body.uniforms, lights.uniforms, dust.uniforms];
  let morph = 0;

  return {
    group,
    star,
    setMorph(v) {
      morph = v;
      for (const u of allUniforms) u.uMorph.value = v;
      linerMat.opacity = 0.92 * (1 - v * 0.97);
      trunk.material.opacity = 1 - v * 0.97;
      trunk.material.transparent = true;
      star.visible = v < 0.75;
      starGlow.visible = v < 0.75;
      floor.material.opacity = 0.75 * (1 - v * 0.8);
    },
    update(dt, time) {
      for (const u of allUniforms) {
        u.uTime.value = time;
        u.uPixelRatio.value = Math.min(window.devicePixelRatio, 2);
      }
      snowUniforms.uTime.value = time;
      star.rotation.y += dt * 0.5;
      starGlow.material.rotation -= dt * 0.08;
      const s = 1 + Math.sin(time * 1.6) * 0.05;
      starGlow.scale.set(4.6 * s, 4.6 * s, 1);
    },
    get morph() {
      return morph;
    },
  };
}
