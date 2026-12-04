/**
 * 粘贴时压缩：PNG（和 BMP）转成 JPEG 或 WebP。转完反而更大就用原图。
 * JPEG 没有透明：透明的地方垫白底。
 */

import { loadBytes } from "./files";

export type CompressFormat = "off" | "jpeg" | "webp";
export type CompressQuality = "high" | "medium" | "low";

export const QUALITY: Record<CompressQuality, number> = { high: 0.92, medium: 0.8, low: 0.6 };

const SOURCES = new Set(["png", "bmp"]);

export async function maybeCompress(bytes: Uint8Array, ext: string, fmt: CompressFormat, q: CompressQuality): Promise<{ bytes: Uint8Array; ext: string }> {
  if (fmt === "off" || !SOURCES.has(ext)) return { bytes, ext };
  try {
    const src = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const img = await loadBytes(src, ext === "bmp" ? "image/bmp" : "image/png");
    const c = createEl("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    if (!ctx) return { bytes, ext };
    if (fmt === "jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.drawImage(img, 0, 0);
    const mime = fmt === "jpeg" ? "image/jpeg" : "image/webp";
    const out = await canvasBytesQ(c, mime, QUALITY[q]);
    // 浏览器不支持这种编码时会悄悄给回 PNG：认一下文件头
    const ok = fmt === "jpeg" ? out[0] === 0xff && out[1] === 0xd8 : out[8] === 0x57 && out[9] === 0x45;
    if (!ok || out.byteLength >= bytes.byteLength) return { bytes, ext };
    return { bytes: out, ext: fmt === "jpeg" ? "jpg" : "webp" };
  } catch (err) {
    console.warn("[gogoga-image] compress skipped", err);
    return { bytes, ext };
  }
}

function canvasBytesQ(c: HTMLCanvasElement, mime: string, q: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    c.toBlob(
      (b) => {
        if (!b) return reject(new Error("encode failed"));
        void b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject);
      },
      mime,
      q,
    );
  });
}
