/**
 * 缩略图网格（图片库、挑图插入共用）：只给屏幕上下一屏以内的行建元素，几千张图也不卡。
 * 条目可以夹分组标题；列数按格子最小边长算，再把格子放大铺满一行。
 */

import { getIcon, type TFile } from "obsidian";
import { cachedTile, cancelTile, tile } from "./tiles";

export type Entry = { kind: "head"; text: string; count: number } | { kind: "img"; file: TFile };

export interface GridOpts {
  /** 格子最小边长 */
  tile: number;
  selected: (f: TFile) => boolean;
  /** 多选时显示的序号（挑图插入：按点的先后排） */
  order?: (f: TFile) => number | null;
  /** 格子下面第二行小字 */
  sub?: (f: TFile) => string;
  /** 不是图片的文件（其他附件）：格子里画这个图标和扩展名，不读缩略图 */
  icon?: (f: TFile) => string | null;
  /** 角上的小标记（「未引用」） */
  mark?: (f: TFile) => string | null;
  onClick: (f: TFile, e: MouseEvent) => void;
  onDblClick?: (f: TFile) => void;
  onContext?: (f: TFile, e: MouseEvent) => void;
  /** 触屏长按（有它时触屏长按不再当右键） */
  onLongPress?: (f: TFile) => void;
}

const HOLD_MS = 450;

const GAP = 10;
const LABEL = 38;
const HEAD = 34;

interface Row {
  top: number;
  h: number;
  head?: { text: string; count: number };
  files?: TFile[];
}

export class ImageGrid {
  readonly el: HTMLElement;
  private inner: HTMLElement;
  private entries: Entry[] = [];
  private rows: Row[] = [];
  private cols = 1;
  private size = 0;
  /** 这次按下已经算长按了：接下来的 click 不算 */
  private held = false;
  /** 最近一次按下是不是触屏（长按后格子会重画，换了元素，所以记在这里） */
  private touch = false;
  private shown = new Map<number, HTMLElement>();
  private ro: ResizeObserver;
  private raf = 0;

  constructor(
    parent: HTMLElement,
    private opts: GridOpts,
  ) {
    this.el = parent.createDiv({ cls: "ggi-grid" });
    this.inner = this.el.createDiv({ cls: "ggi-grid-inner" });
    this.el.addEventListener("scroll", () => this.schedule());
    this.ro = new ResizeObserver(() => this.relayout());
    this.ro.observe(this.el);
  }

  destroy(): void {
    this.ro.disconnect();
    if (this.raf) window.cancelAnimationFrame(this.raf);
    this.el.remove();
  }

  setEntries(entries: Entry[]): void {
    this.entries = entries;
    this.relayout(true);
  }

  /**
   * 选中状态、序号变了：原地改看得见的格子（不拆了重建，图不会一闪，GitHub #13）。
   * 角标、第二行小字这些不在这里变，要整个重画用 refresh
   */
  restyle(): void {
    const o = this.opts;
    for (const [i, row] of this.shown) {
      const files = this.rows[i]?.files;
      if (!files) continue;
      const tiles = row.querySelectorAll<HTMLElement>(":scope > .ggi-tile");
      files.forEach((f, k) => {
        const el = tiles[k];
        if (!el) return;
        el.toggleClass("is-selected", o.selected(f));
        if (!o.order) return;
        const n = o.order(f);
        let badge = el.querySelector<HTMLElement>(":scope > .ggi-tile-n");
        if (!n) badge?.remove();
        else {
          if (!badge) {
            badge = createDiv({ cls: "ggi-tile-n" });
            el.querySelector(":scope > .ggi-tile-img")?.after(badge);
          }
          badge.setText(String(n));
        }
      });
    }
  }

  /** 列表内容变了：拆掉看得见的格子重画 */
  refresh(): void {
    for (const [, el] of this.shown) el.remove();
    this.shown.clear();
    this.draw();
  }

  /** 现在列出的图（测试用） */
  files(): TFile[] {
    return this.entries.flatMap((e) => (e.kind === "img" ? [e.file] : []));
  }

