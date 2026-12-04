/**
 * 标注：矩形、箭头、画笔、文字、马赛克。坐标、线宽、字号都是原图像素。
 * 存进标注后 PNG 的元数据里（见 png-meta），下次打开接着改。
 */

export type Tool = "select" | "rect" | "arrow" | "pen" | "text" | "mosaic";

export interface Pt {
  x: number;
  y: number;
}

export type Shape =
  | { t: "rect"; x: number; y: number; w: number; h: number; c: string; lw: number }
  | { t: "arrow"; a: Pt; b: Pt; c: string; lw: number }
  | { t: "pen"; pts: Pt[]; c: string; lw: number }
  | { t: "text"; x: number; y: number; s: string; c: string; fs: number }
  | { t: "mosaic"; x: number; y: number; w: number; h: number; cell: number };

export interface AnnotData {
  v: 1;
  /** 原图在库里的路径 */
  src: string;
  w: number;
  h: number;
  shapes: Shape[];
}

export const META_KEY = "gogoga-image";

export function parseAnnot(s: string | null): AnnotData | null {
  if (!s) return null;
  try {
    const d = JSON.parse(s) as AnnotData;
    if (d && d.v === 1 && typeof d.src === "string" && Array.isArray(d.shapes)) return d;
  } catch {
    /* 坏了就当没有 */
  }
  return null;
}

/** 按图的大小定线宽档位：细、中、粗 */
export function lineWidths(W: number, H: number): number[] {
  const base = Math.max(2, Math.round(Math.min(W, H) / 300));
  return [base, base * 2, base * 3];
}

export function mosaicCell(W: number, H: number): number {
  return Math.max(6, Math.round(Math.max(W, H) / 80));
}

/** 正规化（拖的方向反过来时宽高是负的） */
export function normRect<T extends { x: number; y: number; w: number; h: number }>(r: T): T {
  return { ...r, x: Math.min(r.x, r.x + r.w), y: Math.min(r.y, r.y + r.h), w: Math.abs(r.w), h: Math.abs(r.h) };
}

