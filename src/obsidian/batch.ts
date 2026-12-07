/**
 * 批量处理已有的图：当前笔记、某个文件夹、全库（或图片库里选中的几张）一起转格式、压缩、缩小。
 * 换了格式的：原图拷一份进回收站，文件改成新扩展名，笔记、白板里的链接跟着改（move.ts）。
 * 只缩小不换格式的：原文件覆盖，原图同样进回收站。
 * 标注图（PNG 元数据里存着标注）不碰：转了格式标注就不能再改了。
 * 改名（可选）：按文件名模板给已有的图改名（以前没用插件时粘的「Pasted image …」之类），链接跟着改；
 * 名字已经符合模板的跳过，免得序号被重排。
 */

import { type App, Modal, normalizePath, Notice, Setting, TFile, TFolder } from "obsidian";
import { canProcess, type ConvertOpts, type LimitMode, type Target } from "../core/convert";
import { readPngText } from "../core/png-meta";
import { DEFAULT_TEMPLATE, matchesTemplate, pickName } from "../core/naming";
import { META_KEY } from "../core/shapes";
import { t } from "../i18n";
import { fmtSize, IMAGE_EXT } from "./cleanup";
import { convert } from "./convert";
import { folderOf, freePath, overwriteKeepingTrash } from "./files";
import { moveImage } from "./move";

export type Scope = { kind: "note"; note: TFile } | { kind: "folder"; folder: string } | { kind: "vault" } | { kind: "files"; files: TFile[] };

export interface BatchResult {
  done: number;
  skipped: number;
  failed: string[];
  saved: number;
  /** 改了名的 */
  renamed: number;
  /** 要改名、但名字已符合模板（或没有笔记用到）没改的 */
  nameKept: number;
}

export interface RenameOpts {
  template: string;
}

