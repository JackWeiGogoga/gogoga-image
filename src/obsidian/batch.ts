/**
 * 批量处理已有的图：当前笔记、某个文件夹、全库（或图片库里选中的几张）一起转格式、压缩、缩小。
 * 换了格式的：原图拷一份进回收站，文件改成新扩展名，笔记、白板里的链接跟着改（move.ts）。
 * 只缩小不换格式的：原文件覆盖，原图同样进回收站。
 * 标注图（PNG 元数据里存着标注）不碰：转了格式标注就不能再改了。
 * 改名（可选）：按文件名模板给已有的图改名（以前没用插件时粘的「Pasted image …」之类），链接跟着改；
 * 名字已经符合模板的跳过，免得序号被重排。
 */

import { type App, Modal, normalizePath, Notice, Setting, TFile, TFolder } from "obsidian";
import { canProcess, type ConvertOpts, type LimitMode, type Recolor, type Target } from "../core/convert";
import { readPngText } from "../core/png-meta";
import { DEFAULT_TEMPLATE, findSame, matchesTemplate, pickName } from "../core/naming";
import { decodeMdPath, findLinks, parseRef } from "../core/relink";
import { META_KEY } from "../core/shapes";
import { t } from "../i18n";
import { fmtSize, IMAGE_EXT } from "./cleanup";
import { convert } from "./convert";
import { folderOf, freePath, overwriteKeepingTrash, sameBytes } from "./files";
import { ConfirmModal } from "./library";
import { mergeImage, moveImage } from "./move";

/** note 的 linked：原文里扫出来的图（含 Obsidian 索引漏掉的，比如引用块里 > 后面直接跟 Tab 的那行），按出现先后 */
export type Scope = { kind: "note"; note: TFile; linked?: TFile[] } | { kind: "folder"; folder: string } | { kind: "vault" } | { kind: "files"; files: TFile[] };

export interface BatchResult {
  done: number;
  skipped: number;
  failed: string[];
  saved: number;
  /** 改了名的 */
  renamed: number;
  /** 要改名、但名字已符合模板（或没有笔记用到）没改的 */
  nameKept: number;
  /** 模板有 {md5} 时，和同文件夹里已有图片内容完全一样的（#4）：没改名，等用户确认合并 */
  dups: { dup: TFile; keep: TFile }[];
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
    const fs = Object.keys(targets)
      .map((p) => app.vault.getAbstractFileByPath(p))
      .filter((f): f is TFile => f instanceof TFile && ok(f));
    for (const f of scope.linked ?? []) if (ok(f) && !fs.includes(f)) fs.push(f);
    return fs;
  }
  const all = app.vault.getFiles().filter(ok);
  if (scope.kind === "vault") return all;
  const pre = scope.folder.replace(/\/+$/, "");
  return pre ? all.filter((f) => f.path.startsWith(pre + "/")) : all;
}

