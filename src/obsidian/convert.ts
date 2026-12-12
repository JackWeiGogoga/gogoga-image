/**
 * 保存图片时转换：读进来（PNG、JPG、WebP、BMP、HEIC、TIFF）→ 按上限缩小 → 编码成目标格式。
 * 粘贴、拖入、批量处理、右键改尺寸共用。规则在 core/convert（单测覆盖）。
 *
 * HEIC：浏览器自己认得就用（iPhone、iPad）；电脑上用 Electron 的 nativeImage（macOS 系统解码），都不行就报错说明。
 * TIFF：用 UTIF 解码（各平台一样）。
 * JPEG 没有透明：透明的地方垫白底。
 */

import { Platform } from "obsidian";
import UTIF from "utif";
import { canProcess, type ConvertOpts, extOfTarget, isUndisplayable, mimeOfTarget, normExt, plan, recolorPixels, type Target } from "../core/convert";
import { t } from "../i18n";
import { loadBytes } from "./files";

export interface Decoded {
  src: CanvasImageSource;
  w: number;
  h: number;
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", bmp: "image/bmp", gif: "image/gif", heic: "image/heic", tif: "image/tiff" };

function buf(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** 把图片字节读成能画的东西 */
export async function decode(bytes: Uint8Array, ext: string): Promise<Decoded> {
  const e = normExt(ext);
  if (e === "tif") return decodeTiff(bytes);
  if (e === "heic") return decodeHeic(bytes);
  const img = await loadBytes(buf(bytes), MIME[e] ?? "image/png");
  return { src: img, w: img.naturalWidth, h: img.naturalHeight };
}

function decodeTiff(bytes: Uint8Array): Decoded {
  const ifds = UTIF.decode(buf(bytes));
  // 多页 TIFF 取第一页（缩略图页一般更小，挑最大的那张）
  let best: UTIF.IFD | null = null;
  for (const ifd of ifds) {
    UTIF.decodeImage(buf(bytes), ifd);
    if (!best || ifd.width * ifd.height > best.width * best.height) best = ifd;
  }
  if (!best || !best.width || !best.height) throw new Error("tiff decode failed");
  const rgba = UTIF.toRGBA8(best);
  const c = createEl("canvas");
  c.width = best.width;
  c.height = best.height;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, best.width * best.height * 4), best.width, best.height), 0, 0);
  return { src: c, w: c.width, h: c.height };
}

async function decodeHeic(bytes: Uint8Array): Promise<Decoded> {
  // iPhone、iPad 上 WebKit 自己就能读
  try {
    const img = await loadBytes(buf(bytes), "image/heic");
    if (img.naturalWidth) return { src: img, w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    /* 换个办法 */
  }
  // 电脑：交给系统（macOS 认 HEIC）。写个临时文件给 nativeImage 读
  if (Platform.isDesktopApp) {
    try {
      const req = (window as unknown as { require: (m: string) => unknown }).require;
      const { nativeImage } = req("electron") as { nativeImage: { createFromPath(p: string): { isEmpty(): boolean; toPNG(): Uint8Array } } };
      const fs = req("fs") as { writeFileSync(p: string, d: Uint8Array): void; unlinkSync(p: string): void };
      const os = req("os") as { tmpdir(): string };
      const path = req("path") as { join(...p: string[]): string };
      const tmp = path.join(os.tmpdir(), `gogoga-image-${Date.now()}-${Math.random().toString(36).slice(2)}.heic`);
      fs.writeFileSync(tmp, bytes);
      const out = tmp.replace(/\.heic$/, ".png");
      try {
        let png: Uint8Array | null = null;
        const ni = nativeImage.createFromPath(tmp);
        if (!ni.isEmpty()) png = ni.toPNG();
        else if (Platform.isMacOS) {
          // Electron 自己不认 HEIC：交给系统自带的 sips 转成 PNG
          const cp = req("child_process") as { execFile(f: string, a: string[], cb: (err: Error | null) => void): void };
          await new Promise<void>((ok, bad) => cp.execFile("/usr/bin/sips", ["-s", "format", "png", tmp, "--out", out], (err) => (err ? bad(err) : ok())));
          png = (req("fs") as { readFileSync(p: string): Uint8Array }).readFileSync(out);
        }
        if (png) {
          const img = await loadBytes(buf(png), "image/png");
          return { src: img, w: img.naturalWidth, h: img.naturalHeight };
        }
      } finally {
        for (const f of [tmp, out])
          try {
            fs.unlinkSync(f);
          } catch {
            /* 临时文件删不掉就算了 */
          }
      }
    } catch (err) {
      console.warn("[gogoga-image] heic via nativeImage failed", err);
    }
  }
  throw new Error(t.heicUnsupported);
}

/** 画到指定尺寸（缩小用高质量插值；JPEG 垫白底） */
export function draw(d: Decoded, w: number, h: number, whiteBg: boolean): HTMLCanvasElement {
  const c = createEl("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  if (whiteBg) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // 缩得很小时一步到位会糊出锯齿：每次最多缩一半
  let src: CanvasImageSource = d.src;
  let sw = d.w;
  let sh = d.h;
  while (sw / 2 > w && sh / 2 > h) {
    const nw = Math.max(w, Math.round(sw / 2));
    const nh = Math.max(h, Math.round(sh / 2));
    const step = createEl("canvas");
    step.width = nw;
    step.height = nh;
    const sc = step.getContext("2d");
    if (!sc) break;
    sc.imageSmoothingQuality = "high";
    sc.drawImage(src, 0, 0, nw, nh);
    src = step;
    sw = nw;
    sh = nh;
  }
  ctx.drawImage(src, 0, 0, w, h);
  return c;
}

export function encode(c: HTMLCanvasElement, mime: string, quality: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    c.toBlob(
      (b) => {
        if (!b) return reject(new Error("encode failed"));
        void b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject);
      },
      mime,
      mime === "image/png" ? undefined : Math.max(0.01, Math.min(1, quality / 100)),
    );
  });
}

