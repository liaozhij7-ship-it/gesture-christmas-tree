// 全局可调参数 —— 想改风格/手感，先动这里
export const CONFIG = {
  tree: {
    ornamentCount: 1600,   // 树体粒子数
    dustCount: 1500,       // 金尘粒子数
    snowCount: 700,        // 雪花数
    spiralCount: 300,      // 螺旋灯珠数
    height: 26,            // 树高
    baseRadius: 8.4,       // 底部半径
    coneLayers: 7,         // 实心枝层数（越多层次越密）
  },
  palette: {
    // 冰雪蓝配色：主色冰蓝 + 霜白高光，红色只留给丝带和点缀
    bg: 0x040914,
    gold: 0x9fd0ff,          // 主强调色（冰蓝，替代原来的金）
    champagne: 0xeaf4ff,     // 高光 / 灯珠
    evergreen: 0x3d7fc0,     // 树体亮部
    deepGreen: 0x143a63,     // 树体暗部 / 内衬
    red: 0xc22b3a,           // 点缀红
    snow: 0xe6f0ff,
    ribbon: 0xb3202c,        // 丝带红
    gifts: [0xb3202c, 0x1f4f86, 0xa9c0dc, 0x6f9bcc, 0x2b3a5c, 0x9c1f2e],
    giftRibbon: 0xdfe8f5,
    // 相框：银蓝渐变（原来是大金框）
    frameOuter: ['#f6fbff', '#a8c8ee', '#55769e', '#a8c8ee', '#f6fbff'],
    frameMat: '#f7fafd',
    frameStroke: 'rgba(30,50,80,.55)',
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
  bloom: { strength: 0.36, radius: 0.32, threshold: 0.45 },
  morph: { speed: 1.7, spin: 0.16 },
  decor: {
    ribbonTurns: 4.2,        // 红丝带绕树圈数
    ribbonWidth: 1.05,       // 丝带宽度（底部）
    giftCount: 6,            // 树下礼物盒数量
    bokehCount: 12,          // 前景虚化光斑数量
  },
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