/** 外框；文字的宽度要量，由调用方给 measure */
export function bbox(s: Shape, measure?: (s: Extract<Shape, { t: "text" }>) => { w: number; h: number }): { x: number; y: number; w: number; h: number } {
  switch (s.t) {
    case "rect":
    case "mosaic":
      return normRect(s);
    case "arrow":
      return { x: Math.min(s.a.x, s.b.x), y: Math.min(s.a.y, s.b.y), w: Math.abs(s.a.x - s.b.x), h: Math.abs(s.a.y - s.b.y) };
    case "pen": {
      const xs = s.pts.map((p) => p.x);
      const ys = s.pts.map((p) => p.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    case "text": {
      const m = measure ? measure(s) : { w: s.s.length * s.fs * 0.6, h: s.fs * 1.3 * s.s.split("\n").length };
      return { x: s.x, y: s.y, w: m.w, h: m.h };
    }
  }
}

function distSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** 点 p 碰到了哪个标注（从上往下找）；tol 是容差（原图像素） */
export function hitTest(shapes: Shape[], p: Pt, tol: number, measure?: Parameters<typeof bbox>[1]): number {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (s.t === "rect") {
      const r = normRect(s);
      const inX = p.x >= r.x - tol && p.x <= r.x + r.w + tol;
      const inY = p.y >= r.y - tol && p.y <= r.y + r.h + tol;
      const nearEdge = Math.abs(p.x - r.x) <= tol || Math.abs(p.x - r.x - r.w) <= tol || Math.abs(p.y - r.y) <= tol || Math.abs(p.y - r.y - r.h) <= tol;
      if (inX && inY && nearEdge) return i;
    } else if (s.t === "arrow") {
      if (distSeg(p, s.a, s.b) <= tol + s.lw) return i;
    } else if (s.t === "pen") {
      for (let k = 1; k < s.pts.length; k++) if (distSeg(p, s.pts[k - 1], s.pts[k]) <= tol + s.lw) return i;
      if (s.pts.length === 1 && Math.hypot(p.x - s.pts[0].x, p.y - s.pts[0].y) <= tol + s.lw) return i;
    } else {
      const b = bbox(s, measure);
      if (p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol) return i;
    }
  }
  return -1;
}

export function translate(s: Shape, dx: number, dy: number): Shape {
  switch (s.t) {
    case "rect":
    case "mosaic":
    case "text":
      return { ...s, x: s.x + dx, y: s.y + dy };
    case "arrow":
      return { ...s, a: { x: s.a.x + dx, y: s.a.y + dy }, b: { x: s.b.x + dx, y: s.b.y + dy } };
    case "pen":
      return { ...s, pts: s.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  }
}

/** 画笔点太密：和上一个点距离小于 min 的丢掉 */
export function addPoint(pts: Pt[], p: Pt, min: number): Pt[] {
  const last = pts[pts.length - 1];
  if (last && Math.hypot(p.x - last.x, p.y - last.y) < min) return pts;
  return [...pts, p];
}

export const TEXT_FONT = (fs: number): string => `600 ${fs}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif`;

/**
 * 画一个标注。base 是原图（马赛克要从它取像素），ctx 的坐标系就是原图像素。
 */
export function drawShape(ctx: CanvasRenderingContext2D, s: Shape, base: CanvasImageSource, W: number, H: number): void {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (s.t === "rect") {
    const r = normRect(s);
    ctx.strokeStyle = s.c;
    ctx.lineWidth = s.lw;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
  } else if (s.t === "arrow") {
    ctx.strokeStyle = s.c;
    ctx.fillStyle = s.c;
    ctx.lineWidth = s.lw;
    const ang = Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x);
    const head = Math.max(10, s.lw * 4.5);
    const len = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    const back = Math.min(head * 0.8, len);
    ctx.beginPath();
    ctx.moveTo(s.a.x, s.a.y);
    ctx.lineTo(s.b.x - Math.cos(ang) * back, s.b.y - Math.sin(ang) * back);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s.b.x, s.b.y);
    ctx.lineTo(s.b.x - head * Math.cos(ang - 0.45), s.b.y - head * Math.sin(ang - 0.45));
    ctx.lineTo(s.b.x - head * Math.cos(ang + 0.45), s.b.y - head * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
  } else if (s.t === "pen") {
    ctx.strokeStyle = s.c;
    ctx.lineWidth = s.lw;
    ctx.beginPath();
    s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (s.pts.length === 1) ctx.lineTo(s.pts[0].x + 0.01, s.pts[0].y);
    ctx.stroke();
  } else if (s.t === "text") {
    ctx.font = TEXT_FONT(s.fs);
    ctx.textBaseline = "top";
    ctx.fillStyle = s.c;
    // 浅色字加深色描边、深色字加浅色描边，放在什么底上都看得清
    ctx.lineWidth = Math.max(2, s.fs / 8);
    ctx.strokeStyle = isLight(s.c) ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.85)";
    s.s.split("\n").forEach((line, i) => {
      ctx.strokeText(line, s.x, s.y + i * s.fs * 1.3);
      ctx.fillText(line, s.x, s.y + i * s.fs * 1.3);
    });
  } else {
    const r = normRect(s);
    const x = Math.max(0, Math.floor(r.x));
    const y = Math.max(0, Math.floor(r.y));
    const w = Math.min(W - x, Math.ceil(r.w));
    const h = Math.min(H - y, Math.ceil(r.h));
    if (w > 0 && h > 0) {
      const sw = Math.max(1, Math.ceil(w / s.cell));
      const sh = Math.max(1, Math.ceil(h / s.cell));
      const small = ctx.canvas.ownerDocument.createElement("canvas");
      small.width = sw;
      small.height = sh;
      const sc = small.getContext("2d");
      if (sc) {
        sc.imageSmoothingEnabled = true;
        sc.drawImage(base, x, y, w, h, 0, 0, sw, sh);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, 0, 0, sw, sh, x, y, sw * s.cell, sh * s.cell);
      }
    }
  }
  ctx.restore();
}

/** 画全部：先把 ctx 限在原图范围（马赛克的格子会伸出去一点） */
export function drawAll(ctx: CanvasRenderingContext2D, shapes: Shape[], base: CanvasImageSource, W: number, H: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  ctx.drawImage(base, 0, 0, W, H);
  // 马赛克先画（只糊原图），其他标注画在上面
  for (const s of shapes) if (s.t === "mosaic") drawShape(ctx, s, base, W, H);
  for (const s of shapes) if (s.t !== "mosaic") drawShape(ctx, s, base, W, H);
  ctx.restore();
}

export function isLight(c: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

export const COLORS = ["#e5373b", "#f5a524", "#f5d90a", "#2fb45a", "#2f80ed", "#1f1f1f", "#ffffff"];
