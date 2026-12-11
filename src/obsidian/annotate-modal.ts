/**
 * 标注：矩形、箭头、画笔、文字、马赛克；颜色、粗细；撤销重做；选择工具挪动、删除。
 * 保存成新的 PNG（原图不动），标注数据写进这张 PNG；下次打开这张图接着改，覆盖它自己。
 */

import { type App, Modal, Notice, Platform, setIcon, setTooltip, TFile } from "obsidian";
import { writePngText, readPngText } from "../core/png-meta";
import { addPoint, type AnnotData, bbox, COLORS, drawAll, hitTest, lineWidths, META_KEY, mosaicCell, normRect, parseAnnot, type Pt, type Shape, TEXT_FONT, type Tool, translate } from "../core/shapes";
import { t } from "../i18n";
import { openPalette, pushRecent } from "./palette";
import { canvasBytes, folderOf, freePath, loadImage, overwriteKeepingTrash, toBuffer } from "./files";
import { putBackup } from "./backups";
import { mergeImage } from "./move";

type TextShape = Extract<Shape, { t: "text" }>;

export interface AnnotPrefs {
  color: string;
  size: number;
  /** 自定义颜色里最近用过的 */
  recent?: string[];
}

const TOOLS: [Tool, string, () => string, string][] = [
  ["select", "mouse-pointer-2", () => t.toolSelect, "v"],
  ["rect", "square", () => t.toolRect, "r"],
  ["arrow", "move-up-right", () => t.toolArrow, "a"],
  ["pen", "pen-line", () => t.toolPen, "p"],
  ["text", "type", () => t.toolText, "t"],
  ["mosaic", "grid-3x3|grid|layout-grid", () => t.toolMosaic, "m"],
];

export class AnnotateModal extends Modal {
  private base: HTMLImageElement | null = null;
  private W = 1;
  private H = 1;
  private shapes: Shape[] = [];
  private history: string[] = ["[]"];
  private hi = 0;
  private tool: Tool = "rect";
  private sel = -1;
  private draft: Shape | null = null;
  /** 显示比例：一个图片像素占几个屏幕像素 */
  private scale = 1;
  /** 放大后图片左上角相对画布的位置（屏幕像素，≤ 0）；没放大时是 0 */
  private ox = 0;
  private oy = 0;
  /** 刚好装进窗口的比例；scale 等于它时窗口变大小跟着重算 */
  private fitScale = 1;
  private fitted = true;
  /** 按住空格：拖动是挪画面 */
  private spaceDown = false;
  /** 正在进行的单指 / 鼠标操作：第二根手指放上来时取消它 */
  private gesture: { cancel: () => void } | null = null;
  private touches = new Map<number, Pt>();
  private pinch: { d0: number; s0: number; p: Pt } | null = null;
  private zoomLabel!: HTMLElement;
  private srcFile: TFile | null = null;
  /** 改的是已经标注过的图：保存时覆盖它 */
  private target: TFile | null = null;
  private canvas!: HTMLCanvasElement;
  private wrap!: HTMLElement;
  private textBox: HTMLTextAreaElement | null = null;
  private toolBtns = new Map<Tool, HTMLElement>();
  private colorBtns = new Map<string, HTMLElement>();
  private customBtn!: HTMLElement;
  private palette: { el: HTMLElement; close: () => void } | null = null;
  private sizeBtns: HTMLElement[] = [];
  private delBtn!: HTMLElement;
  private undoBtn!: HTMLElement;
  private redoBtn!: HTMLElement;
  private saving = false;
  private readonly onResize = (): void => this.layout();

