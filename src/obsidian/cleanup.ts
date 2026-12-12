/**
 * 找未引用的图片、附件（图片库筛「未引用」用）。
 * 宁可多留：Obsidian 记下的链接之外，笔记、白板、Base 里只要原文提到文件名也算引用；
 * 标注图的原图（标注图元数据里记着）也留着，不然以后不能接着改标注。
 */

import { type App, TFile } from "obsidian";
import { mentions } from "../core/remote";
import { readPngText } from "../core/png-meta";
import { META_KEY, parseAnnot } from "../core/shapes";

export const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "heic", "heif", "tif", "tiff"]);
/** 图片以外的附件（图片库「其他附件」）：PDF、音视频、Office 文档、压缩包等；笔记、白板这些不算 */
export const ATTACH_EXT = new Set([
  "pdf", "epub", "mp3", "wav", "m4a", "ogg", "flac", "aac", "opus", "mp4", "webm", "mov", "mkv", "avi", "m4v", "ogv", "3gp",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "pages", "numbers", "key", "csv", "zip", "rar", "7z", "gz", "tar",
]);
const TEXT_EXT = new Set(["md", "canvas", "base", "excalidraw", "html", "txt"]);

export async function findUnused(app: App, exts: Set<string> = IMAGE_EXT): Promise<TFile[]> {
  const files = app.vault.getFiles();
  const used = new Set<string>();
  for (const targets of Object.values(app.metadataCache.resolvedLinks)) for (const p of Object.keys(targets)) used.add(p);
  let cand = files.filter((f) => exts.has(f.extension.toLowerCase()) && !used.has(f.path));
  if (cand.length === 0) return [];
  // 原文里提到文件名的也算（白板、HTML 写法、插件自己的格式）
  for (const f of files) {
    if (!TEXT_EXT.has(f.extension.toLowerCase())) continue;
    const text = await app.vault.cachedRead(f);
    cand = cand.filter((c) => !mentions(text, c.path));
    if (cand.length === 0) return [];
  }
  // 标注图的原图：标注图的名字以原图名开头（原图名-标注.png），读它的元数据看 src
  const pngs = files.filter((f) => f.extension.toLowerCase() === "png");
  const keep = new Set<string>();
  for (const c of cand) {
    for (const p of pngs) {
      if (p === c || !p.basename.startsWith(c.basename + "-")) continue;
      try {
        const d = parseAnnot(readPngText(new Uint8Array(await app.vault.readBinary(p)), META_KEY));
        if (d?.src === c.path) keep.add(c.path);
      } catch {
        /* 读不出就算了 */
      }
    }
  }
  return cand.filter((c) => !keep.has(c.path)).sort((a, b) => a.path.localeCompare(b.path));
}

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function isImage(f: unknown): f is TFile {
  return f instanceof TFile && IMAGE_EXT.has(f.extension.toLowerCase());
}
