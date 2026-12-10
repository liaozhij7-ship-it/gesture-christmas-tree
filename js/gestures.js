import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.js';
import { CONFIG } from './config.js';
import { HAND_CONNECTIONS } from './utils.js';
import { classifyPose } from './gesture-logic.js';

/* ------------------------------------------------------------------
 * 手势识别（MediaPipe HandLandmarker，本地 WASM + 本地模型）
 *
 * 手势判定要点（踩过的坑）：
 *  1) 正对镜头握拳时手指是沿 z 轴蜷的，二维关节角接近 180°，
 *     所以必须把 z 纳入距离计算，用三维夹角判定。
 *  2) 握拳时拇指与食指天然靠得很近，会被误判成捏合，
 *     因此捏合额外要求「食指是伸展的」。
 *  3) 张手→握拳的过渡帧会短暂凑出中间形态，
 *     需要连续 N 帧姿态一致 + 冷却时间才真正切换状态。
 * ------------------------------------------------------------------ */

const WRIST = 0;

export class GestureReader {
  constructor(video, overlayCanvas) {
    this.video = video;
    this.overlay = overlayCanvas;
    this.ctx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    this.landmarker = null;
    this.running = false;
    this.lastVideoTime = -1;

    this.gesture = 'none';       // fist | open | pinch | none
    this.raw = 'none';
    this.stable = 'none';
    this._buffer = [];
    this._lastCommit = 0;
    this.palmX = 0.5;
    this.palmY = 0.5;
    this.landmarks = null;
    this.onGesture = null;       // 状态切换回调
    this.onPinchStart = null;
    this.onPinchEnd = null;
    this._pinching = false;
    this.showOverlay = true;      // 关掉后不再画预览（省 CPU），不影响识别
  }

  async init() {
    const fileset = await FilesetResolver.forVisionTasks('./vendor/mediapipe/wasm');
    const opts = {
      baseOptions: {
        modelAssetPath: './vendor/mediapipe/hand_landmarker.task',
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    };
    try {
      this.landmarker = await HandLandmarker.createFromOptions(fileset, opts);
    } catch (e) {
      console.warn('GPU 委托失败，改用 CPU', e);
      opts.baseOptions.delegate = 'CPU';
      this.landmarker = await HandLandmarker.createFromOptions(fileset, opts);
    }
  }

  async startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const err = new Error('mediaDevices unavailable');
      err.name = 'UnsupportedError';
      throw err;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
    } catch (e) {
      // 部分手机不接受 ideal 约束，退回最简请求再试一次
      if (e && (e.name === 'OverconstrainedError' || e.name === 'ConstraintNotSatisfiedError')) {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } else {
        throw e;
      }
    }
    this.video.srcObject = stream;
    await this.video.play();
    this.running = true;
    this._loop();
  }

  stop() {
    this.running = false;
    if (this.video.srcObject) {
      this.video.srcObject.getTracks().forEach((t) => t.stop());
      this.video.srcObject = null;
    }
  }

  _loop() {
    if (!this.running) return;
    const tick = () => {
      if (!this.running) return;
      this._detect();
      setTimeout(tick, CONFIG.gestures.pollInterval);
    };
    tick();
  }

  _detect() {
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || v.videoWidth === 0) return;
    if (v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;

    let res;
    try {
      res = this.landmarker.detectForVideo(v, performance.now());
    } catch (e) {
      console.warn('手势识别异常', e);
      return;
    }

    const lms = res?.landmarks?.[0] || null;
    this.landmarks = lms;

    if (!lms) {
      this._drawOverlay(null);
      this._buffer.length = 0;
      this.raw = 'none';
      this.palmX = 0.5;
      this.palmY = 0.5;
      if (this._pinching) {
        this._pinching = false;
        this.onPinchEnd?.();   // 手离开镜头也算松手
      }
      return;
    }

    this._drawOverlay(lms);

    const g = this._classify(lms);
    this.raw = g.name;
    this.palmX = g.palmX;
    this.palmY = g.palmY;

    // 稳定性：连续 N 帧同姿态才提交
    this._buffer.push(g.name);
    if (this._buffer.length > CONFIG.gestures.stableFrames) this._buffer.shift();
    const first = this._buffer[0];
    const allSame = this._buffer.every((x) => x === first);

    if (allSame && first !== this.stable) {
      const now = performance.now();
      if (now - this._lastCommit > 380) {
        this.stable = first;
        this._lastCommit = now;
        this.onGesture?.(first);
      }
    }
    this.gesture = this.stable;

    // 捏合「起始 / 结束」沿：用于抓放照片
    const pinching = g.name === 'pinch';
    if (pinching && !this._pinching) {
      this._pinching = true;
      this.onPinchStart?.(g);
    } else if (!pinching && this._pinching) {
      this._pinching = false;
      this.onPinchEnd?.(g);
    }
  }

  /** 手势分类 */
  _classify(lm) {
    const W = this.video.videoWidth || 640;
    const H = this.video.videoHeight || 480;
    // 还原成等比的「像素坐标」，让 x/y/z 可直接比较
    const P = lm.map((p) => new Pt(p.x * W, p.y * H, p.z * W));

    const palmX = (P[9].x / W + P[0].x / W) / 2;
    const palmY = (P[9].y / H + P[0].y / H) / 2;

    const g = CONFIG.gestures;
    const r = classifyPose(P, {
      pinchRatio: g.pinchRatio,
      fistRatio: g.fistRatio,
      openSpread: g.openSpread,
      heartRatio: g.heartRatio,
    });

    return {
      name: r.name,
      palmX,
      palmY,
      pinchDist: r.pinchDist,
      extended: r.extended,
    };
  }

  /** 把摄像头画面和手部骨架画到小预览窗 */
  _drawOverlay(lm) {
    const ctx = this.ctx;
    if (!ctx || !this.showOverlay) return;
    const W = this.overlay.width;
    const H = this.overlay.height;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    if (this.video.readyState >= 2) {
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
      ctx.globalAlpha = 0.75;
      ctx.drawImage(this.video, 0, 0, W, H);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 1;
    }
    if (lm) {
      // 镜像后的坐标
      const px = (p) => (1 - p.x) * W;
      const py = (p) => p.y * H;
      ctx.strokeStyle = 'rgba(212,175,55,.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(px(lm[a]), py(lm[a]));
        ctx.lineTo(px(lm[b]), py(lm[b]));
      }
      ctx.stroke();
      ctx.fillStyle = '#f3e2b8';
      for (let i = 0; i < lm.length; i++) {
        ctx.beginPath();
        ctx.arc(px(lm[i]), py(lm[i]), i === 0 ? 3.5 : 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

class Pt {
  constructor(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
}
