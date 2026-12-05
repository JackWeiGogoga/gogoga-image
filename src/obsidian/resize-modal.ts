/**
 * 改原图尺寸（右键「调整原图尺寸」）：按像素或百分比，锁比例；只缩不放（放大只会更糊）。
 * 保存同编辑：覆盖原图，原图进回收站，编辑前的版本留一份（右键能恢复、笔记里 ⌘Z 能撤回）。
 */

import { type App, Modal, Notice, Setting, type TFile } from "obsidian";
import { t } from "../i18n";
import { putBackup } from "./backups";
import { draw, encode } from "./convert";
import { savedNotice } from "./edit-modal";
import { loadImage, mimeOf, overwriteKeepingTrash } from "./files";

export class ResizeModal extends Modal {
  private W = 0;
  private H = 0;
  private w = 0;
  private h = 0;
  private img: HTMLImageElement | null = null;
  private saving = false;
  private wIn!: HTMLInputElement;
  private hIn!: HTMLInputElement;
  private info!: HTMLElement;

  constructor(
    app: App,
    readonly file: TFile,
    readonly onDone?: () => void,
  ) {
    super(app);
  }

  /** 测试用 */
  state(): { W: number; H: number; w: number; h: number } {
    return { W: this.W, H: this.H, w: this.w, h: this.h };
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-resize");
    this.titleEl.setText(t.resizeTitle);
    const c = this.contentEl;
    this.info = c.createDiv({ cls: "ggi-resize-info", text: t.loading });
    const row = new Setting(c).setName(t.resizeSize).setClass("ggi-resize-row");
    row.addText((tx) => {
      this.wIn = tx.inputEl;
      tx.inputEl.type = "number";
      tx.inputEl.addClass("ggi-resize-w");
      tx.onChange((v) => this.setW(Number(v), false));
    });
    row.controlEl.createSpan({ cls: "ggi-resize-x", text: "×" });
    row.addText((tx) => {
      this.hIn = tx.inputEl;
      tx.inputEl.type = "number";
      tx.inputEl.addClass("ggi-resize-h");
      tx.onChange((v) => this.setH(Number(v)));
    });
    const pct = new Setting(c).setName(t.resizePercent);
    for (const p of [25, 50, 75]) pct.addButton((b) => b.setButtonText(`${p}%`).onClick(() => this.setW(Math.round((this.W * p) / 100), true)));
    const foot = c.createDiv({ cls: "ggi-resize-foot" });
    foot.createEl("button", { text: t.cancel, attr: { type: "button" } }).addEventListener("click", () => this.close());
    foot.createEl("button", { cls: "mod-cta ggi-resize-save", text: t.save, attr: { type: "button" } }).addEventListener("click", () => void this.save());
    this.scope.register([], "Enter", (e) => {
      e.preventDefault();
      void this.save();
      return false;
    });
    loadImage(this.app, this.file).then(
      (img) => {
        this.img = img;
        this.W = this.w = img.naturalWidth;
        this.H = this.h = img.naturalHeight;
        this.info.setText(t.resizeOriginal(this.W, this.H));
        this.sync(true);
      },
      () => {
        new Notice(t.loadFailed);
        this.close();
      },
    );
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private sync(both: boolean): void {
    if (both || activeDocument.activeElement !== this.wIn) this.wIn.value = String(this.w);
    if (both || activeDocument.activeElement !== this.hIn) this.hIn.value = String(this.h);
  }

  private setW(v: number, both: boolean): void {
    if (!this.W || !(v > 0)) return;
    this.w = Math.min(this.W, Math.round(v));
    this.h = Math.max(1, Math.round((this.w * this.H) / this.W));
    this.sync(both);
  }

  private setH(v: number): void {
    if (!this.H || !(v > 0)) return;
    this.h = Math.min(this.H, Math.round(v));
    this.w = Math.max(1, Math.round((this.h * this.W) / this.H));
    this.sync(false);
  }

  private async save(): Promise<void> {
    if (!this.img || this.saving) return;
    if (this.w >= this.W && this.h >= this.H) return this.close();
    this.saving = true;
    try {
      const c = draw({ src: this.img, w: this.W, h: this.H }, this.w, this.h, /^jpe?g$/i.test(this.file.extension));
      const bytes = await encode(c, mimeOf(this.file.extension), 92);
      await overwriteKeepingTrash(this.app, this.file, bytes, (old) => putBackup(this.file, old));
      this.close();
      this.onDone?.();
      savedNotice(this.file);
    } catch (err) {
      console.error("[gogoga-image] resize failed", err);
      new Notice(t.saveFailed);
      this.saving = false;
    }
  }
}
