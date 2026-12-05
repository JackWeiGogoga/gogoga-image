/**
 * 透视校正（纯逻辑）：在原图上点出四个角（左上、右上、右下、左下），拉成一个正的矩形。
 * 输出宽 = 上下两边的平均长度，高 = 左右两边的平均长度；逐像素反查原图、双线性插值。
 */

export interface Pt {
  x: number;
  y: number;
}

/** 四个角：左上、右上、右下、左下 */
export type Quad = [Pt, Pt, Pt, Pt];

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** 拉正之后的尺寸 */
export function outputSize(q: Quad): { w: number; h: number } {
  const w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2;
  const h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
}

/**
 * 单应矩阵：把矩形 (0,0)-(w,h) 的四个角映到 q 的四个角（输出像素 → 原图坐标）。
 * 返回 [a,b,c,d,e,f,g,h]：x' = (a x + b y + c) / (g x + h y + 1)，y' = (d x + e y + f) / (g x + h y + 1)
 */
export function homography(w: number, h: number, q: Quad): number[] | null {
  const src: Pt[] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const A: number[][] = [];
  const B: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = q[i];
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
    B.push(u);
    A.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
    B.push(v);
  }
  return solve(A, B);
}

/** 高斯消元（带主元）；奇异返回 null */
function solve(A: number[][], B: number[]): number[] | null {
  const n = B.length;
  const M = A.map((row, i) => [...row, B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      if (k === 0) continue;
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

export function mapPoint(H: number[], x: number, y: number): Pt {
  const z = H[6] * x + H[7] * y + 1;
  return { x: (H[0] * x + H[1] * y + H[2]) / z, y: (H[3] * x + H[4] * y + H[5]) / z };
}

/** 四个点能不能拉：凸四边形、顺时针（左上 → 右上 → 右下 → 左下），面积不太小 */
export function validQuad(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  if (sign < 0) return false;
  const { w, h } = outputSize(q);
  return w >= 8 && h >= 8;
}

/**
 * 拉正：src 是原图 RGBA（sw × sh），输出 w × h 的 RGBA。原图外面的像素透明
 */
export function warp(src: Uint8ClampedArray, sw: number, sh: number, q: Quad, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const H = homography(w, h, q);
  if (!H) return out;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 像素中心
      const p = mapPoint(H, x + 0.5, y + 0.5);
      const fx = p.x - 0.5;
      const fy = p.y - 0.5;
      const o = (y * w + x) * 4;
      if (fx < -0.5 || fy < -0.5 || fx > sw - 0.5 || fy > sh - 0.5) continue;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
      const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
      const x1 = Math.min(sw - 1, x0 + 1);
      const y1 = Math.min(sh - 1, y0 + 1);
      const ax = Math.max(0, Math.min(1, fx - x0));
      const ay = Math.max(0, Math.min(1, fy - y0));
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      for (let k = 0; k < 4; k++) {
        const top = src[i00 + k] * (1 - ax) + src[i10 + k] * ax;
        const bot = src[i01 + k] * (1 - ax) + src[i11 + k] * ax;
        out[o + k] = top * (1 - ay) + bot * ay;
      }
    }
  }
  return out;
}

/** 默认的四个点：往里收一点，好抓 */
export function defaultQuad(w: number, h: number): Quad {
  const ix = w * 0.08;
  const iy = h * 0.08;
  return [
    { x: ix, y: iy },
    { x: w - ix, y: iy },
    { x: w - ix, y: h - iy },
    { x: ix, y: h - iy },
  ];
}