  constructor(
    app: App,
    readonly file: TFile,
    readonly prefs: AnnotPrefs,
    readonly onSaved: (f: TFile, created: boolean) => void,
    readonly savePrefs: (p: AnnotPrefs) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-editor", "ggi-annot");
    if (Platform.isMobile) this.modalEl.addClass("is-phone");
    this.titleEl.setText(t.annotate);
    const c = this.contentEl;
    c.empty();
    const bar = c.createDiv({ cls: "ggi-ed-bar" });
    const btn = (parent: HTMLElement, icon: string, label: string, run: () => void, cls = ""): HTMLElement => {
      const b = parent.createEl("button", { cls: `clickable-icon ggi-ed-btn ${cls}`, attr: { type: "button", "aria-label": label } });
      // 图标名在不同版本的 Obsidian 里不一样：依次试，有一个画得出来就行
      for (const name of icon.split("|")) {
        setIcon(b, name);
        if (b.querySelector("svg")) break;
      }
      setTooltip(b, label);
      b.addEventListener("click", run);
      return b;
    };
    for (const [tool, icon, label, key] of TOOLS) {
      this.toolBtns.set(tool, btn(bar, icon, `${label()} (${key.toUpperCase()})`, () => this.setTool(tool), "ggi-an-tool"));
    }
    bar.createDiv({ cls: "ggi-tb-sep" });
    const colors = bar.createDiv({ cls: "ggi-an-colors" });
    for (const col of COLORS) {
      const b = colors.createEl("button", { cls: "ggi-an-color", attr: { type: "button", "aria-label": col, "data-color": col } });
      b.style.setProperty("--c", col);
      b.addEventListener("click", () => this.setColor(col));
      this.colorBtns.set(col, b);
    }
    // 自定义颜色：打开色板（色块网格、最近使用、系统取色器）
    this.customBtn = colors.createEl("button", { cls: "ggi-an-custom", attr: { type: "button", "aria-label": t.customColor } });
    setTooltip(this.customBtn, t.customColor);
    this.customBtn.addEventListener("pointerdown", (e) => e.preventDefault());
    this.customBtn.addEventListener("click", () => this.togglePalette());
    bar.createDiv({ cls: "ggi-tb-sep" });
    [t.sizeS, t.sizeM, t.sizeL].forEach((label, i) => {
      const b = bar.createEl("button", { cls: "ggi-an-size", attr: { type: "button", "aria-label": label, "data-size": String(i) } });
      b.createDiv({ cls: "ggi-an-dot" }).style.setProperty("--d", `${4 + i * 4}px`);
      setTooltip(b, label);
      b.addEventListener("click", () => this.setSize(i));
      this.sizeBtns.push(b);
    });
    bar.createDiv({ cls: "ggi-tb-sep" });
    this.undoBtn = btn(bar, "undo-2", t.undo, () => this.undo());
    this.redoBtn = btn(bar, "redo-2", t.redo, () => this.redo());
    this.delBtn = btn(bar, "trash-2", t.remove, () => this.deleteSel());
    bar.createDiv({ cls: "ggi-tb-sep" });
    btn(bar, "zoom-out", `${t.zoomOut} (${Platform.isMacOS ? "⌘" : "Ctrl+"}-)`, () => this.zoomBy(1 / 1.5), "ggi-an-zoom-out");
    this.zoomLabel = bar.createEl("button", { cls: "ggi-an-zoom-pct", attr: { type: "button", "aria-label": t.zoomFit } });
    setTooltip(this.zoomLabel, `${t.zoomFit} (${Platform.isMacOS ? "⌘" : "Ctrl+"}0)`);
    this.zoomLabel.addEventListener("click", () => this.zoomFit());
    btn(bar, "zoom-in", `${t.zoomIn} (${Platform.isMacOS ? "⌘" : "Ctrl+"}+)`, () => this.zoomBy(1.5), "ggi-an-zoom-in");

    const stage = c.createDiv({ cls: "ggi-ed-stage" });
    this.wrap = stage.createDiv({ cls: "ggi-ed-wrap" });
    this.canvas = this.wrap.createEl("canvas", { cls: "ggi-ed-canvas ggi-an-canvas" });
    this.canvas.addEventListener("pointerdown", (e) => this.onDown(e));
    this.canvas.addEventListener("dblclick", (e) => this.onDbl(e));
    // 触控板双指捏合（带 ctrl 的滚轮）、⌘ / Ctrl + 滚轮：放大缩小；放大后普通滚轮挪画面
    stage.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });

    const foot = c.createDiv({ cls: "ggi-ed-foot" });
    foot.createDiv({ cls: "ggi-ed-size", text: t.annotHint });
    const cancel = foot.createEl("button", { text: t.cancel, attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    const save = foot.createEl("button", { cls: "mod-cta", text: t.save, attr: { type: "button" } });
    save.addEventListener("click", () => void this.save());

    this.modalEl.addEventListener("keydown", (e) => this.onKey(e), true);
    this.modalEl.addEventListener("keyup", (e) => {
      if (e.key === " ") {
        this.spaceDown = false;
        this.canvas.removeClass("is-panning");
      }
    }, true);
    window.addEventListener("resize", this.onResize);
    this.refreshBar();
    void this.load();
  }

  /** Esc：先收起文字框、再取消选中，都没有才关窗 */
  onEscapeKey(): void {
    if (this.palette) {
      this.closePalette();
      return;
    }
    if (this.textBox) {
      this.commitText(true);
      return;
    }
    if (this.sel >= 0) {
      this.sel = -1;
      this.refreshBar();
      this.render();
      return;
    }
    this.close();
  }

  onClose(): void {
    this.closePalette();
    window.removeEventListener("resize", this.onResize);
    this.contentEl.empty();
  }

  /** 测试用 */
  state(): { shapes: Shape[]; tool: Tool; sel: number; scale: number; ox: number; oy: number; fit: number; target: string | null; src: string | null; hi: number; n: number } {
    return { shapes: this.shapes, tool: this.tool, sel: this.sel, scale: this.scale, ox: this.ox, oy: this.oy, fit: this.fitScale, target: this.target?.path ?? null, src: this.srcFile?.path ?? null, hi: this.hi, n: this.history.length };
  }

  private async load(): Promise<void> {
    try {
      const bytes = new Uint8Array(await this.app.vault.readBinary(this.file));
      const meta = parseAnnot(readPngText(bytes, META_KEY));
      let src = this.file;
      if (meta) {
        const orig = this.app.vault.getAbstractFileByPath(meta.src);
        if (orig instanceof TFile) {
          src = orig;
          this.shapes = meta.shapes;
        } else new Notice(t.annotOrigMissing);
        this.target = this.file;
      }
      this.srcFile = src;
      this.base = await loadImage(this.app, src);
      this.W = this.base.naturalWidth;
      this.H = this.base.naturalHeight;
      this.history = [JSON.stringify(this.shapes)];
      this.hi = 0;
      this.layout();
      this.refreshBar();
    } catch (err) {
      console.error("[gogoga-image] annotate load failed", err);
      new Notice(t.loadFailed);
      this.close();
    }
  }

  /* ---------- 工具条 ---------- */

  private setTool(tool: Tool): void {
    this.commitText();
    this.tool = tool;
    if (tool !== "select") this.sel = -1;
    this.refreshBar();
    this.render();
  }

  private togglePalette(): void {
    if (this.palette) return this.closePalette();
    this.palette = openPalette(this.modalEl, this.customBtn, {
      current: this.prefs.color,
      recent: this.prefs.recent ?? [],
      text: { recent: t.paletteRecent, custom: t.paletteCustom },
      onPick: (c) => {
        this.closePalette();
        this.prefs.recent = pushRecent(this.prefs.recent ?? [], c);
        this.setColor(c.toLowerCase());
      },
      onClose: () => {
        this.palette = null;
        this.customBtn.removeClass("is-open");
      },
    });
    this.customBtn.addClass("is-open");
  }

  private closePalette(): void {
    this.palette?.close();
    this.palette = null;
    this.customBtn?.removeClass("is-open");
  }

  private setColor(c: string): void {
    this.prefs.color = c;
    this.savePrefs(this.prefs);
    const s = this.shapes[this.sel];
    if (s && s.t !== "mosaic") {
      this.shapes[this.sel] = { ...s, c };
      this.push();
    }
    if (this.textBox) this.textBox.style.color = c;
    this.refreshBar();
    this.render();
  }

  private setSize(i: number): void {
    this.prefs.size = i;
    this.savePrefs(this.prefs);
    const s = this.shapes[this.sel];
    if (s && s.t !== "mosaic") {
      this.shapes[this.sel] = s.t === "text" ? { ...s, fs: this.fontSize() } : { ...s, lw: this.lineWidth() };
      this.push();
    }
    this.refreshBar();
    this.render();
  }

  private refreshBar(): void {
    for (const [k, b] of this.toolBtns) b.toggleClass("is-active", k === this.tool);
    for (const [k, b] of this.colorBtns) b.toggleClass("is-active", k === this.prefs.color);
    // 自定义的颜色（不在七个里）：显示在自定义按钮上
    const custom = !this.colorBtns.has(this.prefs.color);
    this.customBtn.toggleClass("is-active", custom);
    this.customBtn.toggleClass("has-color", custom);
    if (custom) this.customBtn.style.setProperty("--c", this.prefs.color);
    else this.customBtn.style.removeProperty("--c");
    this.sizeBtns.forEach((b, i) => b.toggleClass("is-active", i === this.prefs.size));
    this.delBtn?.toggleClass("is-disabled", this.sel < 0);
    this.undoBtn?.toggleClass("is-disabled", this.hi <= 0);
    this.redoBtn?.toggleClass("is-disabled", this.hi >= this.history.length - 1);
    this.canvas?.setAttr("data-tool", this.tool);
  }

  private lineWidth(): number {
    return lineWidths(this.W, this.H)[this.prefs.size] ?? 4;
  }

  private fontSize(): number {
    return lineWidths(this.W, this.H)[0] * [7, 10, 14][this.prefs.size];
  }

  /* ---------- 历史 ---------- */

  private push(): void {
    const s = JSON.stringify(this.shapes);
    if (s === this.history[this.hi]) return;
    this.history = this.history.slice(0, this.hi + 1);
    this.history.push(s);
    this.hi = this.history.length - 1;
    this.refreshBar();
  }

  private undo(): void {
    this.commitText();
    if (this.hi <= 0) return;
    this.hi--;
    this.shapes = JSON.parse(this.history[this.hi]) as Shape[];
    this.sel = -1;
    this.refreshBar();
    this.render();
  }

  private redo(): void {
    if (this.hi >= this.history.length - 1) return;
    this.hi++;
    this.shapes = JSON.parse(this.history[this.hi]) as Shape[];
    this.sel = -1;
    this.refreshBar();
    this.render();
  }

  private deleteSel(): void {
    if (this.sel < 0) return;
    this.shapes.splice(this.sel, 1);
    this.sel = -1;
    this.push();
    this.render();
  }

  /* ---------- 画 ---------- */

  /** 画布能占的地方（舞台四周留 12px） */
  private room(): { w: number; h: number } {
    const stage = this.wrap.parentElement!;
    return { w: Math.max(50, stage.clientWidth - 24), h: Math.max(50, stage.clientHeight - 24) };
  }

  /** 最大放大：一个图片像素 8 个屏幕像素；图片本来就放得很大时不小于刚好装进窗口 */
  private maxScale(): number {
    return Math.max(8, this.fitScale);
  }

  /**
   * 窗口大小变了、或者刚打开：重算刚好装进窗口的比例。没放大过就跟着它；放大过的保持比例，
   * 只是比新的「装进窗口」还小时回到装进窗口
   */
  private layout(): void {
    if (!this.base) return;
    const { w, h } = this.room();
    this.fitScale = Math.min(w / this.W, h / this.H, 2);
    if (this.fitted || this.scale < this.fitScale) {
      this.scale = this.fitScale;
      this.fitted = true;
    }
    this.applyView();
  }

  /**
   * 画布大小 = 图片显示大小，但不超过窗口；放大后超出的部分靠 ox / oy 挪着看（只画看得见的这一块，大图放大也不会建超大的画布）
   */
  private applyView(): void {
    if (!this.base) return;
    const room = this.room();
    const iw = this.W * this.scale;
    const ih = this.H * this.scale;
    const dw = Math.round(Math.min(iw, room.w));
    const dh = Math.round(Math.min(ih, room.h));
    this.ox = Math.min(0, Math.max(dw - iw, this.ox));
    this.oy = Math.min(0, Math.max(dh - ih, this.oy));
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(dw * dpr);
    this.canvas.height = Math.round(dh * dpr);
    this.canvas.style.width = `${dw}px`;
    this.canvas.style.height = `${dh}px`;
    this.wrap.style.width = `${dw}px`;
    this.wrap.style.height = `${dh}px`;
    this.wrap.toggleClass("is-zoomed", !this.fitted);
    if (this.zoomLabel) this.zoomLabel.setText(`${Math.round(this.scale * 100)}%`);
    this.placeTextBox();
    this.render();
  }

  /* ---------- 放大缩小、挪画面 ---------- */

  /** 按比例放大缩小，(cx, cy) 是屏幕上不动的那一点；不给就是画布中间 */
  private zoomTo(next: number, cx?: number, cy?: number): void {
    if (!this.base) return;
    const s = Math.min(this.maxScale(), Math.max(this.fitScale, next));
    const r = this.canvas.getBoundingClientRect();
    const ax = cx ?? r.left + r.width / 2;
    const ay = cy ?? r.top + r.height / 2;
    const p = { x: (ax - r.left - this.ox) / this.scale, y: (ay - r.top - this.oy) / this.scale };
    this.placeAt(p, ax, ay, s);
  }

  /** 让图片上的 p 点落在屏幕的 (ax, ay)，比例换成 s */
  private placeAt(p: Pt, ax: number, ay: number, s: number): void {
    this.scale = s;
    this.fitted = Math.abs(s - this.fitScale) < 1e-6;
    // 新画布的大小和位置（舞台里居中）：先算出来，再定偏移
    const stage = this.wrap.parentElement!.getBoundingClientRect();
    const room = this.room();
    const dw = Math.round(Math.min(this.W * s, room.w));
    const dh = Math.round(Math.min(this.H * s, room.h));
    const left = stage.left + (stage.width - dw) / 2;
    const top = stage.top + (stage.height - dh) / 2;
    this.ox = ax - left - p.x * s;
    this.oy = ay - top - p.y * s;
    this.applyView();
  }

  private zoomBy(f: number, cx?: number, cy?: number): void {
    this.zoomTo(this.scale * f, cx, cy);
  }

  private zoomFit(): void {
    this.fitted = true;
    this.scale = this.fitScale;
    this.ox = 0;
    this.oy = 0;
    this.applyView();
  }

  private panBy(dx: number, dy: number): void {
    this.ox += dx;
    this.oy += dy;
    this.applyView();
  }

  private onWheel(e: WheelEvent): void {
    if (!this.base) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      // 触控板捏合给的 deltaY 小而密，鼠标滚轮一格大：都按指数换算，一格约 1.2 倍
      const d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      this.zoomBy(Math.exp(-Math.max(-100, Math.min(100, d)) * 0.0018), e.clientX, e.clientY);
      return;
    }
    if (this.fitted) return;
    e.preventDefault();
    const k = e.deltaMode === 1 ? 33 : 1;
    // Shift + 滚轮横着挪（鼠标没有横向滚轮）
    if (e.shiftKey && !e.deltaX) this.panBy(-e.deltaY * k, 0);
    else this.panBy(-e.deltaX * k, -e.deltaY * k);
  }

  /** 按住空格、按中键拖：挪画面 */
  private startPan(e: PointerEvent): void {
    const c = this.canvas;
    let x = e.clientX;
    let y = e.clientY;
    c.setPointerCapture(e.pointerId);
    c.addClass("is-grabbing");
    const move = (ev: PointerEvent): void => {
      this.panBy(ev.clientX - x, ev.clientY - y);
      x = ev.clientX;
      y = ev.clientY;
    };
    const up = (): void => {
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      c.removeEventListener("pointercancel", up);
      c.removeClass("is-grabbing");
    };
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
  }

  /** 手指：一根是画，第二根放上来就取消正在画的，改成两指缩放、挪画面 */
  private touchDown(e: PointerEvent): boolean {
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const c = this.canvas;
    if (this.touches.size === 1) {
      const end = (ev: PointerEvent): void => {
        if (!this.touches.has(ev.pointerId)) return;
        this.touches.delete(ev.pointerId);
        if (this.touches.size < 2) this.pinch = null;
        if (this.touches.size === 0) {
          c.removeEventListener("pointermove", mv);
          c.removeEventListener("pointerup", end);
          c.removeEventListener("pointercancel", end);
        }
      };
      const mv = (ev: PointerEvent): void => {
        if (!this.touches.has(ev.pointerId)) return;
        this.touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (this.pinch && this.touches.size >= 2) this.pinchMove();
      };
      c.addEventListener("pointermove", mv);
      c.addEventListener("pointerup", end);
      c.addEventListener("pointercancel", end);
      return false;
    }
    // 第二根手指：取消第一根正在画 / 拖的，开始捏合
    this.gesture?.cancel();
    this.gesture = null;
    c.setPointerCapture(e.pointerId);
    const [a, b] = [...this.touches.values()];
    const r = this.canvas.getBoundingClientRect();
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    this.pinch = { d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), s0: this.scale, p: { x: (mx - r.left - this.ox) / this.scale, y: (my - r.top - this.oy) / this.scale } };
    return true;
  }

  private pinchMove(): void {
    const pin = this.pinch;
    if (!pin) return;
    const [a, b] = [...this.touches.values()];
    const d = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
    const s = Math.min(this.maxScale(), Math.max(this.fitScale, (pin.s0 * d) / pin.d0));
    this.placeAt(pin.p, (a.x + b.x) / 2, (a.y + b.y) / 2, s);
  }

  private readonly measure = (s: TextShape): { w: number; h: number } => {
    const ctx = this.canvas.getContext("2d")!;
    ctx.save();
    ctx.font = TEXT_FONT(s.fs);
    const lines = s.s.split("\n");
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
    ctx.restore();
    return { w, h: lines.length * s.fs * 1.3 };
  };

  private render(): void {
    if (!this.base) return;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.scale * dpr, 0, 0, this.scale * dpr, this.ox * dpr, this.oy * dpr);
    const editing = this.textBox ? Number(this.textBox.dataset.idx ?? -1) : -1;
    const list = this.shapes.filter((_, i) => i !== editing);
    drawAll(ctx, this.draft ? [...list, this.draft] : list, this.base, this.W, this.H);
    const s = this.shapes[this.sel];
    if (s && editing !== this.sel) {
      const b = bbox(s, this.measure);
      const pad = 6 / this.scale;
      ctx.save();
      ctx.setLineDash([5 / this.scale, 4 / this.scale]);
      ctx.lineWidth = 1.5 / this.scale;
      ctx.strokeStyle = "#2f80ed";
      ctx.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
      ctx.restore();
    }
  }

  private toImg(e: MouseEvent): Pt {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - this.ox) / this.scale, y: (e.clientY - r.top - this.oy) / this.scale };
  }

  private onDown(e: PointerEvent): void {
    if (!this.base) return;
    if (e.pointerType === "touch" && this.touchDown(e)) {
      e.preventDefault();
      return;
    }
    if (this.pinch) return;
    // 中键、按住空格：挪画面
    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      e.preventDefault();
      if (!this.fitted) this.startPan(e);
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    if (this.textBox) {
      this.commitText();
      if (this.tool === "text") return;
    }
    const p = this.toImg(e);
    const tol = 8 / this.scale;
    const c = this.canvas;
    c.setPointerCapture(e.pointerId);
    let move: (q: Pt) => void = () => undefined;
    let up: () => void = () => undefined;
    if (this.tool === "select") {
      const hit = hitTest(this.shapes, p, tol, this.measure);
      this.sel = hit;
      this.refreshBar();
      this.render();
      if (hit < 0) return;
      const orig = this.shapes[hit];
      let moved = false;
      move = (q) => {
        moved = true;
        this.shapes[hit] = translate(orig, q.x - p.x, q.y - p.y);
        this.render();
      };
      up = () => {
        if (moved) this.push();
      };
    } else if (this.tool === "text") {
      const hit = hitTest(this.shapes, p, tol, this.measure);
      if (hit >= 0 && this.shapes[hit].t === "text") this.editText(hit);
      else this.newText(p);
      return;
    } else if (this.tool === "rect" || this.tool === "mosaic") {
      const kind = this.tool;
      move = (q) => {
        this.draft =
          kind === "rect"
            ? { t: "rect", x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y, c: this.prefs.color, lw: this.lineWidth() }
            : { t: "mosaic", x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y, cell: mosaicCell(this.W, this.H) };
        this.render();
      };
      up = () => {
        const d = this.draft as Extract<Shape, { t: "rect" | "mosaic" }> | null;
        if (d && Math.abs(d.w) * this.scale > 3 && Math.abs(d.h) * this.scale > 3) this.add(normRect(d));
      };
    } else if (this.tool === "arrow") {
      move = (q) => {
        this.draft = { t: "arrow", a: p, b: q, c: this.prefs.color, lw: this.lineWidth() };
        this.render();
      };
      up = () => {
        const d = this.draft as Extract<Shape, { t: "arrow" }> | null;
        if (d && Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) * this.scale > 4) this.add(d);
      };
    } else if (this.tool === "pen") {
      let pts: Pt[] = [p];
      this.draft = { t: "pen", pts, c: this.prefs.color, lw: this.lineWidth() };
      this.render();
      move = (q) => {
        pts = addPoint(pts, q, 1.5 / this.scale);
        this.draft = { t: "pen", pts, c: this.prefs.color, lw: this.lineWidth() };
        this.render();
      };
      up = () => {
        if (this.draft) this.add(this.draft);
      };
    }
    const id = e.pointerId;
    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId === id) move(this.toImg(ev));
    };
    const off = (): void => {
      c.removeEventListener("pointermove", onMove);
      c.removeEventListener("pointerup", onUp);
      c.removeEventListener("pointercancel", onUp);
      if (this.gesture === g) this.gesture = null;
    };
    const onUp = (ev: PointerEvent): void => {
      if (ev.pointerId !== id) return;
      off();
      up();
      this.draft = null;
      this.render();
    };
    // 第二根手指放上来：这一笔不算，挪了的标注放回原处
    const g = {
      cancel: (): void => {
        off();
        this.draft = null;
        this.shapes = JSON.parse(this.history[this.hi]) as Shape[];
        this.render();
      },
    };
    this.gesture = g;
    c.addEventListener("pointermove", onMove);
    c.addEventListener("pointerup", onUp);
    c.addEventListener("pointercancel", onUp);
  }

  private add(s: Shape): void {
    this.shapes.push(s);
    this.sel = this.shapes.length - 1;
    this.draft = null;
    this.push();
    this.render();
  }

  private onDbl(e: MouseEvent): void {
    if (this.tool !== "select") return;
    const hit = hitTest(this.shapes, this.toImg(e), 8 / this.scale, this.measure);
    if (hit >= 0 && this.shapes[hit].t === "text") this.editText(hit);
  }

  /* ---------- 文字 ---------- */

  private newText(p: Pt): void {
    this.openTextBox({ t: "text", x: p.x, y: p.y, s: "", c: this.prefs.color, fs: this.fontSize() }, -1);
  }

  private editText(i: number): void {
    this.sel = i;
    this.openTextBox(this.shapes[i] as TextShape, i);
  }

  private openTextBox(s: TextShape, idx: number): void {
    this.commitText();
    const ta = this.wrap.createEl("textarea", { cls: "ggi-an-text", attr: { rows: "1", "data-idx": String(idx) } });
    ta.value = s.s;
    ta.style.color = s.c;
    ta.dataset.x = String(s.x);
    ta.dataset.y = String(s.y);
    ta.dataset.fs = String(s.fs);
    this.textBox = ta;
    this.placeTextBox();
    const fit = (): void => {
      // 先量自然大小（量的时候宽高放开），再定下来
      ta.addClass("is-measuring");
      const h = ta.scrollHeight;
      const w = ta.scrollWidth;
      ta.removeClass("is-measuring");
      ta.setCssProps({ height: `${h}px`, width: `${Math.max(40, w + 8)}px` });
    };
    this.fitText = fit;
    ta.addEventListener("input", fit);
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        this.commitText();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.commitText(true);
      }
    });
    ta.addEventListener("blur", () => window.setTimeout(() => this.commitText(), 0));
    this.render();
    fit();
    window.setTimeout(() => ta.focus(), 0);
  }

  private fitText: (() => void) | null = null;

  /** 文字框跟着放大缩小、挪画面走 */
  private placeTextBox(): void {
    const ta = this.textBox;
    if (!ta) return;
    ta.style.left = `${this.ox + Number(ta.dataset.x) * this.scale}px`;
    ta.style.top = `${this.oy + Number(ta.dataset.y) * this.scale}px`;
    ta.style.fontSize = `${Number(ta.dataset.fs) * this.scale}px`;
    this.fitText?.();
  }

  /** 收起文字输入框：写进标注（空的删掉）；cancel 时不改 */
  private commitText(cancel = false): void {
    const ta = this.textBox;
    if (!ta) return;
    this.textBox = null;
    this.fitText = null;
    const idx = Number(ta.dataset.idx);
    const v = ta.value.replace(/\s+$/, "");
    ta.remove();
    if (!cancel) {
      if (idx >= 0) {
        const old = this.shapes[idx] as TextShape;
        if (!v) {
          this.shapes.splice(idx, 1);
          this.sel = -1;
        } else this.shapes[idx] = { ...old, s: v };
        this.push();
      } else if (v) {
        this.add({ t: "text", x: Number(ta.dataset.x), y: Number(ta.dataset.y), s: v, c: this.prefs.color, fs: Number(ta.dataset.fs) });
        return;
      }
    }
    this.render();
  }

  /* ---------- 键盘 ---------- */

  private onKey(e: KeyboardEvent): void {
    if ((e.target as HTMLElement).closest("textarea, input")) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (e.key === " ") {
      e.preventDefault();
      if (!this.spaceDown) {
        this.spaceDown = true;
        if (!this.fitted) this.canvas.addClass("is-panning");
      }
      return;
    }
    // 放大缩小：⌘ / Ctrl 加 + - 0（不按 ⌘ 也行）
    if (!e.altKey && (k === "=" || k === "+" || e.code === "NumpadAdd")) {
      e.preventDefault();
      e.stopPropagation();
      this.zoomBy(1.5);
      return;
    }
    if (!e.altKey && (k === "-" || k === "_" || e.code === "NumpadSubtract")) {
      e.preventDefault();
      e.stopPropagation();
      this.zoomBy(1 / 1.5);
      return;
    }
    if (!e.altKey && k === "0") {
      e.preventDefault();
      e.stopPropagation();
      this.zoomFit();
      return;
    }
    if (mod && k === "z") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if (mod && k === "y") {
      e.preventDefault();
      e.stopPropagation();
      this.redo();
    } else if ((e.key === "Delete" || e.key === "Backspace") && this.sel >= 0) {
      e.preventDefault();
      e.stopPropagation();
      this.deleteSel();
    } else if (e.key === "Enter" && mod) {
      e.preventDefault();
      void this.save();
    } else if (!mod && !e.altKey) {
      const tool = TOOLS.find((x) => x[3] === k);
      if (tool) {
        e.preventDefault();
        this.setTool(tool[0]);
      }
    }
  }

  /* ---------- 保存 ---------- */

  private async save(): Promise<void> {
    this.commitText();
    if (!this.base || !this.srcFile || this.saving) return;
    if (!this.target && this.shapes.length === 0) return this.close();
    // 标注过的图把标注全删了（#10）：用到它的链接改回原图，标注图进回收站（按 Obsidian 的删除设置），不再留一张和原图一样的副本
    if (this.target && this.shapes.length === 0 && this.srcFile !== this.target) {
      this.saving = true;
      const gone = this.target;
      try {
        await mergeImage(this.app, gone, this.srcFile);
        this.close();
        new Notice(t.annotCleared(gone.name, this.srcFile.name));
      } catch (err) {
        console.error("[gogoga-image] annotate clear failed", err);
        new Notice(t.saveFailed);
        this.saving = false;
      }
      return;
    }
    this.saving = true;
    try {
      const out = createEl("canvas");
      out.width = this.W;
      out.height = this.H;
      const ctx = out.getContext("2d")!;
      drawAll(ctx, this.shapes, this.base, this.W, this.H);
      const meta: AnnotData = { v: 1, src: this.srcFile.path, w: this.W, h: this.H, shapes: this.shapes };
      const bytes = writePngText(await canvasBytes(out, "image/png"), META_KEY, JSON.stringify(meta));
      let f: TFile;
      const created = !this.target;
      if (this.target) {
        // 覆盖已有的标注图：和裁剪一样，原来的存一份（能 ⌘Z、右键恢复），另一份进回收站
        f = this.target;
        const tf = f;
        await overwriteKeepingTrash(this.app, tf, bytes, (old) => putBackup(tf, old));
      } else {
        const path = freePath(this.app, folderOf(this.srcFile.path), `${this.srcFile.basename}-${t.annotSuffix}`, "png");
        f = await this.app.vault.createBinary(path, toBuffer(bytes));
      }
      this.close();
      this.onSaved(f, created);
    } catch (err) {
      console.error("[gogoga-image] annotate save failed", err);
      new Notice(t.saveFailed);
      this.saving = false;
    }
  }
}
