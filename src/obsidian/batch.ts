/**
 * 批量处理已有的图：当前笔记、某个文件夹、全库（或图片库里选中的几张）一起转格式、压缩、缩小。
 * 换了格式的：原图拷一份进回收站，文件改成新扩展名，笔记、白板里的链接跟着改（move.ts）。
 * 只缩小不换格式的：原文件覆盖，原图同样进回收站。
 * 标注图（PNG 元数据里存着标注）不碰：转了格式标注就不能再改了。
 */

import { type App, Modal, Notice, Setting, TFile, TFolder } from "obsidian";
import { canProcess, type ConvertOpts, type LimitMode, type Target } from "../core/convert";
import { readPngText } from "../core/png-meta";
import { META_KEY } from "../core/shapes";
import { t } from "../i18n";
import { fmtSize } from "./cleanup";
import { convert } from "./convert";
import { folderOf, freePath, overwriteKeepingTrash } from "./files";
import { moveImage } from "./move";

export type Scope = { kind: "note"; note: TFile } | { kind: "folder"; folder: string } | { kind: "vault" } | { kind: "files"; files: TFile[] };

export interface BatchResult {
  done: number;
  skipped: number;
  failed: string[];
  saved: number;
}

/** 范围里能处理的图 */
export function filesIn(app: App, scope: Scope): TFile[] {
  const ok = (f: TFile) => canProcess(f.extension);
  if (scope.kind === "files") return scope.files.filter(ok);
  if (scope.kind === "note") {
    const targets = app.metadataCache.resolvedLinks[scope.note.path] ?? {};
    return Object.keys(targets)
      .map((p) => app.vault.getAbstractFileByPath(p))
      .filter((f): f is TFile => f instanceof TFile && ok(f));
  }
  const all = app.vault.getFiles().filter(ok);
  if (scope.kind === "vault") return all;
  const pre = scope.folder.replace(/\/+$/, "");
  return pre ? all.filter((f) => f.path.startsWith(pre + "/")) : all;
}

async function isAnnotated(app: App, f: TFile): Promise<boolean> {
  if (f.extension.toLowerCase() !== "png") return false;
  try {
    return readPngText(new Uint8Array(await app.vault.readBinary(f)), META_KEY) !== null;
  } catch {
    return false;
  }
}

/** 处理一张：返回省了多少字节（没处理返回 null） */
export async function processOne(app: App, f: TFile, o: ConvertOpts): Promise<number | null> {
  if (await isAnnotated(app, f)) return null;
  const raw = new Uint8Array(await app.vault.readBinary(f));
  const c = await convert(raw, f.extension, o);
  if (!c.changed) return null;
  const sameExt = c.ext === f.extension.toLowerCase() || (c.ext === "jpg" && f.extension.toLowerCase() === "jpeg");
  await overwriteKeepingTrash(app, f, c.bytes);
  if (!sameExt) await moveImage(app, f, freePath(app, folderOf(f.path), f.basename, c.ext));
  return raw.byteLength - c.bytes.byteLength;
}

export async function runBatch(app: App, files: TFile[], o: ConvertOpts, progress?: (i: number, n: number) => boolean): Promise<BatchResult> {
  const r: BatchResult = { done: 0, skipped: 0, failed: [], saved: 0 };
  for (let i = 0; i < files.length; i++) {
    if (progress && !progress(i, files.length)) break;
    const f = files[i];
    try {
      const saved = await processOne(app, f, o);
      if (saved === null) r.skipped++;
      else {
        r.done++;
        r.saved += saved;
      }
    } catch (err) {
      console.error("[gogoga-image] batch failed", f.path, err);
      r.failed.push(f.path);
    }
  }
  return r;
}

export class BatchModal extends Modal {
  private o: ConvertOpts;
  private target: Scope;
  private running = false;
  private cancelled = false;
  /** 测试用 */
  result: BatchResult | null = null;

  constructor(
    app: App,
    defaults: ConvertOpts,
    scope: Scope | null,
    private readonly activeNote: TFile | null,
  ) {
    super(app);
    this.o = { ...defaults, limit: { ...defaults.limit } };
    // 默认：从图片库带过来的就用那几张；有当前笔记就当前笔记；否则全库
    this.target = scope ?? (activeNote ? { kind: "note", note: activeNote } : { kind: "vault" });
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-batch");
    this.titleEl.setText(t.batchTitle);
    this.render();
  }

  onClose(): void {
    this.cancelled = true;
    this.contentEl.empty();
  }

