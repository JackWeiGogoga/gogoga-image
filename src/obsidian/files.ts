/**
 * 读写图片文件：编辑、标注共用。
 * 覆盖原图前先把原图拷一份交给 Obsidian 删除（按用户的删除设置进系统回收站或库里的 .trash），留条后路。
 */

import { type App, normalizePath, TFile, TFolder } from "obsidian";

/** 能编辑（裁剪、旋转、翻转、标注）的格式：其他格式写回去会变样或丢动画 */
export const EDITABLE = new Set(["png", "jpg", "jpeg", "webp"]);

export function canEdit(f: TFile | null): f is TFile {
  return !!f && EDITABLE.has(f.extension.toLowerCase());
}

export function mimeOf(ext: string): string {
  const e = ext.toLowerCase();
  return e === "jpg" || e === "jpeg" ? "image/jpeg" : e === "webp" ? "image/webp" : "image/png";
}

/** 从文件读成图片元素（不走资源地址缓存，刚改过的也是新的） */
export async function loadImage(app: App, f: TFile): Promise<HTMLImageElement> {
  const bytes = await app.vault.readBinary(f);
  return loadBytes(bytes, mimeOf(f.extension));
}

export function loadBytes(bytes: ArrayBuffer, mime: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image decode failed"));
    };
    img.src = url;
  });
}

export function canvasBytes(c: HTMLCanvasElement, mime: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    c.toBlob(
      (b) => {
        if (!b) return reject(new Error("encode failed"));
        void b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject);
      },
      mime,
      mime === "image/png" ? undefined : 0.92,
    );
  });
}

export function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

export async function ensureFolder(app: App, folder: string): Promise<void> {
  if (!folder || app.vault.getAbstractFileByPath(folder) instanceof TFolder) return;
  await app.vault.createFolder(folder).catch(() => undefined);
}

/** folder 里没被占用的 base.ext（重名加 -2、-3） */
export function freePath(app: App, folder: string, base: string, ext: string): string {
  const at = (b: string) => normalizePath(folder ? `${folder}/${b}.${ext}` : `${b}.${ext}`);
  if (!app.vault.getAbstractFileByPath(at(base))) return at(base);
  for (let i = 2; ; i++) if (!app.vault.getAbstractFileByPath(at(`${base}-${i}`))) return at(`${base}-${i}`);
}

/** 用新内容覆盖图片；原来的内容先拷一份交给 Obsidian 删除（进回收站） */
export async function overwriteKeepingTrash(app: App, f: TFile, bytes: Uint8Array, beforeWrite?: (old: ArrayBuffer) => Promise<void>): Promise<void> {
  const old = await app.vault.readBinary(f);
  await beforeWrite?.(old);
  const copy = await app.vault.createBinary(freePath(app, folderOf(f.path), `${f.basename}-original`, f.extension), old);
  await app.fileManager.trashFile(copy);
  await app.vault.modifyBinary(f, toBuffer(bytes));
}

export function toBuffer(b: Uint8Array): ArrayBuffer {
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", bmp: "image/bmp", avif: "image/avif" };

/** 整张图转成 data:…;base64,… 放进剪贴板（贴到网页、HTML、别的软件里不用附件） */
export async function copyBase64(app: App, f: TFile): Promise<boolean> {
  try {
    const bytes = new Uint8Array(await app.vault.readBinary(f));
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const mime = MIME[f.extension.toLowerCase()] ?? "application/octet-stream";
    await navigator.clipboard.writeText(`data:${mime};base64,${btoa(bin)}`);
    return true;
  } catch (err) {
    console.error("[gogoga-image] copy base64 failed", err);
    return false;
  }
}

export function isFile(x: unknown): x is TFile {
  return x instanceof TFile;
}

/** 文件内容和这段字节是不是完全一样（先比大小，一样再逐字节比） */
export async function sameBytes(app: App, f: TFile, bytes: Uint8Array): Promise<boolean> {
  if (f.stat.size !== bytes.length) return false;
  const a = new Uint8Array(await app.vault.readBinary(f));
  if (a.length !== bytes.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== bytes[i]) return false;
  return true;
}
