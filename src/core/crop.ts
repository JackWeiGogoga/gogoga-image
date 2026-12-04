/**
 * 裁剪框的几何：坐标都是「转过、翻过之后的图」上的像素。
 * 旋转、翻转时框跟着图一起变，不重置；锁比例时拖角按比例、拖边另一边跟着变。
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Xform {
  /** 顺时针转了几个 90° */
  rot: 0 | 1 | 2 | 3;
  flipH: boolean;
  flipV: boolean;
}

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const MIN_CROP = 8;

/** 转过之后图的宽高 */
export function turnedSize(w: number, h: number, rot: number): { w: number; h: number } {
  return rot % 2 ? { w: h, h: w } : { w, h };
}

/** 顺时针转 90°（W、H 是转之前的宽高） */
export function rotateRectCW(r: Rect, _W: number, H: number): Rect {
  return { x: H - (r.y + r.h), y: r.x, w: r.h, h: r.w };
}

export function rotateRectCCW(r: Rect, W: number, _H: number): Rect {
  return { x: r.y, y: W - (r.x + r.w), w: r.h, h: r.w };
}

export function flipRectH(r: Rect, W: number): Rect {
  return { ...r, x: W - (r.x + r.w) };
}

export function flipRectV(r: Rect, H: number): Rect {
  return { ...r, y: H - (r.y + r.h) };
}

/** 比例 ratio（宽/高）下尽量大、居中的框 */
export function fitRatio(W: number, H: number, ratio: number): Rect {
  let w = W;
  let h = w / ratio;
  if (h > H) {
    h = H;
    w = h * ratio;
  }
  return round({ x: (W - w) / 2, y: (H - h) / 2, w, h });
}

export function round(r: Rect): Rect {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  return { x, y, w: Math.round(r.x + r.w) - x, h: Math.round(r.y + r.h) - y };
}

/** 整框挪动，不出图 */
export function moveRect(r: Rect, dx: number, dy: number, W: number, H: number): Rect {
  return { ...r, x: clamp(r.x + dx, 0, W - r.w), y: clamp(r.y + dy, 0, H - r.h) };
}

/** 拖某个手柄 dx、dy；ratio 不为空时锁比例 */
export function resizeRect(r: Rect, hd: Handle, dx: number, dy: number, W: number, H: number, ratio: number | null): Rect {
  let x0 = r.x;
  let y0 = r.y;
  let x1 = r.x + r.w;
  let y1 = r.y + r.h;
  if (hd.includes("w")) x0 = clamp(x0 + dx, 0, x1 - MIN_CROP);
  if (hd.includes("e")) x1 = clamp(x1 + dx, x0 + MIN_CROP, W);
  if (hd.includes("n")) y0 = clamp(y0 + dy, 0, y1 - MIN_CROP);
  if (hd.includes("s")) y1 = clamp(y1 + dy, y0 + MIN_CROP, H);
  if (!ratio) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  // 锁比例：角按变化大的那一边算另一边；边的话另一方向以中心为轴
  let w = x1 - x0;
  let h = y1 - y0;
  const corner = hd.length === 2;
  if (corner) {
    if (Math.abs(dx) * r.h >= Math.abs(dy) * r.w) h = w / ratio;
    else w = h * ratio;
  } else if (hd === "e" || hd === "w") h = w / ratio;
  else w = h * ratio;
  // 不能超出图：按可用空间收
  const ax = hd.includes("w") ? r.x + r.w : hd.includes("e") ? r.x : r.x + r.w / 2;
  const ay = hd.includes("n") ? r.y + r.h : hd.includes("s") ? r.y : r.y + r.h / 2;
  const maxW = hd.includes("w") ? ax : hd.includes("e") ? W - ax : 2 * Math.min(ax, W - ax);
  const maxH = hd.includes("n") ? ay : hd.includes("s") ? H - ay : 2 * Math.min(ay, H - ay);
  const k = Math.min(1, maxW / w, maxH / h);
  w = Math.max(MIN_CROP, w * k);
  h = Math.max(MIN_CROP, h * k);
  const x = hd.includes("w") ? ax - w : hd.includes("e") ? ax : ax - w / 2;
  const y = hd.includes("n") ? ay - h : hd.includes("s") ? ay : ay - h / 2;
  return { x, y, w, h };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
