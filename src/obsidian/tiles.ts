/**
 * 图片库、挑图插入用的小缩略图：插件目录 cache/tiles/<路径、修改时间、大小算出的 key>-<原图宽>x<原图高>.webp，
 * 图一改 key 就变，旧的自然作废（pruneTiles 清）。名字里记着原图尺寸，列表显示宽高不用读原图。
 * 生成时一次最多 3 张并行，按请求的先后排队；已经不在屏幕上的请求会被取消（cancel）。
 */

import { type App, normalizePath, type TFile } from "obsidian";
import { isUndisplayable } from "../core/convert";
import { decode } from "./convert";
import { cacheKey } from "./thumbs";

const SIDE = 320;
const PARALLEL = 3;

interface TileState {
  app: App;
  dir: string;
  have: Map<string, [number, number]>;
  queue: { f: TFile; key: string; done: (r: Tile | null) => void }[];
  running: number;
  waiting: Map<string, Promise<Tile | null>>;
}

export interface Tile {
  url: string;
  /** 原图宽高 */
  w: number;
  h: number;
}

let S: TileState | null = null;

export async function initTiles(app: App, pluginDir: string): Promise<void> {
  const dir = normalizePath(`${pluginDir}/cache/tiles`);
  S = { app, dir, have: new Map(), queue: [], running: 0, waiting: new Map() };
  try {
    const a = app.vault.adapter;
    if (!(await a.exists(dir))) await a.mkdir(dir);
    for (const p of (await a.list(dir)).files) {
      const m = /([^/]+)-(\d+)x(\d+)\.webp$/.exec(p);
      if (m) S.have.set(m[1], [Number(m[2]), Number(m[3])]);
    }
  } catch (err) {
    console.warn("[gogoga-image] tile cache unavailable", err);
  }
}

export function stopTiles(): void {
  S = null;
}

function tilePath(key: string, w: number, h: number): string {
  return `${S!.dir}/${key}-${w}x${h}.webp`;
}

/** 已经有缩略图：马上给；没有返回 null（要的话调 tile()） */
export function cachedTile(f: TFile): Tile | null {
  if (!S) return null;
  const key = cacheKey(f);
  const d = S.have.get(key);
  return d ? { url: S.app.vault.adapter.getResourcePath(tilePath(key, d[0], d[1])), w: d[0], h: d[1] } : null;
}

/** 原图尺寸（有缩略图才知道） */
export function knownSize(f: TFile): [number, number] | null {
  return S?.have.get(cacheKey(f)) ?? null;
}

/** 拿缩略图：没有就排队生成 */
export function tile(f: TFile): Promise<Tile | null> {
  const c = cachedTile(f);
  if (c || !S) return Promise.resolve(c);
  const s = S;
  const key = cacheKey(f);
  const w = s.waiting.get(key);
  if (w) return w;
  const p = new Promise<Tile | null>((done) => {
    s.queue.push({ f, key, done });
    pump();
  });
  s.waiting.set(key, p);
  void p.finally(() => s.waiting.delete(key));
  return p;
}

/** 不要了（滚出屏幕）：还没开始的从队里拿掉 */
export function cancelTile(f: TFile): void {
  if (!S) return;
  const key = cacheKey(f);
  const i = S.queue.findIndex((q) => q.key === key);
  if (i >= 0) S.queue.splice(i, 1)[0].done(null);
}

function pump(): void {
  const s = S;
  if (!s) return;
  while (s.running < PARALLEL && s.queue.length) {
    const job = s.queue.shift()!;
    s.running++;
    void make(s, job.f, job.key)
      .then(job.done, () => job.done(null))
      .finally(() => {
        s.running--;
        pump();
      });
  }
}

async function decodeAny(app: App, f: TFile): Promise<{ src: CanvasImageSource; w: number; h: number; close?: () => void }> {
  const bytes = await app.vault.readBinary(f);
  const ext = f.extension.toLowerCase();
  if (isUndisplayable(ext)) return decode(new Uint8Array(bytes), ext);
  if (ext === "svg") {
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      await new Promise<void>((ok, bad) => {
        img.onload = () => ok();
        img.onerror = () => bad(new Error("svg decode failed"));
        img.src = url;
      });
      return { src: img, w: img.naturalWidth || 300, h: img.naturalHeight || 150 };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const bmp = await createImageBitmap(new Blob([bytes]));
  return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
}

async function make(s: TileState, f: TFile, key: string): Promise<Tile | null> {
  try {
    const d = await decodeAny(s.app, f);
    const k = Math.min(1, SIDE / Math.max(d.w, d.h));
    const w = Math.max(1, Math.round(d.w * k));
    const h = Math.max(1, Math.round(d.h * k));
    const c = createEl("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(d.src, 0, 0, w, h);
    d.close?.();
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/webp", 0.8));
    if (!blob || S !== s) return null;
    await s.app.vault.adapter.writeBinary(tilePath(key, d.w, d.h), await blob.arrayBuffer());
    s.have.set(key, [d.w, d.h]);
    return { url: s.app.vault.adapter.getResourcePath(tilePath(key, d.w, d.h)), w: d.w, h: d.h };
  } catch (err) {
    console.warn("[gogoga-image] tile failed", f.path, err);
    return null;
  }
}

/** 清掉作废的（图改过、删了）；返回删了几个 */
export async function pruneTiles(all = false): Promise<number> {
  const s = S;
  if (!s) return 0;
  const live = new Set<string>();
  if (!all) for (const f of s.app.vault.getFiles()) live.add(cacheKey(f));
  let n = 0;
  for (const [key, d] of [...s.have]) {
    if (live.has(key)) continue;
    try {
      await s.app.vault.adapter.remove(tilePath(key, d[0], d[1]));
      n++;
    } catch {
      /* 已经没了 */
    }
    s.have.delete(key);
  }
  return n;
}

export function tileCount(): number {
  return S?.have.size ?? 0;
}
