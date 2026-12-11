/**
 * 把一个图片块画成 DOM：实时预览、阅读视图共用。
 * 并排等高靠 CSS：每格 flex-grow 是宽高比（拖过列宽时是列宽比例），格子按 aspect-ratio 定高，图片 cover。
 * 多行拼图：每行一个 .ggi-imgs，都和整块一样宽，各行各自等高；整块最宽取各行上限里最小的（每张都不放大）。
 * 宽高比要等图片读出来才知道：先按 3:2 排，读到后改变量；读过的记在内存里，重画时不跳。
 */

import { type App, Platform, TFile } from "obsidian";
import { type Align, type Block, type Img, rowsOf } from "../core/blocks";
import { attachThumb } from "./thumbs";

const ratios = new Map<string, number>();
/** 图片原始宽（像素）：并排时整行不放大到超过原图 */
const widths = new Map<string, number>();

/** 库里有图片被改过（裁剪、标注）就加一：编辑器里的图片块按它判断要不要重画 */
let epoch = 0;
export function imageEpoch(): number {
  return epoch;
}
export function bumpImageEpoch(): void {
  epoch++;
}

/**
 * 本次运行里改过的图：地址后面加上自己的版本号。
 * iOS 上改完图资源地址可能不变（时间戳没跟着更新），WebKit 就一直显示缓存里的旧图。
 */
const versions = new Map<string, number>();
export function markImageChanged(path: string): void {
  versions.set(path, (versions.get(path) ?? 0) + 1);
}
export function versioned(f: TFile, src: string): string {
  const v = versions.get(f.path);
  return v ? `${src}${src.includes("?") ? "&" : "?"}ggi=${v}` : src;
}

let captionAlt = false;
/** 设置：把替代文字当题注（兼容 Image Captions） */
export function setCaptionAlt(on: boolean): void {
  captionAlt = on;
}
export function isCaptionAlt(): boolean {
  return captionAlt;
}

export interface RenderOpts {
  app: App;
  /** 笔记路径：解析相对链接、同名文件 */
  sourcePath: string;
  /** 阅读视图：用 Obsidian 已经画好的图片元素（点开放大、右键菜单都是它的），一张图一个 */
  reuse?: (HTMLElement | undefined)[];
  /** 实时预览：大图先显示缩略图 */
  thumbs?: boolean;
}

/** 链接指向的文件（本地图片）；找不到返回 null */
/** 没设对齐的图按什么对齐：一般是左；主题可以用 --ggi-default-align: center 改成居中（gogoga 主题「图片居中」） */
export function defaultAlign(el: HTMLElement): Align {
  return getComputedStyle(el).getPropertyValue("--ggi-default-align").trim() === "center" ? "center" : "left";
}

export function imgFile(app: App, img: Img, sourcePath: string): TFile | null {
  if (img.kind === "md" && /^[a-z][a-z0-9+.-]*:/i.test(img.target)) return null;
  let path = img.target.split("#")[0];
  if (img.kind === "md") {
    try {
      path = decodeURIComponent(path);
    } catch {
      /* 地址里有不成对的 %，照原样找 */
    }
  }
  const f = app.metadataCache.getFirstLinkpathDest(path, sourcePath);
  return f instanceof TFile ? f : null;
}