  scrollTo(f: TFile): void {
    const r = this.rows.find((x) => x.files?.includes(f));
    if (!r) return;
    if (r.top < this.el.scrollTop) this.el.scrollTop = r.top;
    else if (r.top + r.h > this.el.scrollTop + this.el.clientHeight) this.el.scrollTop = r.top + r.h - this.el.clientHeight;
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = window.requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  private relayout(force = false): void {
    const w = this.el.clientWidth - 2 * GAP;
    const cols = Math.max(1, Math.floor((w + GAP) / (this.opts.tile + GAP)));
    const size = Math.max(this.opts.tile, Math.floor((w - (cols - 1) * GAP) / cols));
    if (!force && cols === this.cols && size === this.size && this.rows.length) return this.schedule();
    this.cols = cols;
    this.size = size;
    const rows: Row[] = [];
    let top = GAP;
    let cur: TFile[] = [];
    const flush = (): void => {
      if (!cur.length) return;
      rows.push({ top, h: size + LABEL, files: cur });
      top += size + LABEL + GAP;
      cur = [];
    };
    for (const e of this.entries) {
      if (e.kind === "head") {
        flush();
        rows.push({ top, h: HEAD, head: { text: e.text, count: e.count } });
        top += HEAD;
      } else {
        cur.push(e.file);
        if (cur.length === cols) flush();
      }
    }
    flush();
    this.rows = rows;
    this.inner.style.height = `${top}px`;
    this.refresh();
  }

  private draw(): void {
    const top = this.el.scrollTop - this.el.clientHeight;
    const bottom = this.el.scrollTop + this.el.clientHeight * 2;
    // 二分找第一行
    let lo = 0;
    let hi = this.rows.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.rows[m].top + this.rows[m].h < top) lo = m + 1;
      else hi = m;
    }
    const want = new Set<number>();
    for (let i = lo; i < this.rows.length && this.rows[i].top <= bottom; i++) want.add(i);
    for (const [i, el] of this.shown) {
      if (want.has(i)) continue;
      el.remove();
      this.shown.delete(i);
      for (const f of this.rows[i]?.files ?? []) cancelTile(f);
    }
    for (const i of want) if (!this.shown.has(i)) this.shown.set(i, this.makeRow(this.rows[i]));
  }

  private makeRow(r: Row): HTMLElement {
    const row = this.inner.createDiv({ cls: r.head ? "ggi-grid-head" : "ggi-grid-row" });
    row.style.top = `${r.top}px`;
    row.style.height = `${r.h}px`;
    if (r.head) {
      row.createSpan({ text: r.head.text });
      row.createSpan({ cls: "ggi-grid-head-n", text: String(r.head.count) });
      return row;
    }
    row.style.gridTemplateColumns = `repeat(${this.cols}, ${this.size}px)`;
    for (const f of r.files ?? []) this.makeTile(row, f);
    return row;
  }

  private makeTile(row: HTMLElement, f: TFile): void {
    const o = this.opts;
    const el = row.createDiv({ cls: "ggi-tile", attr: { "data-path": f.path, title: f.path } });
    el.toggleClass("is-selected", o.selected(f));
    const box = el.createDiv({ cls: "ggi-tile-img" });
    box.style.height = `${this.size}px`;
    const icon = o.icon?.(f);
    if (icon) fileIcon(box, icon, f.extension);
    const img = icon ? null : box.createEl("img", { attr: { alt: "", draggable: "false" } });
    const c = icon ? null : cachedTile(f);
    if (!img) {
      /* 其他附件：没有缩略图 */
    } else if (c) img.src = c.url;
    else {
      box.addClass("is-loading");
      void tile(f).then((tl) => {
        box.removeClass("is-loading");
        if (tl && img.isConnected) img.src = tl.url;
        else if (!tl) box.addClass("is-broken");
        // 第二行小字可能要用到刚知道的尺寸
        if (tl && o.sub && sub.isConnected) sub.setText(o.sub(f));
      });
    }
    const n = o.order?.(f);
    if (n) el.createDiv({ cls: "ggi-tile-n", text: String(n) });
    const mark = o.mark?.(f);
    if (mark) el.createDiv({ cls: "ggi-tile-mark", text: mark });
    el.createDiv({ cls: "ggi-tile-name", text: f.name });
    const sub = el.createDiv({ cls: "ggi-tile-sub", text: o.sub?.(f) ?? "" });
    el.addEventListener("click", (e) => {
      if (this.held) {
        this.held = false;
        return;
      }
      o.onClick(f, e);
    });
    if (o.onDblClick) el.addEventListener("dblclick", () => o.onDblClick!(f));
    // 触屏长按：安卓会发 contextmenu，iOS 不发，自己计时；两边谁先到算谁
    let timer = 0;
    let x0 = 0;
    let y0 = 0;
    const stop = (): void => {
      window.clearTimeout(timer);
      timer = 0;
    };
    const hold = (): void => {
      stop();
      if (this.held) return;
      this.held = true;
      o.onLongPress!(f);
    };
    if (o.onLongPress) {
      el.addEventListener("pointerdown", (e) => {
        this.touch = e.pointerType === "touch" || e.pointerType === "pen";
        this.held = false;
        if (!this.touch) return;
        x0 = e.clientX;
        y0 = e.clientY;
        timer = window.setTimeout(hold, HOLD_MS);
      });
      el.addEventListener("pointermove", (e) => {
        if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop();
      });
      el.addEventListener("pointerup", stop);
      el.addEventListener("pointercancel", stop);
      // 长按算过了：别让松手补发的鼠标事件、点击把刚弹出的菜单关掉
      el.addEventListener("touchend", (e) => {
        if (this.held && e.cancelable) e.preventDefault();
      });
    }
    if (o.onContext || o.onLongPress)
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        if (o.onLongPress && this.touch) {
          if (!this.held) hold();
          return;
        }
        o.onContext?.(f, e);
      });
  }
}

/** 附件的样子：文件类型图标 + 大写扩展名（图片库格子、详情里用） */
export function fileIcon(parent: HTMLElement, icon: string, ext: string): HTMLElement {
  const box = parent.createDiv({ cls: "ggi-file-icon" });
  const svg = getIcon(icon) ?? getIcon("file");
  if (svg) box.appendChild(svg);
  box.createDiv({ cls: "ggi-file-ext", text: ext.toUpperCase() });
  return box;
}
