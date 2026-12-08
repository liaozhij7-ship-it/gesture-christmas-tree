// 全局可调参数 —— 想改风格/手感，先动这里
export const CONFIG = {
  tree: {
    ornamentCount: 1600,   // 树体粒子数
    dustCount: 1500,       // 金尘粒子数
    snowCount: 700,        // 雪花数
    spiralCount: 300,      // 螺旋灯珠数
    height: 26,            // 树高
    baseRadius: 8.4,       // 底部半径
    coneLayers: 5,         // 内衬实体锥层数
  },
  palette: {
    bg: 0x05070f,
    gold: 0xd4af37,
    champagne: 0xf3e2b8,
    evergreen: 0x1f5c3d,
    deepGreen: 0x0e3a26,
    red: 0xb3202c,
    snow: 0xdfe9ff,
  },
  camera: {
    fov: 45,
    radius: 58,
    azimuth: 0.6,
    polar: 1.24,
    minRadius: 16,
    maxRadius: 100,
    minPolar: 0.28,
    maxPolar: 1.66,
  },
  bloom: { strength: 0.62, radius: 0.42, threshold: 0.28 },
  morph: { speed: 1.7, spin: 0.16 },
  gestures: {
    stableFrames: 4,      // 连续多少帧相同手势才生效（防抖）
    pinchRatio: 0.62,      // 捏合阈值（拇指尖-食指尖 / 手掌尺度）
    fistRatio: 1.05,       // 握拳阈值（指尖-腕 / 手掌尺度）
    openSpread: 1.15,      // 张手判定（拇指尖-小指尖 / 手掌尺度）
    heartRatio: 0.3,       // 比心判定（拇指尖-食指尖 / 手掌尺度，需比捏合更近）
    handGain: 2.6,         // 手移动转视角的灵敏度
    pollInterval: 66,      // 手势识别帧间隔 ms
  },
  fireworks: {
    particles: 110,        // 每发烟花的粒子数
    bursts: 3,             // 每次比心放几发
    speed: 20,             // 粒子初速
    gravity: 6.5,          // 下落加速度
    life: 2.0,             // 粒子寿命（秒）
    cooldown: 1.4,         // 两次烟花之间的最短间隔（秒）
  },
  ui: {
    showCameraPreview: false, // 是否显示右上角摄像头预览小窗（手势识别不受影响）
  },
  photos: {
    maxCount: 60,
    maxEdge: 900,
    frameSize: 2.5,
    helixRadius: 11.2,
    helixTurn: 2.05,
    focusDistance: 10.0,
    focusScale: 2.0,
    holdScale: 1.45,       // 捏住照片时的放大倍数
  },
};