/** 图片地址：本地文件转成资源地址，网络图片原样；找不到返回 null */
export function imgSrc(app: App, img: Img, sourcePath: string): string | null {
  if (img.kind === "md" && /^(https?:|data:)/i.test(img.target)) return img.target;
  if (img.kind === "md" && /^file:\/\//i.test(img.target)) return fileUrlSrc(img.target);
  const f = imgFile(app, img, sourcePath);
  return f ? versioned(f, app.vault.getResourcePath(f)) : null;
}

/**
 * 库外图片 ![](file:///…)（B 站 小马Pedro）：和 Obsidian 原生一样换成资源地址（app://…），网页里直接用 file:// 加载不了。
 * 只排版、看大图，裁剪标注这些要改文件的不给（imgFile 为 null，同网络图片）
 */
export function fileUrlSrc(url: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  // Windows：file:///C:/… 的 pathname 是 /C:/…
  if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1);
  const enc = encodeURI(path).replace(/#/g, "%23").replace(/\?/g, "%3F");
  const prefix = Platform.resourcePathPrefix;
  return prefix.endsWith("/") && enc.startsWith("/") ? prefix + enc.slice(1) : prefix + enc;
}

function ratioKey(src: string): string {
  // 资源地址带 ?时间戳，改图后会变：按去掉参数的地址记
  return src.replace(/\?\d+$/, "");
}

/** 并排时各格的 flex-grow 和格子宽高比（拼图时每行各算各的；cols 是整块每张一个，取这一行的那几个） */
function applyRow(row: HTMLElement, block: Block): void {
  const cells = Array.from(row.querySelectorAll<HTMLElement>(":scope > .ggi-cell"));
  const r = cells.map((c) => Number(c.dataset.ratio) || 1.5);
  const sum = r.reduce((a, b) => a + b, 0);
  const all = block.meta.cols && block.meta.cols.length === block.imgs.length ? block.meta.cols : null;
  const cols = all ? cells.map((c) => all[Number(c.dataset.i) || 0]) : null;
  const cs = cols ? cols.reduce((a, b) => a + b, 0) : 0;
  // 整行最宽多少：每张图都不放大到超过原图（小截图并排会被拉满整行、糊掉，issue #1）。
  // 格子宽 = 行宽 × grow / sum，格子高 = 行宽 / sum（等高）；图片 cover 铺满格子，
  // 第 i 张不放大 ⇔ 格子宽 ≤ 原图宽 且 格子高 ≤ 原图高（= 原图宽 / 宽高比 r）⇔ 行宽 ≤ 原图宽 × sum / max(grow, r)，取最小的
  let cap = Infinity;
  row.toggleClass("has-cols", !!cols);
  const fig = row.parentElement;
  cells.forEach((c, i) => {
    const grow = cols ? (cols[i] / cs) * sum : r[i];
    c.style.setProperty("--ggi-grow", String(grow));
    fig?.querySelector<HTMLElement>(`:scope > .ggi-caps > .ggi-cap[data-i="${c.dataset.i}"]`)?.style.setProperty("--ggi-grow", String(grow));
    // 拖过缝（有 cols）：每张按自己的宽高比、整张缩放，不裁切（B 站 南方北北南：拖缝像是把图片内容裁小了）；没拖过时等高排满
    c.style.setProperty("--ggi-ar", String(cols ? r[i] : grow));
    const nw = Number(c.dataset.nw) || 0;
    // 原图宽还不知道（没加载完、找不到的图）：不限
    cap = nw > 0 && grow > 0 ? Math.min(cap, (nw * sum) / Math.max(grow, r[i])) : NaN;
  });
  if (!fig) return;
  row.dataset.max = Number.isFinite(cap) && cap > 0 ? String(Math.floor(cap) + (cells.length - 1) * 6) : "";
  // 整块一样宽：取各行里最小的上限；有一行还不知道就先不限
  const maxes = Array.from(fig.querySelectorAll<HTMLElement>(":scope > .ggi-imgs")).map((x) => Number(x.dataset.max) || 0);
  if (maxes.every((m) => m > 0)) fig.style.setProperty("--ggi-row-max", `${Math.min(...maxes)}px`);
  else fig.style.removeProperty("--ggi-row-max");
}

export function renderBlock(root: HTMLElement, block: Block, opts: RenderOpts): void {
  root.empty();
  root.addClass("ggi-block");
  const { meta } = block;
  const row = block.imgs.length >= 2;
  root.toggleClass("ggi-row", row);
  for (const a of ["left", "center", "right"]) root.toggleClass(`ggi-a-${a}`, !meta.wrap && (meta.a ?? "left") === a);
  // 没设过对齐（跟着默认走）：主题可以把默认改成居中（gogoga 主题「图片居中」）
  root.toggleClass("ggi-a-auto", !meta.wrap && !meta.a);
  root.toggleClass("ggi-wrap-left", meta.wrap === "left");
  root.toggleClass("ggi-wrap-right", meta.wrap === "right");
  root.toggleClass("ggi-inv", !!meta.inv);
  const fig = root.createDiv({ cls: "ggi-figure" });
  const rows = row ? rowsOf(meta, block.imgs.length) : [1];
  root.toggleClass("ggi-grid", rows.length > 1);
  // 每行一个 .ggi-imgs；每张图自己的题注在它那一行下面（和图一样宽）
  const hasCaps = row && !!meta.caps?.some((c) => c.trim());
  const rowEls: HTMLElement[] = [];
  let k = 0;
  rows.forEach((n, r) => {
    const el = fig.createDiv({ cls: "ggi-imgs", attr: { "data-r": String(r) } });
    rowEls.push(el);
    if (hasCaps) {
      const caps = fig.createDiv({ cls: "ggi-caps" });
      for (let i = k; i < k + n; i++) caps.createDiv({ cls: "ggi-cap ggi-cell-cap", text: meta.caps?.[i] ?? "", attr: { "data-i": String(i) } });
    }
    k += n;
  });
  const rowOf = (i: number): HTMLElement => {
    let first = 0;
    for (let r = 0; r < rows.length; r++) {
      if (i < first + rows[r]) return rowEls[r];
      first += rows[r];
    }
    return rowEls[rowEls.length - 1];
  };
  block.imgs.forEach((img, i) => {
    const imgs = rowOf(i);
    const cell = imgs.createDiv({ cls: "ggi-cell", attr: { "data-i": String(i) } });
    if (!row && img.width) {
      cell.addClass("has-w");
      cell.style.setProperty("--ggi-w", `${img.width}px`);
      if (img.height) cell.style.setProperty("--ggi-h", `${img.height}px`);
    }
    const missing = (): void => {
      cell.addClass("is-missing");
      cell.empty();
      cell.createDiv({ cls: "ggi-missing", text: img.target });
    };
    const native = opts.reuse?.[i];
    let el: HTMLImageElement | null = null;
    if (native) {
      cell.appendChild(native);
      el = native.instanceOf(HTMLImageElement) ? native : native.querySelector("img");
    } else {
      const src = imgSrc(opts.app, img, opts.sourcePath);
      if (!src) {
        missing();
        cell.dataset.ratio = "1.5";
        return;
      }
      el = cell.createEl("img", { attr: { src, alt: img.alt || "", draggable: "false" } });
      const file = imgFile(opts.app, img, opts.sourcePath);
      if (file && opts.thumbs) attachThumb(el, file, src);
    }
    const watch = (im: HTMLImageElement): void => {
      // 阅读视图用的是 Obsidian 的图片元素：改过的图也换成带版本号的地址
      if (native) {
        const f = imgFile(opts.app, img, opts.sourcePath);
        if (f) {
          const want = versioned(f, opts.app.vault.getResourcePath(f));
          if (want !== im.getAttribute("src") && /[?&]ggi=/.test(want)) im.setAttribute("src", want);
        }
      }
      const key = ratioKey(im.src);
      const known = ratios.get(key);
      if (known) cell.dataset.ratio = String(known);
      const knownW = widths.get(key);
      if (knownW) cell.dataset.nw = String(knownW);
      const onLoad = (): void => {
        if (!im.naturalWidth || !im.naturalHeight) return;
        const ratio = im.naturalWidth / im.naturalHeight;
        ratios.set(key, ratio);
        widths.set(key, im.naturalWidth);
        cell.dataset.ratio = String(ratio);
        cell.dataset.nw = String(im.naturalWidth);
        // 不管值变没变都重排：阅读视图里 Obsidian 的图片是后放进来的，上面先按缓存写好了宽高比，
        // 这时 renderBlock 末尾那次排版已经过去了，不重排就一直是默认的 1.5（正方形被裁成 3:2，也没有宽度上限）
        if (row) applyRow(imgs, block);
        root.dispatchEvent(new CustomEvent("ggi-loaded", { bubbles: true }));
      };
      if (im.complete && im.naturalWidth) onLoad();
      else im.addEventListener("load", onLoad, { once: true });
      if (!native) im.addEventListener("error", missing, { once: true });
    };
    if (el) watch(el);
    else if (native) {
      // Obsidian 的图片还没放进去（读文件是异步的）：等它出现
      const mo = new MutationObserver(() => {
        const im = native.querySelector("img");
        if (!im) return;
        mo.disconnect();
        watch(im);
      });
      mo.observe(native, { childList: true, subtree: true });
    }
  });
  if (row) rowEls.forEach((el) => applyRow(el, block));
  if (row && meta.w) fig.style.setProperty("--ggi-row-w", `${meta.w}px`);
  const cap = meta.cap ?? (captionAlt && !row && block.imgs[0].alt ? block.imgs[0].alt : "");
  if (cap) fig.createDiv({ cls: "ggi-cap", text: cap });
}
