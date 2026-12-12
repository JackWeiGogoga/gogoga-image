/**
 * 保存图片时的转换规则（纯逻辑，单测覆盖）：转什么格式、缩小到多大。
 * 粘贴、拖入、批量处理、右键改尺寸共用。
 */

/** 转成什么格式；off = 不转（HEIC、TIFF 这种 Obsidian 显示不了的照样要转） */
export type Target = "off" | "jpeg" | "webp" | "png";

/** 像素尺寸上限：按长边 / 宽 / 高；off 不限 */
export type LimitMode = "off" | "long" | "width" | "height";

export interface Limit {
  mode: LimitMode;
  px: number;
}

/**
 * 改颜色（只有批量处理用）：gray 转灰度、invert 反色（黑底变白底）；透明度不动。
 * B 站 鸢鸢本本 2026-12-12：调亮度、对比度这些是修图软件的事，只做这两个一步就完成的
 */
export type Recolor = "off" | "gray" | "invert";

/** 按 RGBA 逐像素改颜色。灰度按 Rec.601 亮度（0.299 R + 0.587 G + 0.114 B） */
export function recolorPixels(px: Uint8ClampedArray | Uint8Array, kind: Recolor): void {
  if (kind === "off") return;
  for (let i = 0; i < px.length; i += 4) {
    if (kind === "invert") {
      px[i] = 255 - px[i];
      px[i + 1] = 255 - px[i + 1];
      px[i + 2] = 255 - px[i + 2];
    } else {
      const y = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
      px[i] = px[i + 1] = px[i + 2] = y;
    }
  }
}

export interface ConvertOpts {
  /** 改颜色（批量处理里选的，不存进设置）；不给 = 不改 */
  recolor?: Recolor;
  target: Target;
  /** 1～100（PNG 不用） */
  quality: number;
  /** JPG、WebP 也转（有损格式再压一遍会掉画质，默认不转） */
  lossy: boolean;
  limit: Limit;
}

/** Obsidian 能直接显示、但会按设置转换的格式 */
const CONVERTIBLE = new Set(["png", "bmp"]);
/** Obsidian 显示不了，存之前一定要转 */
const UNDISPLAYABLE = new Set(["heic", "heif", "tif", "tiff"]);
/** 动图、矢量图：转了就丢动画、变位图，不碰 */
const NEVER = new Set(["gif", "svg", "avif"]);

export function normExt(ext: string): string {
  const e = ext.toLowerCase().replace(/^\./, "");
  return e === "jpeg" ? "jpg" : e === "tiff" ? "tif" : e === "heif" ? "heic" : e;
}

export function extOfTarget(t: Exclude<Target, "off">): string {
  return t === "jpeg" ? "jpg" : t;
}

export function mimeOfTarget(t: Exclude<Target, "off">): string {
  return t === "jpeg" ? "image/jpeg" : t === "webp" ? "image/webp" : "image/png";
}

export function isUndisplayable(ext: string): boolean {
  return UNDISPLAYABLE.has(normExt(ext));
}

/** 能读进来处理的格式（转格式、缩小） */
export function canProcess(ext: string): boolean {
  const e = normExt(ext);
  return !NEVER.has(e) && (CONVERTIBLE.has(e) || UNDISPLAYABLE.has(e) || e === "jpg" || e === "webp");
}

/** 不放大：按上限算新尺寸（四舍五入，至少 1） */
export function fitLimit(w: number, h: number, limit: Limit): { w: number; h: number } {
  const px = Math.floor(limit.px);
  if (limit.mode === "off" || !(px > 0) || w <= 0 || h <= 0) return { w, h };
  const side = limit.mode === "width" ? w : limit.mode === "height" ? h : Math.max(w, h);
  if (side <= px) return { w, h };
  const k = px / side;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/**
 * 这张图要怎么处理：to = 转成的扩展名（null 不转格式）；resize = 要不要缩小。
 * 都不用就原样存。HEIC、TIFF 不转的话 Obsidian 显示不了：没选目标格式时照片转 JPEG、TIFF 转 PNG
 */
export function plan(ext: string, w: number, h: number, o: ConvertOpts): { to: string | null; size: { w: number; h: number } | null } {
  const e = normExt(ext);
  if (!canProcess(e)) return { to: null, size: null };
  const size = fitLimit(w, h, o.limit);
  const resize = size.w !== w || size.h !== h ? size : null;
  let to: string | null = null;
  if (UNDISPLAYABLE.has(e)) to = o.target === "off" ? (e === "heic" ? "jpg" : "png") : extOfTarget(o.target);
  else if (o.target !== "off" && (CONVERTIBLE.has(e) || ((e === "jpg" || e === "webp") && o.lossy))) {
    const want = extOfTarget(o.target);
    to = want === e ? null : want;
  }
  return { to, size: resize };
}

/** 旧设置的三档质量换成数值 */
export function legacyQuality(q: unknown): number {
  if (typeof q === "number" && q >= 1 && q <= 100) return Math.round(q);
  return q === "low" ? 60 : q === "medium" ? 80 : 92;
}

/** 旧设置 compress（off / jpeg / webp）沿用 */
export function legacyTarget(v: unknown): Target {
  return v === "jpeg" || v === "webp" || v === "png" ? v : "off";
}
