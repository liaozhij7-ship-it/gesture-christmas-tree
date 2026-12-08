/**
 * 手势判定核心（纯函数，无 DOM 依赖，可单独做单元测试）
 *
 * 关键点（都是实测踩过的坑）：
 *  1) 正对镜头握拳时手指是沿 z 轴蜷的，二维关节角接近 180°，
 *     所以必须把 z 纳入距离计算，用三维夹角判定。
 *  2) 握拳时拇指与食指天然靠得很近，会被误判成捏合。
 *     捏合额外要求「食指伸出到掌外」（指尖离腕比掌指关节更远），
 *     而不是要求食指笔直——真捏合时食指本身是弯的。
 *  3) 张手的判据用「拇指尖到小指尖」跨距，
 *     而不是相邻指尖间距（后者在真人手上比例很小，永远达不到阈值）。
 *  4) 单手比心 = 拇指尖与食指尖相触 + 食指没有伸到掌外 + 其余三指收起。
 *     和捏合的区别是「食指不外伸」；和握拳的区别是「拇指尖贴着食指尖，
 *     而不是搭在中指/食指侧面」，所以额外要求拇指尖离中指尖明显更远。
 */

export const TIPS = [8, 12, 16, 20];
export const PIPS = [6, 10, 14, 18];
export const MCPS = [5, 9, 13, 17];

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** 某根手指是否伸直（PIP 关节三维夹角 + 指尖离腕距离双重判定） */
export function fingerExtended(pts, i, scale, fistRatio) {
  const a = pts[MCPS[i]];
  const b = pts[PIPS[i]];
  const c = pts[TIPS[i]];
  const v1 = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  const v2 = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z };
  const n1 = Math.hypot(v1.x, v1.y, v1.z);
  const n2 = Math.hypot(v2.x, v2.y, v2.z);
  if (n1 < 1e-6 || n2 < 1e-6) return false;
  let cos = (v1.x * v2.x + v1.y * v2.y + v1.z * v2.z) / (n1 * n2);
  cos = Math.max(-1, Math.min(1, cos));
  const angle = (Math.acos(cos) * 180) / Math.PI;

  const tipFar = dist(c, pts[0]) / scale > fistRatio * 0.92;
  return angle > 128 && tipFar;
}

/**
 * @param {Array<{x,y,z}>} pts 21 个关键点，已换算到统一尺度
 * @param {{pinchRatio,fistRatio,openSpread}} opts 阈值
 * @returns {{name:string, extended:number, pinchDist:number, span:number, scale:number}}
 */
export function classifyPose(pts, opts) {
  const { pinchRatio, fistRatio, openSpread, heartRatio = 0.3 } = opts;
  const wrist = pts[0];
  const scale = dist(wrist, pts[9]) || 1;

  let extended = 0;
  for (let i = 0; i < 4; i++) {
    if (fingerExtended(pts, i, scale, fistRatio)) extended++;
  }

  // 捏合：拇指尖与食指尖靠近
  const pinchDist = dist(pts[4], pts[8]) / scale;
  // 食指出掌判定：指尖比掌指关节离腕更远（握拳时指尖会缩回掌内）
  const indexOut = dist(pts[8], wrist) > dist(pts[5], wrist) * 1.15;
  const isPinch = pinchDist < pinchRatio && indexOut;

  // 单手比心：拇指尖贴食指尖、食指不外伸、其余三指收起，
  // 且拇指尖离中指尖明显更远（握拳时拇指常搭在中指上）
  const thumbToMiddle = dist(pts[4], pts[12]) / scale;
  const isHeart =
    pinchDist < heartRatio &&
    !indexOut &&
    extended === 0 &&
    thumbToMiddle > pinchDist * 1.6;

  // 张手：四指伸展 + 拇指到小指跨距足够大
  const span = dist(pts[4], pts[20]) / scale;
  const isOpen =
    extended >= 4 && span > openSpread && pinchDist > pinchRatio * 1.35;

  // 握拳：几乎没有手指伸展、不是捏合/比心，且食指尖已缩回掌内
  // （只判 extended<=1 会把「放松半握」误当成握拳，导致误触发收树）
  const isFist = extended <= 1 && !isPinch && !isHeart && !indexOut;

  let name = 'none';
  if (isPinch) name = 'pinch';
  else if (isHeart) name = 'heart';
  else if (isFist) name = 'fist';
  else if (isOpen) name = 'open';

  return { name, extended, pinchDist, span, scale, indexOut, thumbToMiddle };
}