/** 范围里能处理的图；anyImage：改名时 GIF、SVG 这些不能转格式的也算 */
export function filesIn(app: App, scope: Scope, anyImage = false): TFile[] {
  const ok = (f: TFile) => canProcess(f.extension) || (anyImage && IMAGE_EXT.has(f.extension.toLowerCase()));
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

/** 引用这张图的笔记：prefer（批量范围是「当前笔记」）用到它就用它，否则按路径排第一篇（结果稳定） */
function ownerNote(app: App, f: TFile, prefer?: TFile | null): TFile | null {
  const links = app.metadataCache.resolvedLinks;
  if (prefer && links[prefer.path]?.[f.path]) return prefer;
  for (const src of Object.keys(links).sort()) {
    if (!links[src][f.path]) continue;
    const n = app.vault.getAbstractFileByPath(src);
    if (n instanceof TFile && n.extension === "md") return n;
  }
  return null;
}

/** 按模板改名一张：改了返回 true；名字已符合模板、模板要笔记名但没有笔记用到它，返回 false */
export async function renameOne(app: App, f: TFile, template: string, prefer?: TFile | null): Promise<boolean> {
  const tpl = template.trim() || DEFAULT_TEMPLATE;
  const note = ownerNote(app, f, prefer);
  if (!note && /\{(笔记名|note)\}/i.test(tpl)) return false;
  const noteName = note?.basename ?? "";
  if (matchesTemplate(tpl, f.basename, noteName)) return false;
  const folder = folderOf(f.path);
  const at = (b: string) => normalizePath(folder ? `${folder}/${b}.${f.extension}` : `${b}.${f.extension}`);
  const bytes = /\{md5/i.test(tpl) ? new Uint8Array(await app.vault.readBinary(f)) : undefined;
  // {日期}{时间} 用图片的创建时间（不是今天）
  // 同一文件夹里同名的（不管后缀）都算占用：不出现「周报-01.png」和「周报-01.gif」两张
  const dir = folder ? app.vault.getAbstractFileByPath(folder) : app.vault.getRoot();
  const taken = new Set((dir instanceof TFolder ? dir.children : []).filter((x): x is TFile => x instanceof TFile && x !== f).map((x) => x.basename));
  const base = pickName(tpl, { note: noteName, date: new Date(f.stat.ctime), orig: f.basename, bytes }, (b) => taken.has(b));
  if (base === f.basename) return false;
  await moveImage(app, f, at(base));
  return true;
}

/** 这次要不要转格式 / 缩小（只改名时不碰图片内容；HEIC、TIFF 本来就要转） */
function wantsConvert(o: ConvertOpts, f: TFile): boolean {
  return canProcess(f.extension) && (o.target !== "off" || o.limit.mode !== "off" || /^(heic|heif|tiff?)$/i.test(f.extension));
}

export async function runBatch(app: App, files: TFile[], o: ConvertOpts, progress?: (i: number, n: number) => boolean, rename?: RenameOpts & { prefer?: TFile | null }): Promise<BatchResult> {
  const r: BatchResult = { done: 0, skipped: 0, failed: [], saved: 0, renamed: 0, nameKept: 0 };
  for (let i = 0; i < files.length; i++) {
    if (progress && !progress(i, files.length)) break;
    const f = files[i];
    try {
      if (wantsConvert(o, f)) {
        const saved = await processOne(app, f, o);
        if (saved === null) r.skipped++;
        else {
          r.done++;
          r.saved += saved;
        }
      }
      if (rename) {
        if (await renameOne(app, f, rename.template, rename.prefer)) r.renamed++;
        else r.nameKept++;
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
  /** 改名：null 是不改 */
  private rename: RenameOpts | null = null;
  private running = false;
  private cancelled = false;
  /** 测试用 */
  result: BatchResult | null = null;

  constructor(
    app: App,
    defaults: ConvertOpts,
    scope: Scope | null,
    private readonly activeNote: TFile | null,
    private readonly nameTemplate: string = DEFAULT_TEMPLATE,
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
      const n = filesIn(this.app, this.target, !!this.rename).length;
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
    let tplRow: Setting | null = null;
    new Setting(c)
      .setName(t.batchRename)
      .setDesc(t.batchRenameDesc)
      .setClass("ggi-batch-rename")
      .addToggle((tg) =>
        tg.setValue(!!this.rename).onChange((v) => {
          this.rename = v ? { template: this.nameTemplate } : null;
          tplRow?.settingEl.toggle(v);
          sync();
        }),
      );
    tplRow = new Setting(c)
      .setName(t.settingsTemplate)
      .setClass("ggi-batch-template")
      .addText((tx) =>
        tx
          .setPlaceholder(DEFAULT_TEMPLATE)
          .setValue(this.nameTemplate)
          .onChange((v) => {
            if (this.rename) this.rename.template = v;
          }),
      );
    tplRow.settingEl.toggle(!!this.rename);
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
    let files = filesIn(this.app, this.target, !!this.rename);
    if (files.length === 0) return;
    if (!this.rename && this.o.target === "off" && this.o.limit.mode === "off" && !files.some((f) => /^(heic|heif|tiff?)$/i.test(f.extension))) {
      new Notice(t.batchNothing);
      return;
    }
    this.running = true;
    this.cancelled = false;
    go.disabled = true;
    cancel.setText(t.batchStop);
    bar.show();
    // 改名时按先后编号：当前笔记按在笔记里出现的先后，其他按图片创建时间
    const prefer = this.target.kind === "note" ? this.target.note : null;
    if (this.rename) files = prefer ? orderInNote(this.app, prefer, files) : [...files].sort((a, b) => a.stat.ctime - b.stat.ctime);
    const converting = this.o.target !== "off" || this.o.limit.mode !== "off" || files.some((f) => /^(heic|heif|tiff?)$/i.test(f.extension));
    const r = await runBatch(
      this.app,
      files,
      this.o,
      (i, n) => {
        bar.setText(t.batchProgress(i + 1, n));
        return !this.cancelled;
      },
      this.rename ? { ...this.rename, prefer } : undefined,
    );
    this.result = r;
    this.running = false;
    const msg = [
      converting ? t.batchDone(r.done, fmtSize(Math.max(0, r.saved))) : "",
      converting && r.skipped ? t.batchSkipped(r.skipped) : "",
      this.rename ? t.batchRenamed(r.renamed) : "",
      this.rename && r.nameKept ? t.batchNameKept(r.nameKept) : "",
      r.failed.length ? t.batchFailed(r.failed.length) : "",
    ]
      .filter(Boolean)
      .join("\n");
    new Notice(msg + (r.failed.length ? "\n" + r.failed.slice(0, 8).join("\n") : ""), r.failed.length ? 12000 : 6000);
    this.close();
  }
}

/** 按在笔记里第一次出现的先后排（没出现的放最后） */
function orderInNote(app: App, note: TFile, files: TFile[]): TFile[] {
  const cache = app.metadataCache.getFileCache(note);
  const refs = [...(cache?.embeds ?? []), ...(cache?.links ?? [])].sort((a, b) => a.position.start.offset - b.position.start.offset);
  const pos = new Map<string, number>();
  for (const r of refs) {
    const f = app.metadataCache.getFirstLinkpathDest(r.link.replace(/[#^].*$/, ""), note.path);
    if (f && !pos.has(f.path)) pos.set(f.path, pos.size);
  }
  return [...files].sort((a, b) => (pos.get(a.path) ?? 1e9) - (pos.get(b.path) ?? 1e9));
}
