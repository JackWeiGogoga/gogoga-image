/**
 * 透视校正：把拍斜的幻灯片、白板、纸拉正。在图上拖四个角对准要拉正的那块，保存时拉成正的矩形。
 * 保存同编辑：覆盖原图，原图进回收站，编辑前的版本留一份（右键能恢复、笔记里 ⌘Z 能撤回）。
 */

import { type App, Modal, Notice, Platform, type TFile } from "obsidian";
import { defaultQuad, outputSize, type Quad, validQuad, warp } from "../core/perspective";
import { t } from "../i18n";
import { putBackup } from "./backups";
import { encode } from "./convert";
import { savedNotice } from "./edit-modal";
import { loadImage, mimeOf, overwriteKeepingTrash } from "./files";

const SVG = "http://www.w3.org/2000/svg";

export class PerspectiveModal extends Modal {
  private img: HTMLImageElement | null = null;
  private quad: Quad = defaultQuad(1, 1);
  private scale = 1;
  private stage!: HTMLElement;
  private wrap!: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private poly!: SVGPolygonElement;
  private svg!: SVGSVGElement;
  private handles: HTMLElement[] = [];
  private sizeEl!: HTMLElement;
  private saveBtn!: HTMLButtonElement;
  private saving = false;
  private readonly onResize = (): void => this.layout();

  constructor(
    app: App,
    readonly file: TFile,
    readonly onDone?: () => void,
  ) {
    super(app);
  }

  /** 测试用 */
  state(): { quad: Quad; scale: number; out: { w: number; h: number }; valid: boolean } {
    return { quad: this.quad.map((p) => ({ ...p })) as Quad, scale: this.scale, out: outputSize(this.quad), valid: validQuad(this.quad) };
  }