  private render(): void {
    const c = this.contentEl;
    c.empty();
    const count = c.createDiv({ cls: "ggi-batch-count" });
    const sync = (): void => {
      const n = filesIn(this.app, this.target).length;
      count.setText(t.batchCount(n));
      go.disabled = n === 0 || this.running;
    };
    if (this.target.kind === "files") {
      new Setting(c).setName(t.batchScope).setDesc(t.batchScopeFiles(this.target.files.length));
    } else {
      const folderRow = new Setting(c).setName(t.batchFolder).setClass("ggi-batch-folder");
      new Setting(c)
        .setName(t.batchScope)
        .addDropdown((d) => {
          if (this.activeNote) d.addOption("note", t.batchScopeNote(this.activeNote.basename));
          d.addOption("folder", t.batchScopeFolder);
          d.addOption("vault", t.batchScopeVault);
          d.setValue(this.target.kind).onChange((v) => {
            this.target = v === "note" && this.activeNote ? { kind: "note", note: this.activeNote } : v === "folder" ? { kind: "folder", folder: "" } : { kind: "vault" };
            folderRow.settingEl.toggle(v === "folder");
            sync();
          });
        })
        .settingEl.after(folderRow.settingEl);
      const folders = this.app.vault
        .getAllLoadedFiles()
        .filter((f): f is TFolder => f instanceof TFolder && !f.isRoot())
        .map((f) => f.path)
        .sort();
      folderRow.addDropdown((d) => {
        d.addOption("", "/");
        for (const p of folders) d.addOption(p, p);
        d.setValue(this.target.kind === "folder" ? this.target.folder : "").onChange((v) => {
          this.target = { kind: "folder", folder: v };
          sync();
        });
      });
      folderRow.settingEl.toggle(this.target.kind === "folder");
    }
    let quality: Setting | null = null;
    let lossy: Setting | null = null;
    new Setting(c).setName(t.batchTarget).addDropdown((d) =>
      d
        .addOptions({ off: t.batchKeepFormat, jpeg: "JPEG", webp: "WebP", png: "PNG" })
        .setValue(this.o.target)
        .onChange((v) => {
          this.o.target = v as Target;
          quality?.settingEl.toggle(v === "jpeg" || v === "webp");
          lossy?.settingEl.toggle(v !== "off");
        }),
    );
    quality = new Setting(c).setName(t.settingsQuality).addSlider((s) =>
      s
        .setLimits(10, 100, 1)
        .setValue(this.o.quality)
        .setDynamicTooltip()
        .onChange((v) => (this.o.quality = v)),
    );
    quality.settingEl.toggle(this.o.target === "jpeg" || this.o.target === "webp");
    lossy = new Setting(c).setName(t.settingsLossy).addToggle((tg) => tg.setValue(this.o.lossy).onChange((v) => (this.o.lossy = v)));
    lossy.settingEl.toggle(this.o.target !== "off");
    let px: HTMLInputElement | null = null;
    new Setting(c)
      .setName(t.settingsLimit)
      .addDropdown((d) =>
        d
          .addOptions({ off: t.limitOff, long: t.limitLong, width: t.limitWidth, height: t.limitHeight })
          .setValue(this.o.limit.mode)
          .onChange((v) => {
            this.o.limit.mode = v as LimitMode;
            if (px) px.disabled = v === "off";
          }),
      )
      .addText((tx) => {
        px = tx.inputEl;
        tx.inputEl.type = "number";
        tx.inputEl.min = "16";
        tx.inputEl.addClass("ggi-batch-px");
        tx.inputEl.disabled = this.o.limit.mode === "off";
        tx.setValue(String(this.o.limit.px)).onChange((v) => {
          const n = Math.round(Number(v));
          if (n >= 16) this.o.limit.px = n;
        });
      });
    c.createDiv({ cls: "ggi-batch-hint", text: t.batchHint });
    const bar = c.createDiv({ cls: "ggi-batch-progress" });
    bar.hide();
    const foot = c.createDiv({ cls: "ggi-batch-foot" });
    const cancel = foot.createEl("button", { text: t.cancel, attr: { type: "button" } });
    cancel.addEventListener("click", () => {
      if (this.running) this.cancelled = true;
      else this.close();
    });
    const go = foot.createEl("button", { cls: "mod-cta ggi-batch-go", text: t.batchGo, attr: { type: "button" } });
    go.addEventListener("click", () => void this.run(bar, go, cancel));
    sync();
  }

  private async run(bar: HTMLElement, go: HTMLButtonElement, cancel: HTMLButtonElement): Promise<void> {
    if (this.running) return;
    const files = filesIn(this.app, this.target);
    if (files.length === 0) return;
    if (this.o.target === "off" && this.o.limit.mode === "off" && !files.some((f) => /^(heic|heif|tiff?)$/i.test(f.extension))) {
      new Notice(t.batchNothing);
      return;
    }
    this.running = true;
    this.cancelled = false;
    go.disabled = true;
    cancel.setText(t.batchStop);
    bar.show();
    const r = await runBatch(this.app, files, this.o, (i, n) => {
      bar.setText(t.batchProgress(i + 1, n));
      return !this.cancelled;
    });
    this.result = r;
    this.running = false;
    const msg = [t.batchDone(r.done, fmtSize(Math.max(0, r.saved))), r.skipped ? t.batchSkipped(r.skipped) : "", r.failed.length ? t.batchFailed(r.failed.length) : ""].filter(Boolean).join("\n");
    new Notice(msg + (r.failed.length ? "\n" + r.failed.slice(0, 8).join("\n") : ""), r.failed.length ? 12000 : 6000);
    this.close();
  }
}
