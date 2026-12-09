import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CONFIG } from './config.js';

/** 渲染器 / 场景 / 相机 / 泛光后期 —— 全套初始化 */
export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true, // 供「保存图片」使用
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(CONFIG.palette.bg);
  scene.fog = new THREE.FogExp2(CONFIG.palette.bg, 0.0065);

  const camera = new THREE.PerspectiveCamera(
    CONFIG.camera.fov,
    window.innerWidth / window.innerHeight,
    0.1,
    400
  );

  // 环境光照（金属质感反射来源）
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  // 灯光（冷调：主光偏霜白，轮廓光冰蓝，树心一点冷白辉光）
  scene.add(new THREE.AmbientLight(0x5a739c, 0.34));
  const key = new THREE.DirectionalLight(0xdcecff, 1.0);
  key.position.set(14, 22, 16);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x7fb4ff, 0.75);
  rim.position.set(-18, 12, -14);
  scene.add(rim);
  const warm = new THREE.PointLight(0xa8d4ff, 30, 55, 2);
  warm.position.set(0, CONFIG.tree.height * 0.5, 0);
  scene.add(warm);

  // 后期处理：Bloom 是这套画面的灵魂
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    CONFIG.bloom.strength,
    CONFIG.bloom.radius,
    CONFIG.bloom.threshold
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloom.setSize(w, h);
  }
  window.addEventListener('resize', resize);

  return { renderer, scene, camera, composer, bloom, resize };
}

/** 轨道相机：鼠标/手势共同驱动 */
export class OrbitRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.target = new THREE.Vector3(0, CONFIG.tree.height * 0.38, 0);

    this.az = CONFIG.camera.azimuth;      // 鼠标方位角
    this.pol = CONFIG.camera.polar;        // 鼠标俯仰角
    this.rad = CONFIG.camera.radius;       // 鼠标距离
    this.handAz = 0;                       // 手势叠加偏移
    this.handPol = 0;

    this._drag = false;
    this._px = 0;
    this._py = 0;

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this._drag = true;
      this._px = e.clientX;
      this._py = e.clientY;
      dom.setPointerCapture?.(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this._drag) return;
      this.az -= (e.clientX - this._px) * 0.0055;
      this.pol = THREE.MathUtils.clamp(
        this.pol - (e.clientY - this._py) * 0.004,
        CONFIG.camera.minPolar,
        CONFIG.camera.maxPolar
      );
      this._px = e.clientX;
      this._py = e.clientY;
    });
    const stop = (e) => {
      this._drag = false;
      dom.releasePointerCapture?.(e.pointerId);
    };
    dom.addEventListener('pointerup', stop);
    dom.addEventListener('pointercancel', stop);
    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.rad = THREE.MathUtils.clamp(
          this.rad + e.deltaY * 0.03,
          CONFIG.camera.minRadius,
          CONFIG.camera.maxRadius
        );
      },
      { passive: false }
    );
  }

  /** 手势位置映射成视角偏移（-1..1） */
  setHand(nx, ny) {
    const g = CONFIG.gestures.handGain;
    this.handAz = -nx * g;
    this.handPol = -ny * g * 0.55;
  }

  update(dt) {
    const az = this.az + this.handAz;
    const pol = THREE.MathUtils.clamp(
      this.pol + this.handPol,
      CONFIG.camera.minPolar,
      CONFIG.camera.maxPolar
    );
    const r = this.rad;
    this.camera.position.set(
      this.target.x + r * Math.sin(pol) * Math.sin(az),
      this.target.y + r * Math.cos(pol),
      this.target.z + r * Math.sin(pol) * Math.cos(az)
    );
    this.camera.lookAt(this.target);
  }
}
