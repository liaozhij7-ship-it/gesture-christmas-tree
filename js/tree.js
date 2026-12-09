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
  uniform float uChase;     // 1 = 沿螺旋线跑马的闪烁（灯串用）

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
    // 随机闪烁 vs 沿螺旋跑马：后者让灯串有"电流流过"的节奏感
    float random = 0.55 + 0.45 * sin(uTime * 2.1 + aSeed * 12.0);
    float chase = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 2.6 - aSeed * 34.0), 3.0);
    vTwinkle = mix(random, chase, uChase);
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
    seedFn = () => Math.random(),
    chase = 0,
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

    seeds[i] = seedFn(i, count);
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
    uChase: { value: chase },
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

/** 十字星芒贴图：中心小光核 + 四向细长光芒 */
function makeFlareTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const h = size / 2;

  const core = ctx.createRadialGradient(h, h, 0, h, h, h * 0.32);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.35, 'rgba(255,255,255,.35)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // 四向光芒：横向一条、纵向一条，中间亮两端淡
  const drawStreak = (horizontal) => {
    const g = horizontal
      ? ctx.createLinearGradient(0, h, size, h)
      : ctx.createLinearGradient(h, 0, h, size);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,.95)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    const thick = Math.max(2, size * 0.012);
    if (horizontal) ctx.fillRect(0, h - thick / 2, size, thick);
    else ctx.fillRect(h - thick / 2, 0, thick, size);
  };
  drawStreak(true);
  drawStreak(false);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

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
    new THREE.Color(P.evergreen),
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
    // 粗细层次：绝大多数是细尘，少数是较大的亮点（幂分布），画面才有呼吸和主次
    sizeFn: () => 0.55 + Math.pow(Math.random(), 3.2) * 1.9,
    treeFn: () => {
      // 锥面分布：底部宽顶部窄。绝大多数粒子贴住锥面，轮廓才锐利；
      // 只留少量（12%）填充内部，避免树身变成一团均匀的雾
      const t = Math.pow(Math.random(), 0.78); // 偏向底部
      const y = t * C.height;
      const rMax = C.baseRadius * Math.pow(1 - t, 0.85);
      const r = rMax * (Math.random() < 0.88 ? rand(0.9, 1.02) : rand(0.25, 0.9));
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
    chase: 1,                                  // 沿螺旋线跑马闪烁
    seedFn: (i, n) => i / n,                   // 种子按顺序排，跑马才有方向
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
    colorFn: (c) => c.set(0x5f86b8),
    sizeFn: () => rand(0.35, 0.95),
    treeFn: () => {
      const t = Math.random();
      const y = rand(0, C.height * 1.15);
      // 全部落在树身之外：尘在树里会糊掉轮廓，只留树外一圈氛围
      const r = C.baseRadius * rand(1.25, 2.6) * (1 - t * 0.25);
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

  /* ---------- 实心树身：多层枝层 + 不透光内核 ---------- */
  const liner = new THREE.Group();
  // 枝层材质：顶点色做明暗（枝梢亮、靠近树干暗），整体不透光
  const linerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.04,
    envMapIntensity: 0.3,
    transparent: true,
    opacity: 1,
    side: THREE.DoubleSide,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: P.deepGreen,
    roughness: 0.95,
    metalness: 0.02,
    envMapIntensity: 0.15,
    transparent: true,
    opacity: 1,
  });
  const tipColor = new THREE.Color(P.evergreen).lerp(new THREE.Color(P.champagne), 0.12).multiplyScalar(0.8);
  const innerColor = new THREE.Color(P.deepGreen).multiplyScalar(0.55);

  /** 一层枝叶：锥形裙摆，裙边按角度起伏成枝梢，并向下垂 */
  const makeTier = (radius, height, teeth, phase) => {
    const geo = new THREE.ConeGeometry(radius, height, Math.max(144, teeth * 10), 8, true);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k);
      const y = pos.getY(k);
      const z = pos.getZ(k);
      const v = (height / 2 - y) / height;           // 0 = 锥尖，1 = 裙边
      const a = Math.atan2(z, x);
      const wave = Math.sin(a * teeth + phase);
      const wave2 = Math.sin(a * teeth * 2.3 + phase * 1.7);
      // 越靠裙边起伏越大：形成一根根伸出去的枝梢
      const amp = Math.pow(v, 2.2);
      const scale = 1 + amp * (0.17 * wave + 0.06 * wave2);
      pos.setXYZ(k, x * scale, y - amp * (0.55 + 0.45 * wave) * height * 0.16, z * scale);
      // 明暗：枝梢挂霜偏亮，靠近树干偏暗，再叠一点逐点噪声做针叶感
      c.copy(innerColor).lerp(tipColor, Math.pow(v, 1.6) * (0.62 + 0.38 * (0.5 + 0.5 * wave)));
      c.multiplyScalar(0.9 + Math.random() * 0.2);
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  };

  const tiers = C.coneLayers;
  const step = (C.height * 0.84) / tiers;
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers;                                  // 0 = 最底层
    const r = C.baseRadius * Math.pow(1 - t0, 0.85) * 0.9 + 0.45;
    const h = step * 2.05;                                 // 层与层重叠，看不到缝
    const tier = new THREE.Mesh(makeTier(r, h, 17 + (i % 3) * 3, i * 1.9), linerMat);
    tier.position.y = t0 * C.height * 0.84 + h / 2;
    liner.add(tier);
  }
  // 内核：整棵树那么高的实心锥，彻底挡住后面的星星和粒子
  const core = new THREE.Mesh(
    new THREE.ConeGeometry(C.baseRadius * 0.74, C.height * 0.97, 48, 1, true),
    coreMat
  );
  core.position.y = C.height * 0.485;
  liner.add(core);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(C.baseRadius * 0.09, C.baseRadius * 0.13, C.height * 0.1, 16),
    new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.95 })
  );
  trunk.position.y = C.height * 0.04;
  liner.add(trunk);
  group.add(liner);

  /* ---------- 树顶星（重做：锐利薄星 + 十字星芒，不再糊成一团） ---------- */
  const starShape = new THREE.Shape();
  const outer = 1.55;
  const inner = 0.5;   // 内凹更深，星角更尖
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
    depth: 0.16,
    bevelEnabled: true,
    bevelSize: 0.05,
    bevelThickness: 0.05,
    bevelSegments: 2,
  });
  starGeo.center();
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xf2f8ff,
    emissive: 0x9fd0ff,
    emissiveIntensity: 0.55,   // 压低自发光，避免被 Bloom 糊成圆球
    metalness: 0.95,
    roughness: 0.16,
  });
  const star = new THREE.Mesh(starGeo, starMat);
  star.position.y = C.height + 1.5;
  group.add(star);

  // 十字星芒：细长的四向光芒，比大面积光晕更"贵"
  const starFlare = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeFlareTexture(256),
      color: 0xd8ecff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  starFlare.scale.set(9, 9, 1);
  starFlare.position.copy(star.position);
  group.add(starFlare);

  const starGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeGlowTexture(256, 'rgba(214,236,255,1)'),
      color: 0xa8d4ff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  starGlow.scale.set(4.2, 4.2, 1);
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

  /* ---------- 红丝带：沿锥面螺旋缠绕的一条实体带 ---------- */
  const D = CONFIG.decor;
  const ribbonSeg = 220;
  const rPos = [];
  const rIdx = [];
  for (let i = 0; i <= ribbonSeg; i++) {
    const t = i / ribbonSeg;
    const y = 1.4 + t * (C.height * 0.9);
    const k = (y / C.height);                       // 0 底 → 1 尖
    const radius = C.baseRadius * Math.pow(1 - k, 0.85) * 1.09 + 0.15;
    const a = t * D.ribbonTurns * TAU;
    const w = D.ribbonWidth * (1 - t * 0.62);       // 越往上越窄
    const cx = Math.cos(a) * radius;
    const cz = Math.sin(a) * radius;
    // 带宽方向取"竖直 + 略微外倾"，让带面贴合锥面
    rPos.push(cx, y - w / 2, cz, cx, y + w / 2, cz);
    if (i < ribbonSeg) {
      const b = i * 2;
      rIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
  ribbonGeo.setIndex(rIdx);
  ribbonGeo.computeVertexNormals();
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: P.ribbon,
    roughness: 0.42,
    metalness: 0.25,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 1,
  });
  const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
  group.add(ribbon);

  /* ---------- 树下礼物盒 ---------- */
  const gifts = new THREE.Group();
  const giftColors = P.gifts;
  for (let i = 0; i < D.giftCount; i++) {
    const w = rand(1.7, 2.8);
    const h = rand(1.2, 2.3);
    const d = rand(1.7, 2.8);
    const box = new THREE.Group();

    const bodyMat = new THREE.MeshStandardMaterial({
      color: giftColors[i % giftColors.length],
      roughness: 0.6,
      metalness: 0.1,
      envMapIntensity: 0.45,
    });
    const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bodyMat);
    bodyMesh.position.y = h / 2;
    box.add(bodyMesh);

    // 盒盖：略大一圈
    const lidMat = bodyMat.clone();
    lidMat.color.multiplyScalar(1.12);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(w * 1.06, h * 0.22, d * 1.06), lidMat);
    lid.position.y = h + h * 0.11;
    box.add(lid);

    // 十字丝带
    const bandMat = new THREE.MeshStandardMaterial({
      color: P.giftRibbon,
      roughness: 0.45,
      metalness: 0.2,
      envMapIntensity: 0.5,
    });
    const band1 = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, h * 1.26, d * 0.16), bandMat);
    band1.position.y = h * 0.63;
    box.add(band1);
    const band2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.16, h * 1.26, d * 1.08), bandMat);
    band2.position.y = h * 0.63;
    box.add(band2);

    // 摆在树脚一圈，朝外错开
    const ang = (i / D.giftCount) * TAU + rand(-0.25, 0.25);
    const dist = C.baseRadius * rand(1.02, 1.38);
    box.position.set(Math.cos(ang) * dist, 0, Math.sin(ang) * dist);
    box.rotation.y = rand(0, TAU);
    box.userData.mats = [bodyMat, lidMat, bandMat];
    gifts.add(box);
  }
  group.add(gifts);

  /* ---------- 前景虚化光斑（假景深）：几团离镜头很近的大光晕 ---------- */
  const bokeh = new THREE.Group();
  const bokehTex = makeGlowTexture(128, 'rgba(214,236,255,1)');
  const bokehItems = [];
  for (let i = 0; i < D.bokehCount; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: bokehTex,
        color: Math.random() < 0.25 ? 0xffd0d6 : 0xbfe0ff,
        transparent: true,
        opacity: rand(0.025, 0.06),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
    const s = rand(5, 11);
    sp.scale.set(s, s, 1);
    sp.position.set(rand(-34, 34), rand(2, C.height * 1.3), rand(18, 34));
    sp.userData.phase = rand(0, TAU);
    sp.userData.baseY = sp.position.y;
    bokeh.add(sp);
    bokehItems.push(sp);
  }
  scene.add(bokeh);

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
        // 限制最大粒径：贴脸的雪花会变成一颗大灰球，很抢眼
        gl_PointSize = min(aSize * uPixelRatio * (170.0 / max(0.001, -mv.z)), 9.0 * uPixelRatio);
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
      linerMat.opacity = 1 - v * 0.97;
      coreMat.opacity = 1 - v * 0.97;
      liner.visible = v < 0.98;
      trunk.material.opacity = 1 - v * 0.97;
      trunk.material.transparent = true;
      star.visible = v < 0.75;
      starGlow.visible = v < 0.75;
      starFlare.visible = v < 0.75;
      floor.material.opacity = 0.75 * (1 - v * 0.8);
      // 散开时实体装饰一起淡出（丝带、礼物盒），光斑保持
      ribbonMat.opacity = 1 - v * 0.97;
      ribbonMat.transparent = true;
      gifts.visible = v < 0.85;
      for (const g of gifts.children) {
        for (const m of g.userData.mats) {
          m.transparent = true;
          m.opacity = 1 - v * 0.97;
        }
      }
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
      starGlow.scale.set(4.2 * s, 4.2 * s, 1);
      starFlare.material.rotation += dt * 0.06;
      // 前景光斑缓慢起伏，像镜头前的散景
      for (const sp of bokehItems) {
        sp.position.y = sp.userData.baseY + Math.sin(time * 0.35 + sp.userData.phase) * 1.4;
      }
    },
    get morph() {
      return morph;
    },
  };
}
