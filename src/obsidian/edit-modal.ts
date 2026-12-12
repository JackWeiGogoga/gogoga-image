/**
 * 裁剪、旋转、翻转：自由框选或锁比例；保存时覆盖原图，原图进回收站。
 * 翻转按「屏幕上看到的」左右、上下翻；转过之后再翻也一样直观。
 */

import { type App, Modal, Notice, Platform, setIcon, setTooltip, type TFile } from "obsidian";
import { fitRatio, flipRectH, flipRectV, type Handle, moveRect, type Rect, resizeRect, rotateRectCCW, rotateRectCW, round, turnedSize, type Xform } from "../core/crop";
import { type Recolor, recolorPixels } from "../core/convert";
import { t } from "../i18n";
import { canvasBytes, loadImage, mimeOf, overwriteKeepingTrash } from "./files";
import { putBackup } from "./backups";
import { restoreByHand } from "./edit-history";

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

interface Snap {
  xf: Xform;
  crop: Rect;
  ratio: number | null;
  ratioKey: string;
}

/** 按变换把原图画到 ctx：先转、再按屏幕方向翻 */
function paintXform(ctx: CanvasRenderingContext2D, img: CanvasImageSource, W: number, H: number, xf: Xform): void {
  const T = turnedSize(W, H, xf.rot);
  ctx.translate(T.w / 2, T.h / 2);
  ctx.scale(xf.flipH ? -1 : 1, xf.flipV ? -1 : 1);
  ctx.rotate((xf.rot * Math.PI) / 2);
  ctx.drawImage(img, -W / 2, -H / 2, W, H);
}

export class EditModal extends Modal {
  private img: HTMLImageElement | null = null;
  private xf: Xform = { rot: 0, flipH: false, flipV: false };
  private crop: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private ratio: number | null = null;
  private ratioKey = "free";
  private scale = 1;
  private canvas!: HTMLCanvasElement;
  private wrap!: HTMLElement;
  private box!: HTMLElement;
  private sizeEl!: HTMLElement;
  private wIn!: HTMLInputElement;
  private hIn!: HTMLInputElement;
  private ratioBtns = new Map<string, HTMLElement>();
  private saving = false;
  private past: Snap[] = [];
  private future: Snap[] = [];
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private readonly onResize = (): void => this.layout();