  /** 测试用：直接设四个点（原图像素） */
  setQuad(q: Quad): void {
    this.quad = q.map((p) => ({ ...p })) as Quad;
    this.place();
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-editor", "ggi-persp");
    if (Platform.isMobile) this.modalEl.addClass("is-phone");
    this.titleEl.setText(t.perspective);
    const c = this.contentEl;
    c.createDiv({ cls: "ggi-persp-hint", text: t.perspectiveHint });
    this.stage = c.createDiv({ cls: "ggi-ed-stage" });
    this.wrap = this.stage.createDiv({ cls: "ggi-ed-wrap" });
    this.canvas = this.wrap.createEl("canvas", { cls: "ggi-ed-canvas" });
    this.svg = activeDocument.createElementNS(SVG, "svg");
    this.svg.addClass("ggi-persp-svg");
    this.poly = activeDocument.createElementNS(SVG, "polygon");
    this.svg.appendChild(this.poly);
    this.wrap.appendChild(this.svg);
    for (let i = 0; i < 4; i++) {
      const h = this.wrap.createDiv({ cls: "ggi-persp-h", attr: { "data-i": String(i) } });
      h.addEventListener("pointerdown", (e) => this.drag(e, i));
      this.handles.push(h);
    }
    const foot = c.createDiv({ cls: "ggi-ed-foot" });
    this.sizeEl = foot.createDiv({ cls: "ggi-ed-size" });
    const reset = foot.createEl("button", { text: t.reset, attr: { type: "button" } });
    reset.addEventListener("click", () => {
      if (!this.img) return;
      this.quad = defaultQuad(this.img.naturalWidth, this.img.naturalHeight);
      this.place();
    });
    foot.createEl("button", { text: t.cancel, attr: { type: "button" } }).addEventListener("click", () => this.close());
    this.saveBtn = foot.createEl("button", { cls: "mod-cta", text: t.save, attr: { type: "button" } });
    this.saveBtn.addEventListener("click", () => void this.save());
    this.scope.register([], "Enter", (e) => {
      e.preventDefault();
      void this.save();
      return false;
    });
    window.addEventListener("resize", this.onResize);
    loadImage(this.app, this.file).then(
      (img) => {
        this.img = img;
        this.quad = defaultQuad(img.naturalWidth, img.naturalHeight);
        this.layout();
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

  private layout(): void {
    if (!this.img) return;
    const W = this.img.naturalWidth;
    const H = this.img.naturalHeight;
    const sw = Math.max(50, this.stage.clientWidth - 32);
    const sh = Math.max(50, this.stage.clientHeight - 32);
    this.scale = Math.min(sw / W, sh / H, 2);
    const dw = Math.round(W * this.scale);
    const dh = Math.round(H * this.scale);
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(dw * dpr);
    this.canvas.height = Math.round(dh * dpr);
    this.canvas.style.width = `${dw}px`;
    this.canvas.style.height = `${dh}px`;
    this.wrap.style.width = `${dw}px`;
    this.wrap.style.height = `${dh}px`;
    this.svg.setAttribute("viewBox", `0 0 ${dw} ${dh}`);
    this.svg.setAttribute("width", String(dw));
    this.svg.setAttribute("height", String(dh));
    const ctx = this.canvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(this.scale * dpr, 0, 0, this.scale * dpr, 0, 0);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(this.img, 0, 0);
    }
    this.place();
  }

  private place(): void {
    const s = this.scale;
    this.poly.setAttribute("points", this.quad.map((p) => `${p.x * s},${p.y * s}`).join(" "));
    this.quad.forEach((p, i) => {
      this.handles[i].style.left = `${p.x * s}px`;
      this.handles[i].style.top = `${p.y * s}px`;
    });
    const ok = validQuad(this.quad);
    this.wrap.toggleClass("is-invalid", !ok);
    if (this.saveBtn) this.saveBtn.disabled = !ok;
    const o = outputSize(this.quad);
    this.sizeEl?.setText(ok ? `${o.w} × ${o.h}` : t.perspectiveInvalid);
  }

  private drag(e: PointerEvent, i: number): void {
    if (!this.img || e.button !== 0) return;
    e.preventDefault();
    const h = this.handles[i];
    h.setPointerCapture(e.pointerId);
    const W = this.img.naturalWidth;
    const H = this.img.naturalHeight;
    const r0 = this.wrap.getBoundingClientRect();
    const move = (ev: PointerEvent): void => {
      const x = Math.max(0, Math.min(W, (ev.clientX - r0.left) / this.scale));
      const y = Math.max(0, Math.min(H, (ev.clientY - r0.top) / this.scale));
      this.quad[i] = { x, y };
      this.place();
    };
    const up = (): void => {
      h.removeEventListener("pointermove", move);
      h.removeEventListener("pointerup", up);
      h.removeEventListener("pointercancel", up);
    };
    h.addEventListener("pointermove", move);
    h.addEventListener("pointerup", up);
    h.addEventListener("pointercancel", up);
  }

  private async save(): Promise<void> {
    if (!this.img || this.saving || !validQuad(this.quad)) return;
    this.saving = true;
    this.saveBtn.setText(t.processing);
    // 先让按钮文字画出来再算（大图要一两秒）
    await new Promise((r) => window.setTimeout(r, 30));
    try {
      const W = this.img.naturalWidth;
      const H = this.img.naturalHeight;
      const src = createEl("canvas");
      src.width = W;
      src.height = H;
      const sctx = src.getContext("2d")!;
      sctx.drawImage(this.img, 0, 0);
      const data = sctx.getImageData(0, 0, W, H).data;
      const { w, h } = outputSize(this.quad);
      const px = warp(data, W, H, this.quad, w, h);
      const out = createEl("canvas");
      out.width = w;
      out.height = h;
      const octx = out.getContext("2d")!;
      const jpg = /^jpe?g$/i.test(this.file.extension);
      if (jpg) {
        octx.fillStyle = "#ffffff";
        octx.fillRect(0, 0, w, h);
        const tmp = createEl("canvas");
        tmp.width = w;
        tmp.height = h;
        tmp.getContext("2d")!.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
        octx.drawImage(tmp, 0, 0);
      } else octx.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
      const bytes = await encode(out, mimeOf(this.file.extension), 92);
      await overwriteKeepingTrash(this.app, this.file, bytes, (old) => putBackup(this.file, old));
      this.close();
      this.onDone?.();
      savedNotice(this.file);
    } catch (err) {
      console.error("[gogoga-image] perspective failed", err);
      new Notice(t.saveFailed);
      this.saving = false;
      this.saveBtn.setText(t.save);
    }
  }
}
