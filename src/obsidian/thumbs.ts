/**
 * 大图缩略图缓存：实时预览里离屏幕远的大图先显示缩略图，滚到附近再换原图，离开了再换回去。
 * 缩略图在插件目录的 cache/ 里（不进笔记、不进附件夹），名字由路径、修改时间、大小算出来，图一改就自然作废。
 * 第一次显示原图时顺手从已经解码好的图生成缩略图，不额外读原图。
 */

import { type App, normalizePath, type TFile } from "obsidian";
import { md5 } from "../core/naming";

/** 宽或高超过这个、或者文件超过 MIN_BYTES 才做缩略图 */
const THUMB_SIDE = 1280;
const MIN_PIXELS = 1600 * 1200;
const MIN_BYTES = 1024 * 1024;
/** 离屏幕多远开始换原图（像素） */
const NEAR = "600px 0px";

interface ThumbState {
  app: App;
  dir: string;
  enabled: () => boolean;
  /** 缓存目录里已有的文件名 */
  have: Set<string>;
  /** 缩略图记着原图的宽高（布局要按原图来，换图不跳） */
  dims: Map<string, [number, number]>;
  pending: Set<string>;
}

let S: ThumbState | null = null;
const observers = new WeakMap<HTMLElement, IntersectionObserver>();
const allObservers = new Set<IntersectionObserver>();

export function cacheKey(f: TFile): string {
  return `${md5(new TextEncoder().encode(f.path)).slice(0, 16)}-${f.stat.mtime}-${f.stat.size}`;
}

/** 插件加载时调用：读出缓存目录里有什么 */
export async function initThumbs(app: App, pluginDir: string, enabled: () => boolean): Promise<void> {
  const dir = normalizePath(`${pluginDir}/cache`);
  S = { app, dir, enabled, have: new Set(), dims: new Map(), pending: new Set() };
  const a = app.vault.adapter;
  try {
    if (!(await a.exists(dir))) await a.mkdir(dir);
    const ls = await a.list(dir);
    for (const p of ls.files) {
      const name = p.slice(p.lastIndexOf("/") + 1);
      const m = /^(.+)-(\d+)x(\d+)\.webp$/.exec(name);
      if (!m) continue;
      S.have.add(m[1]);
      S.dims.set(m[1], [Number(m[2]), Number(m[3])]);
    }
  } catch (err) {
    console.warn("[gogoga-image] thumb cache unavailable", err);
  }
}

export function stopThumbs(): void {
  for (const o of allObservers) o.disconnect();
  allObservers.clear();
  S = null;
}

function thumbPath(key: string, w: number, h: number): string {
  return `${S!.dir}/${key}-${w}x${h}.webp`;
}

/** 清掉已经作废的缩略图（图改过、删了）；返回删了几个 */
export async function pruneThumbs(all = false): Promise<number> {
  if (!S) return 0;
  const s = S;
  const live = new Set<string>();
  if (!all) for (const f of s.app.vault.getFiles()) live.add(cacheKey(f));
  let n = 0;
  for (const key of [...s.have]) {
    if (live.has(key)) continue;
    const d = s.dims.get(key);
    if (!d) continue;
    try {
      await s.app.vault.adapter.remove(thumbPath(key, d[0], d[1]));
      n++;
    } catch {
      /* 已经没了 */
    }
    s.have.delete(key);
    s.dims.delete(key);
  }
  return n;
}

export function thumbCount(): number {
  return S?.have.size ?? 0;
}

/** 每个滚动容器一个观察器：以它为根，提前量才算得进去（以窗口为根时会先被容器裁掉） */
function observe(im: HTMLImageElement, tries = 0): void {
  if (!S) return;
  const root = im.closest<HTMLElement>(".cm-scroller, .markdown-preview-view");
  if (!im.isConnected || !root) {
    if (tries < 20) window.requestAnimationFrame(() => observe(im, tries + 1));
    else im.setAttribute("src", im.dataset.full!);
    return;
  }
  let o = observers.get(root);
  if (!o) {
    o = new IntersectionObserver(
      (entries, obs) => {
        for (const e of entries) {
          const el = e.target as HTMLImageElement;
          if (!el.isConnected) {
            obs.unobserve(el);
            continue;
          }
          const want = e.isIntersecting ? el.dataset.full : el.dataset.thumb;
          if (want && el.getAttribute("src") !== want) el.setAttribute("src", want);
        }
      },
      { root, rootMargin: NEAR },
    );
    observers.set(root, o);
    allObservers.add(o);
  }
  o.observe(im);
}

/**
 * 刚建好的图片元素：有缩略图就先挂缩略图、交给观察器按远近换；
 * 没有就照常显示原图，读出来后看要不要生成缩略图。
 */
export function attachThumb(im: HTMLImageElement, f: TFile, full: string): void {
  if (!S || !S.enabled()) return;
  const key = cacheKey(f);
  const d = S.dims.get(key);
  if (S.have.has(key) && d) {
    im.dataset.full = full;
    im.dataset.thumb = S.app.vault.adapter.getResourcePath(thumbPath(key, d[0], d[1]));
    // 宽高按原图：换图时布局不动
    im.setAttribute("width", String(d[0]));
    im.setAttribute("height", String(d[1]));
    im.setAttribute("src", im.dataset.thumb);
    // 缓存被删了：退回原图（拦住后面「图片不见了」的处理）
    im.addEventListener("error", (e) => {
      if (im.getAttribute("src") !== im.dataset.thumb) return;
      e.stopImmediatePropagation();
      S?.have.delete(key);
      delete im.dataset.thumb;
      im.setAttribute("src", full);
    });
    observe(im);
    return;
  }
  const make = (): void => {
    const W = im.naturalWidth;
    const H = im.naturalHeight;
    if (!W) return;
    const big = W * H >= MIN_PIXELS || f.stat.size >= MIN_BYTES;
    if (!big || Math.max(W, H) <= THUMB_SIDE) return;
    const run = (): void => void makeThumb(f, key, W, H);
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 3000 });
    else window.setTimeout(run, 200);
  };
  if (im.complete && im.naturalWidth) make();
  else im.addEventListener("load", make, { once: true });
}

/**
 * 读原图文件、按缩略图尺寸解码（显示用的图是 app:// 地址，画到 canvas 上就不能导出）。
 */
async function makeThumb(f: TFile, key: string, W: number, H: number): Promise<void> {
  const s = S;
  if (!s || s.have.has(key) || s.pending.has(key)) return;
  s.pending.add(key);
  try {
    const k = THUMB_SIDE / Math.max(W, H);
    const w = Math.max(1, Math.round(W * k));
    const h = Math.max(1, Math.round(H * k));
    const bytes = await s.app.vault.readBinary(f);
    const bmp = await createImageBitmap(new Blob([bytes]), { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
    const c = createEl("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")?.drawImage(bmp, 0, 0);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/webp", 0.8));
    if (!blob || S !== s) return;
    await s.app.vault.adapter.writeBinary(thumbPath(key, W, H), await blob.arrayBuffer());
    s.have.add(key);
    s.dims.set(key, [W, H]);
  } catch (err) {
    console.warn("[gogoga-image] thumb failed", err);
  } finally {
    s.pending.delete(key);
  }
}

/** 要用原图的时候（复制、看大图）：缩略图换回原图 */
export function fullSrc(im: HTMLImageElement): string {
  return im.dataset.full || im.currentSrc || im.src;
}