  constructor(
    app: App,
    readonly file: TFile,
    readonly onDone?: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-editor");
    if (Platform.isMobile) this.modalEl.addClass("is-phone");
    this.titleEl.setText(t.editImage);
    const c = this.contentEl;
    c.empty();
    const bar = c.createDiv({ cls: "ggi-ed-bar" });
    const ratios: [string, string, number | "orig" | null][] = [
      ["free", t.ratioFree, null],
      ["orig", t.ratioOrig, "orig"],
      ["1:1", "1:1", 1],
      ["4:3", "4:3", 4 / 3],
      ["3:4", "3:4", 3 / 4],
      ["16:9", "16:9", 16 / 9],
    ];
    const group = bar.createDiv({ cls: "ggi-ed-group" });
    for (const [key, label, r] of ratios) {
      const b = group.createEl("button", { cls: "ggi-ed-ratio", text: label, attr: { type: "button", "data-ratio": key } });
      b.addEventListener("click", () => this.setRatio(key, r));
      this.ratioBtns.set(key, b);
    }
    bar.createDiv({ cls: "ggi-tb-sep" });
    const tool = (icon: string, label: string, run: () => void): HTMLButtonElement => {
      const b = bar.createEl("button", { cls: "clickable-icon ggi-ed-btn", attr: { type: "button", "aria-label": label } });
      setIcon(b, icon);
      setTooltip(b, label);
      b.addEventListener("click", run);
      return b;
    };
    tool("rotate-ccw", t.rotateLeft, () => this.rotate(-1));
    tool("rotate-cw", t.rotateRight, () => this.rotate(1));
    tool("flip-horizontal-2", t.flipH, () => this.flip("h"));
    tool("flip-vertical-2", t.flipV, () => this.flip("v"));
    bar.createDiv({ cls: "ggi-tb-sep" });
    this.undoBtn = tool("undo-2", t.undo, () => this.undo());
    this.redoBtn = tool("redo-2", t.redo, () => this.redo());
    tool("refresh-ccw", t.reset, () => {
      this.commit();
      this.reset();
    });

    const stage = c.createDiv({ cls: "ggi-ed-stage" });
    this.wrap = stage.createDiv({ cls: "ggi-ed-wrap" });
    this.canvas = this.wrap.createEl("canvas", { cls: "ggi-ed-canvas" });
    this.box = this.wrap.createDiv({ cls: "ggi-crop" });
    for (const h of HANDLES) this.box.createDiv({ cls: `ggi-crop-h is-${h}`, attr: { "data-h": h } });
    this.box.addEventListener("pointerdown", (e) => this.onDown(e));

    const foot = c.createDiv({ cls: "ggi-ed-foot" });
    // 裁剪框的宽高可以直接输入（B 站 全国學霸代表）
    this.sizeEl = foot.createDiv({ cls: "ggi-ed-size" });
    const num = (label: string, dim: "w" | "h"): HTMLInputElement => {
      const el = this.sizeEl.createEl("input", { cls: "ggi-ed-num", attr: { type: "number", min: "1", step: "1", "aria-label": label } });
      setTooltip(el, label);
      el.addEventListener("change", () => this.typeSize(dim, el));
      // 点进去就全选：直接输入新数字替换。点击时松开鼠标会把光标放到点的位置、取消全选：刚拿到焦点的那次松开不放光标
      let fresh = false;
      el.addEventListener("focus", () => {
        fresh = true;
        el.select();
      });
      el.addEventListener("mouseup", (e) => {
        if (!fresh) return;
        fresh = false;
        e.preventDefault();
      });
      el.addEventListener("blur", () => (fresh = false));
      el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        this.typeSize(dim, el);
        el.select();
      });
      return el;
    };
    this.wIn = num(t.cropWidth, "w");
    this.sizeEl.createSpan({ cls: "ggi-ed-x", text: "×" });
    this.hIn = num(t.cropHeight, "h");
    const cancel = foot.createEl("button", { text: t.cancel, attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    const save = foot.createEl("button", { cls: "mod-cta", text: t.save, attr: { type: "button" } });
    save.addEventListener("click", () => void this.save());
    const key = (mods: ("Mod" | "Shift")[], k: string, run: () => void): void => {
      this.scope.register(mods, k, (e) => {
        e.preventDefault();
        run();
        return false;
      });
    };
    key(["Mod"], "z", () => this.undo());
    key(["Mod", "Shift"], "z", () => this.redo());
    key(["Mod"], "y", () => this.redo());
    this.scope.register([], "Enter", (e) => {
      // 在宽高框里按回车：只用这个数，不保存
      if (e.target instanceof HTMLInputElement && e.target.hasClass("ggi-ed-num")) return true;
      e.preventDefault();
      void this.save();
      return false;
    });

    this.markRatio();
    window.addEventListener("resize", this.onResize);
    loadImage(this.app, this.file).then(
      (img) => {
        this.img = img;
        this.reset();
        this.past = [];
        this.future = [];
        this.markHistory();
      },
      () => {
        new Notice(t.loadFailed);
        this.close();
      },
    );
  }

  onClose(): void {
    window.removeEventListener("resize", this.onResize);
    this.contentEl.empty();
  }

  /** 测试用：当前状态 */
  state(): { xf: Xform; crop: Rect; ratio: string; scale: number; undo: number; redo: number } {
    return { xf: { ...this.xf }, crop: { ...this.crop }, ratio: this.ratioKey, scale: this.scale, undo: this.past.length, redo: this.future.length };
  }

  private snap(): Snap {
    return { xf: { ...this.xf }, crop: { ...this.crop }, ratio: this.ratio, ratioKey: this.ratioKey };
  }

  private same(a: Snap, b: Snap): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  /** 改动之前调用：记一步 */
  private commit(): void {
    if (!this.img) return;
    this.past.push(this.snap());
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.markHistory();
  }

  private apply(s: Snap): void {
    this.xf = { ...s.xf };
    this.crop = { ...s.crop };
    this.ratio = s.ratio;
    this.ratioKey = s.ratioKey;
    this.markRatio();
    this.layout();
    this.markHistory();
  }

  private undo(): void {
    const s = this.past.pop();
    if (!s) return;
    this.future.push(this.snap());
    this.apply(s);
  }

  private redo(): void {
    const s = this.future.pop();
    if (!s) return;
    this.past.push(this.snap());
    this.apply(s);
  }

  private markHistory(): void {
    if (!this.undoBtn) return;
    this.undoBtn.disabled = this.past.length === 0;
    this.redoBtn.disabled = this.future.length === 0;
  }

  private dims(): { W: number; H: number; T: { w: number; h: number } } {
    const W = this.img?.naturalWidth ?? 1;
    const H = this.img?.naturalHeight ?? 1;
    return { W, H, T: turnedSize(W, H, this.xf.rot) };
  }

  private reset(): void {
    if (!this.img) return;
    this.xf = { rot: 0, flipH: false, flipV: false };
    const { T } = this.dims();
    this.crop = { x: 0, y: 0, w: T.w, h: T.h };
    this.ratio = null;
    this.ratioKey = "free";
    this.markRatio();
    this.layout();
  }

  private setRatio(key: string, r: number | "orig" | null): void {
    if (!this.img) return;
    this.commit();
    const { W, H, T } = this.dims();
    this.ratioKey = key;
    this.ratio = r === "orig" ? (this.xf.rot % 2 ? H / W : W / H) : r;
    if (this.ratio) this.crop = fitRatio(T.w, T.h, this.ratio);
    this.markRatio();
    this.layout();
  }

  private markRatio(): void {
    for (const [k, b] of this.ratioBtns) b.toggleClass("is-active", k === this.ratioKey);
  }

  private rotate(dir: 1 | -1): void {
    if (!this.img) return;
    this.commit();
    const { T } = this.dims();
    this.crop = dir > 0 ? rotateRectCW(this.crop, T.w, T.h) : rotateRectCCW(this.crop, T.w, T.h);
    // 图已经单向翻过时，屏幕上的顺时针等于原图的逆时针
    const step = this.xf.flipH !== this.xf.flipV ? -dir : dir;
    this.xf.rot = (((this.xf.rot + step) % 4) + 4) % 4 as Xform["rot"];
    if (this.ratio) this.ratio = 1 / this.ratio;
    this.layout();
  }

  private flip(axis: "h" | "v"): void {
    if (!this.img) return;
    this.commit();
    const { T } = this.dims();
    if (axis === "h") {
      this.xf.flipH = !this.xf.flipH;
      this.crop = flipRectH(this.crop, T.w);
    } else {
      this.xf.flipV = !this.xf.flipV;
      this.crop = flipRectV(this.crop, T.h);
    }
    this.layout();
  }

  /** 按舞台大小重画预览、放裁剪框 */
  private layout(): void {
    if (!this.img) return;
    const stage = this.wrap.parentElement!;
    const { W, H, T } = this.dims();
    const sw = Math.max(50, stage.clientWidth - 32);
    const sh = Math.max(50, stage.clientHeight - 32);
    this.scale = Math.min(sw / T.w, sh / T.h, 2);
    const dw = Math.round(T.w * this.scale);
    const dh = Math.round(T.h * this.scale);
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(dw * dpr);
    this.canvas.height = Math.round(dh * dpr);
    this.canvas.style.width = `${dw}px`;
    this.canvas.style.height = `${dh}px`;
    this.wrap.style.width = `${dw}px`;
    this.wrap.style.height = `${dh}px`;
    const ctx = this.canvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(this.scale * dpr, 0, 0, this.scale * dpr, 0, 0);
      ctx.imageSmoothingQuality = "high";
      paintXform(ctx, this.img, W, H, this.xf);
    }
    this.placeBox();
  }

  private placeBox(): void {
    const s = this.scale;
    const r = this.crop;
    this.box.style.left = `${r.x * s}px`;
    this.box.style.top = `${r.y * s}px`;
    this.box.style.width = `${r.w * s}px`;
    this.box.style.height = `${r.h * s}px`;
    const c = round(r);
    const doc = this.sizeEl.ownerDocument;
    if (doc.activeElement !== this.wIn) this.wIn.value = String(c.w);
    if (doc.activeElement !== this.hIn) this.hIn.value = String(c.h);
  }

  /** 输入了裁剪框的宽或高：左上角不动，超出图片就往回挪；锁了比例时另一边跟着算；记一步撤销 */
  private typeSize(dim: "w" | "h", el: HTMLInputElement): void {
    if (!this.img) return;
    const { T } = this.dims();
    const v = Math.round(Number(el.value));
    if (!Number.isFinite(v) || v < 1) {
      this.placeBox();
      return;
    }
    const before = this.snap();
    let w = dim === "w" ? v : this.crop.w;
    let h = dim === "h" ? v : this.crop.h;
    if (this.ratio) {
      if (dim === "w") h = w / this.ratio;
      else w = h * this.ratio;
    }
    // 放不下：按比例（或各自）缩到图片以内
    const k = Math.min(1, T.w / w, T.h / h);
    if (this.ratio) {
      w *= k;
      h *= k;
    } else {
      w = Math.min(w, T.w);
      h = Math.min(h, T.h);
    }
    const x = Math.min(this.crop.x, T.w - w);
    const y = Math.min(this.crop.y, T.h - h);
    this.crop = { x: Math.max(0, x), y: Math.max(0, y), w, h };
    el.value = String(Math.round(dim === "w" ? w : h));
    this.placeBox();
    if (!this.same(before, this.snap())) {
      this.past.push(before);
      this.future = [];
      this.markHistory();
    }
  }

  private onDown(e: PointerEvent): void {
    if (!this.img || e.button !== 0) return;
    e.preventDefault();
    const target = e.target as HTMLElement;
    const hd = target.dataset.h as Handle | undefined;
    const start = { ...this.crop };
    const before = this.snap();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const { T } = this.dims();
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent): void => {
      const dx = (ev.clientX - x0) / this.scale;
      const dy = (ev.clientY - y0) / this.scale;
      this.crop = hd ? resizeRect(start, hd, dx, dy, T.w, T.h, this.ratio) : moveRect(start, dx, dy, T.w, T.h);
      this.placeBox();
    };
    const up = (): void => {
      // 拖完才记一步（没动就不记）
      if (!this.same(before, this.snap())) {
        this.past.push(before);
        this.future = [];
        this.markHistory();
      }
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  private async save(): Promise<void> {
    if (!this.img || this.saving) return;
    const { W, H, T } = this.dims();
    const c = round(this.crop);
    const same = this.xf.rot === 0 && !this.xf.flipH && !this.xf.flipV && c.x <= 0 && c.y <= 0 && c.w >= T.w && c.h >= T.h;
    if (same) return this.close();
    this.saving = true;
    try {
      const out = createEl("canvas");
      out.width = Math.max(1, c.w);
      out.height = Math.max(1, c.h);
      const ctx = out.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.translate(-c.x, -c.y);
      paintXform(ctx, this.img, W, H, this.xf);
      const bytes = await canvasBytes(out, mimeOf(this.file.extension));
      await overwriteKeepingTrash(this.app, this.file, bytes, (old) => putBackup(this.file, old));
      this.close();
      this.onDone?.();
      savedNotice(this.file);
    } catch (err) {
      console.error("[gogoga-image] save failed", err);
      new Notice(t.saveFailed);
      this.saving = false;
    }
  }
}