/** 编出来的是不是想要的格式（浏览器不支持时会悄悄给回 PNG） */
function isFormat(b: Uint8Array, ext: string): boolean {
  if (ext === "jpg") return b[0] === 0xff && b[1] === 0xd8;
  if (ext === "webp") return b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  if (ext === "png") return b[0] === 0x89 && b[1] === 0x50;
  return true;
}

export interface Converted {
  bytes: Uint8Array;
  ext: string;
  w?: number;
  h?: number;
  /** 改了没有 */
  changed: boolean;
  /**
   * 设了转格式、却留了原图的原因（粘贴、拖入后提示用户，免得觉得「有时转有时不转」）：
   * lossy = JPG、WebP 默认不重新压缩；bigger = 转完反而更大
   */
  kept?: "lossy" | "bigger";
}

/**
 * 按设置处理一张图。转完反而更大、又没缩小尺寸时用原图（HEIC、TIFF 除外：不转显示不了）
 * keepFormat：只缩尺寸不换格式（右键改尺寸）
 */
export async function convert(bytes: Uint8Array, ext: string, o: ConvertOpts): Promise<Converted> {
  const e = normExt(ext);
  const same: Converted = { bytes, ext, changed: false };
  // 设了转格式、这张是 JPG / WebP、又没开「JPG、WebP 也重新压缩」：只是格式不同的话会照原样存
  const lossyKept = o.target !== "off" && !o.lossy && (e === "jpg" || e === "webp") && extOfTarget(o.target) !== e;
  const kept = (why: Converted["kept"]): Converted => ({ ...same, kept: why });
  // 先看要不要读：不缩小、不转格式就不读（大图省时间）
  const quick = plan(e, 1, 1, { ...o, limit: { mode: "off", px: 0 } });
  // 改颜色：能处理的格式都要读、要重新存（不换格式就按原格式存）
  const recolor = o.recolor && o.recolor !== "off" && canProcess(e) ? o.recolor : null;
  if (!quick.to && o.limit.mode === "off" && !recolor) return lossyKept ? kept("lossy") : same;
  let d: Decoded;
  try {
    d = await decode(bytes, e);
  } catch (err) {
    if (isUndisplayable(e)) throw err;
    console.warn("[gogoga-image] decode failed, kept original", err);
    return same;
  }
  const p = plan(e, d.w, d.h, o);
  if (!p.to && !p.size && !recolor) return lossyKept ? kept("lossy") : same;
  const outExt = p.to ?? (e === "bmp" ? "png" : e);
  const target: Exclude<Target, "off"> = outExt === "jpg" ? "jpeg" : outExt === "webp" ? "webp" : "png";
  const size = p.size ?? { w: d.w, h: d.h };
  const c = draw(d, size.w, size.h, target === "jpeg");
  if (recolor) {
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no canvas");
    const data = ctx.getImageData(0, 0, c.width, c.height);
    recolorPixels(data.data, recolor);
    ctx.putImageData(data, 0, 0);
  }
  const out = await encode(c, mimeOfTarget(target), o.quality);
  if (!isFormat(out, outExt)) {
    if (isUndisplayable(e)) throw new Error("encode failed");
    return same;
  }
  // 只是换格式、反而更大了：留原图（改了颜色的照样要存）
  if (!p.size && !recolor && !isUndisplayable(e) && out.byteLength >= bytes.byteLength) return kept("bigger");
  return { bytes: out, ext: outExt, w: size.w, h: size.h, changed: true };
}