/** 笔记原文里链到的文件，按出现先后（补 Obsidian 索引漏掉的） */
export async function linkedFiles(app: App, note: TFile): Promise<TFile[]> {
  const text = await app.vault.cachedRead(note);
  const out: TFile[] = [];
  for (const l of findLinks(text)) {
    const ref = parseRef(l.original);
    if (!ref) continue;
    const raw = (ref.kind === "md" ? decodeMdPath(ref.raw) : ref.raw).replace(/[#^|].*$/, "").trim();
    if (!raw || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
    const f = app.metadataCache.getFirstLinkpathDest(raw, note.path);
    if (f && !out.includes(f)) out.push(f);
  }
  return out;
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
function ownerNote(app: App, f: TFile, prefer?: TFile | null, inPrefer?: Set<string>): TFile | null {
  const links = app.metadataCache.resolvedLinks;
  if (prefer && (links[prefer.path]?.[f.path] || inPrefer?.has(f.path))) return prefer;
  for (const src of Object.keys(links).sort()) {
    if (!links[src][f.path]) continue;
    const n = app.vault.getAbstractFileByPath(src);
    if (n instanceof TFile && n.extension === "md") return n;
  }
  return null;
}

/**
 * 按模板改名一张：改了返回 true；名字已符合模板、模板要笔记名但没有笔记用到它，返回 false。
 * 模板有 {md5}、同文件夹里已有一张内容完全一样的（按模板会撞名的那张）：不改名，记进 dups，返回 false（#4）
 */
export async function renameOne(app: App, f: TFile, template: string, prefer?: TFile | null, dups?: BatchResult["dups"], inPrefer?: Set<string>): Promise<boolean> {
  const tpl = template.trim() || DEFAULT_TEMPLATE;
  const note = ownerNote(app, f, prefer, inPrefer);
  if (!note && /\{(笔记名|note)\}/i.test(tpl)) return false;
  const noteName = note?.basename ?? "";
  const folder = folderOf(f.path);
  const at = (b: string) => normalizePath(folder ? `${folder}/${b}.${f.extension}` : `${b}.${f.extension}`);
  const bytes = /\{md5/i.test(tpl) ? new Uint8Array(await app.vault.readBinary(f)) : undefined;
  const vars = { note: noteName, date: new Date(f.stat.ctime), orig: f.basename, bytes };
  // 同一文件夹里同名的（不管后缀）都算占用：不出现「周报-01.png」和「周报-01.gif」两张
  const dir = folder ? app.vault.getAbstractFileByPath(folder) : app.vault.getRoot();
  const siblings = (dir instanceof TFolder ? dir.children : []).filter((x): x is TFile => x instanceof TFile && x !== f);
  // 先查重复：已经叫「xxx-2」的副本名字也算符合模板，放在 matchesTemplate 前面才找得到
  if (bytes && dups) {
    // 自己也在候选里：排在前面的那张留下（「abc」和「abc-2」一样时留「abc」），轮到自己就不算重复
    const same = [f, ...siblings].filter((x) => x.extension === f.extension);
    const keep = await findSame(tpl, vars, (b) => same.find((x) => x.basename === b) ?? null, async (x) => x === f || (await sameBytes(app, x, bytes)));
    if (keep && keep !== f) {
      dups.push({ dup: f, keep });
      return false;
    }
  }
  if (matchesTemplate(tpl, f.basename, noteName)) return false;
  // {日期}{时间} 用图片的创建时间（不是今天）
  const taken = new Set(siblings.map((x) => x.basename));
  const base = pickName(tpl, vars, (b) => taken.has(b));
  if (base === f.basename) return false;
  await moveImage(app, f, at(base));
  return true;
}

/** 这次要不要转格式 / 缩小（只改名时不碰图片内容；HEIC、TIFF 本来就要转） */
function wantsConvert(o: ConvertOpts, f: TFile): boolean {
  return canProcess(f.extension) && (o.target !== "off" || o.limit.mode !== "off" || (!!o.recolor && o.recolor !== "off") || /^(heic|heif|tiff?)$/i.test(f.extension));
}

export async function runBatch(app: App, files: TFile[], o: ConvertOpts, progress?: (i: number, n: number) => boolean, rename?: RenameOpts & { prefer?: TFile | null; inPrefer?: Set<string> }): Promise<BatchResult> {
  const r: BatchResult = { done: 0, skipped: 0, failed: [], saved: 0, renamed: 0, nameKept: 0, dups: [] };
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
        const before = r.dups.length;
        if (await renameOne(app, f, rename.template, rename.prefer, r.dups, rename.inPrefer)) r.renamed++;
        else if (r.dups.length === before) r.nameKept++;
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
  /** 当前笔记原文里链到的文件（onOpen 时扫） */
  private linked: TFile[] | undefined;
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
    // 当前笔记的图：再按原文扫一遍，补上 Obsidian 索引漏掉的
    if (this.activeNote)
      void linkedFiles(this.app, this.activeNote).then((fs) => {
        this.linked = fs;
        if (this.target.kind === "note" && !this.running) {
          this.target = { ...this.target, linked: fs };
          this.render();
        }
      });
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
            this.target = v === "note" && this.activeNote ? { kind: "note", note: this.activeNote, linked: this.linked } : v === "folder" ? { kind: "folder", folder: "" } : { kind: "vault" };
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
    new Setting(c).setName(t.batchRecolor).addDropdown((d) =>
      d
        .addOptions({ off: t.batchRecolorOff, gray: t.grayscale, invert: t.invert })
        .setValue(this.o.recolor ?? "off")
        .onChange((v) => (this.o.recolor = v as Recolor)),
    );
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
    const recolor = !!this.o.recolor && this.o.recolor !== "off";
    if (!this.rename && !recolor && this.o.target === "off" && this.o.limit.mode === "off" && !files.some((f) => /^(heic|heif|tiff?)$/i.test(f.extension))) {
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
    if (this.rename) files = prefer ? orderInNote(this.app, prefer, files, this.target.kind === "note" ? this.target.linked : undefined) : [...files].sort((a, b) => a.stat.ctime - b.stat.ctime);
    const converting = recolor || this.o.target !== "off" || this.o.limit.mode !== "off" || files.some((f) => /^(heic|heif|tiff?)$/i.test(f.extension));
    const r = await runBatch(
      this.app,
      files,
      this.o,
      (i, n) => {
        bar.setText(t.batchProgress(i + 1, n));
        return !this.cancelled;
      },
      this.rename ? { ...this.rename, prefer, inPrefer: this.target.kind === "note" ? new Set((this.target.linked ?? []).map((f) => f.path)) : undefined } : undefined,
    );
    this.result = r;
    this.running = false;
    const msg = [
      converting ? t.batchDone(r.done, fmtSize(Math.max(0, r.saved))) : "",
      converting && r.skipped ? t.batchSkipped(r.skipped) : "",
      this.rename ? t.batchRenamed(r.renamed) : "",
      this.rename && r.nameKept ? t.batchNameKept(r.nameKept) : "",
      r.dups.length ? t.batchDupsFound(r.dups.length) : "",
      r.failed.length ? t.batchFailed(r.failed.length) : "",
    ]
      .filter(Boolean)
      .join("\n");
    new Notice(msg + (r.failed.length ? "\n" + r.failed.slice(0, 8).join("\n") : ""), r.failed.length ? 12000 : 6000);
    this.close();
    if (r.dups.length) confirmMerge(this.app, r.dups);
  }
}

/** 按在笔记里第一次出现的先后排（没出现的放最后） */
function orderInNote(app: App, note: TFile, files: TFile[], linked?: TFile[]): TFile[] {
  // 原文扫过的：就按原文的先后（索引漏掉的也排在该在的位置）
  if (linked) return [...files].sort((a, b) => (linked.indexOf(a) + 1 || 1e9) - (linked.indexOf(b) + 1 || 1e9));
  const cache = app.metadataCache.getFileCache(note);
  const refs = [...(cache?.embeds ?? []), ...(cache?.links ?? [])].sort((a, b) => a.position.start.offset - b.position.start.offset);
  const pos = new Map<string, number>();
  for (const r of refs) {
    const f = app.metadataCache.getFirstLinkpathDest(r.link.replace(/[#^].*$/, ""), note.path);
    if (f && !pos.has(f.path)) pos.set(f.path, pos.size);
  }
  return [...files].sort((a, b) => (pos.get(a.path) ?? 1e9) - (pos.get(b.path) ?? 1e9));
}

/** 批量改名找到内容相同的图（#4）：问一下再合并，链接改指向留下的那张，重复的进回收站 */
export function confirmMerge(app: App, dups: BatchResult["dups"]): void {
  new ConfirmModal(app, t.batchDupsTitle, t.batchDupsDesc(dups.length), t.batchDupsOk(dups.length), async () => {
    let n = 0;
    let notes = 0;
    for (const { dup, keep } of dups) {
      try {
        notes += await mergeImage(app, dup, keep);
        n++;
      } catch (err) {
        console.error("[gogoga-image] merge failed", dup.path, err);
      }
    }
    new Notice(t.batchDupsMerged(n, notes));
  }).open();
}