/** 右键直接转 90°：不进编辑窗，和编辑窗保存一样留备份、原图进回收站 */
export async function quickRotate(app: App, f: TFile, dir: 1 | -1): Promise<boolean> {
  try {
    const img = await loadImage(app, f);
    const W = img.naturalWidth;
    const H = img.naturalHeight;
    const xf: Xform = { rot: dir > 0 ? 1 : 3, flipH: false, flipV: false };
    const T = turnedSize(W, H, xf.rot);
    const out = createEl("canvas");
    out.width = T.w;
    out.height = T.h;
    const ctx = out.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    paintXform(ctx, img, W, H, xf);
    const bytes = await canvasBytes(out, mimeOf(f.extension));
    await overwriteKeepingTrash(app, f, bytes, (old) => putBackup(f, old));
    return true;
  } catch (err) {
    console.error("[gogoga-image] rotate failed", err);
    new Notice(t.saveFailed);
    return false;
  }
}

/**
 * 反色：黑底变白底、白字变黑字（群友：墨水屏上黑底图片看着费劲）；转灰度（B 站 鸢鸢本本 2026-12-12）。透明的地方不动。
 * 和旋转一样直接改文件，改前留备份，菜单里能「恢复编辑前的版本」
 */
export async function quickRecolor(app: App, f: TFile, kind: Exclude<Recolor, "off">): Promise<boolean> {
  try {
    const img = await loadImage(app, f);
    const out = createEl("canvas");
    out.width = img.naturalWidth;
    out.height = img.naturalHeight;
    const ctx = out.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, out.width, out.height);
    recolorPixels(data.data, kind);
    ctx.putImageData(data, 0, 0);
    const bytes = await canvasBytes(out, mimeOf(f.extension));
    await overwriteKeepingTrash(app, f, bytes, (old) => putBackup(f, old));
    return true;
  } catch (err) {
    console.error("[gogoga-image] recolor failed", kind, err);
    new Notice(t.saveFailed);
    return false;
  }
}

export const quickInvert = (app: App, f: TFile): Promise<boolean> => quickRecolor(app, f, "invert");
export const quickGray = (app: App, f: TFile): Promise<boolean> => quickRecolor(app, f, "gray");

/** 保存后几秒内能一键撤回；之后在右键菜单「恢复编辑前的版本」 */
export function savedNotice(f: TFile): Notice {
  const frag = createFragment();
  const box = frag.createDiv({ cls: "ggi-saved" });
  box.createSpan({ text: t.editSaved });
  const btn = box.createEl("button", { cls: "mod-cta ggi-saved-undo", text: t.undo, attr: { type: "button" } });
  const n = new Notice(frag, 8000);
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    n.hide();
    void restoreByHand(f).then((ok) => new Notice(ok ? t.restored : t.restoreFailed));
  });
  return n;
}
