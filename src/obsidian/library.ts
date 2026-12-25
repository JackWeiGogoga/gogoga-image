/**
 * 图片库：全库的图一页看完。缩略图网格（只画屏幕附近的，大库也不卡）、按名字搜、按文件夹筛，
 * 按时间 / 大小 / 名字 / 引用数排序和分组；右边看详情、被哪些笔记引用（点了跳过去）；
 * 单张、多张改名、挪文件夹（链接跟着改）、移到回收站、批量处理、插入到笔记。
 * 「清理未引用的图片」也在这里：筛「未引用」（规则同以前：原文提到文件名、标注图的原图都算有用）。
 * 「其他附件」（PDF、音视频、Office 文档等，B 站 背小小的也很可爱）：同样能筛未引用、改名、挪文件夹、删；
 * 不做预览、插入、批量转格式，格子里画文件类型图标，双击用 Obsidian 或系统默认程序打开。
 */

import { AbstractInputSuggest, type App, debounce, ItemView, MarkdownView, Menu, Modal, Notice, Platform, Scope, setIcon, Setting, TFile, TFolder, type WorkspaceLeaf } from "obsidian";
import { addIgnored, removeIgnored } from "../core/cleanup-ignore";
import type { ConvertOpts } from "../core/convert";
import { openImageViewer } from "../shared/image-viewer";
import { renderName, sanitize } from "../core/naming";
import { t } from "../i18n";
import { BatchModal } from "./batch";
import { ATTACH_EXT, findUnused, fmtSize, IMAGE_EXT } from "./cleanup";
import { folderOf } from "./files";
import { type Entry, fileIcon, ImageGrid } from "./grid";
import { InsertModal } from "./insert-modal";
import { moveImage } from "./move";
import { extOf, type PasteOpts, saveLibraryImages } from "./paste";
import { cachedTile, knownSize } from "./tiles";

export const LIBRARY_VIEW = "gogoga-image-library";

export type Filter = "all" | "unused" | "used" | "ignored";
export type Sort = "new" | "old" | "big" | "small" | "name" | "refs";
export type Group = "none" | "folder" | "month" | "type";
export type Kind = "image" | "other";

/** 扫一遍就把图片和其他附件的未引用都算出来，切换时不用再扫 */
const ALL_EXT = new Set([...IMAGE_EXT, ...ATTACH_EXT]);

/** 附件的文件类型图标（Lucide 名，换过名的按顺序试） */
export function iconFor(ext: string): string {
  const e = ext.toLowerCase();
  if (e === "pdf" || e === "epub") return "file-text";
  if (/^(mp3|wav|m4a|ogg|flac|aac|opus)$/.test(e)) return "file-audio";
  if (/^(mp4|webm|mov|mkv|avi|m4v|ogv|3gp)$/.test(e)) return "file-video";
  if (/^(xls|xlsx|ods|numbers|csv)$/.test(e)) return "file-spreadsheet";
  if (/^(zip|rar|7z|gz|tar)$/.test(e)) return "file-archive";
  if (/^(ppt|pptx|odp|key)$/.test(e)) return "presentation";
  return "file-text";
}

export interface LibraryHost {
  cleanupIgnored(): ReadonlySet<string>;
  setCleanupIgnored(paths: string[]): void;
  convertOpts(): ConvertOpts;
  /** 设置里的文件名模板（批量改名用） */
  nameTemplate(): string;
  /** 上传、粘贴图片复用 paste.ts 的设置 */
  pasteOpts(): PasteOpts;
  /** 最近用过的笔记编辑器（插入到笔记用） */
  lastMarkdown(): Promise<MarkdownView | null>;
  /** 最近用过的笔记（「本篇笔记」范围用）；不用加载没打开过的标签页 */
  lastNote(): TFile | null;
  /** 上次的筛选条件（#19）：存在插件数据里，关掉标签页、重启都能恢复 */
  libraryPrefs(): Partial<LibraryPrefs> | undefined;
  saveLibraryPrefs(p: LibraryPrefs): void;
}

/** 图片库记住的筛选条件。搜索文字、本篇笔记范围、全部 / 未引用 / 已引用不记 */
export interface LibraryPrefs {
  kind: Kind;
  folder: string;
  sort: Sort;
  group: Group;
}

function isEditableEl(el: Element | null): boolean {
  if (!el) return false;
  if (el.closest("input, select, textarea")) return true;
  return el.instanceOf(HTMLElement) && el.isContentEditable;
}

const KINDS: readonly Kind[] = ["image", "other"];
const SORTS: readonly Sort[] = ["new", "old", "big", "small", "name", "refs"];
const GROUPS: readonly Group[] = ["none", "folder", "month", "type"];

/** 文件夹下拉里「本篇笔记」那一项的值（不会是文件夹路径） */
const NOTE_OPT = "\u0000note";

/** 这篇笔记里用到的图片（或附件），按在笔记里第一次出现的先后 */
export function noteImages(app: ItemView["app"], note: TFile, exts: Set<string> = IMAGE_EXT): TFile[] {
  const cache = app.metadataCache.getFileCache(note);
  const refs = [...(cache?.embeds ?? []), ...(cache?.links ?? [])].sort((a, b) => a.position.start.offset - b.position.start.offset);
  const out: TFile[] = [];
  const seen = new Set<string>();
  for (const r of refs) {
    const f = app.metadataCache.getFirstLinkpathDest(r.link.replace(/[#^].*$/, ""), note.path);
    if (!f || seen.has(f.path) || !exts.has(f.extension.toLowerCase())) continue;
    seen.add(f.path);
    out.push(f);
  }
  return out;
}

export interface Ref {
  note: TFile;
  line: number;
}

export function allImages(app: { vault: { getFiles(): TFile[] } }, exts: Set<string> = IMAGE_EXT): TFile[] {
  return app.vault.getFiles().filter((f) => exts.has(f.extension.toLowerCase()));
}

/** 这张图被哪些笔记的哪几行引用（Obsidian 解析出来的链接） */
export function refsOf(app: ItemView["app"], f: TFile): Ref[] {
  const out: Ref[] = [];
  for (const [src, targets] of Object.entries(app.metadataCache.resolvedLinks)) {
    if (!targets[f.path]) continue;
    const note = app.vault.getAbstractFileByPath(src);
    if (!(note instanceof TFile)) continue;
    const cache = app.metadataCache.getFileCache(note);
    const lines = new Set<number>();
    for (const r of [...(cache?.embeds ?? []), ...(cache?.links ?? [])]) {
      const dest = app.metadataCache.getFirstLinkpathDest(r.link.replace(/[#^].*$/, ""), src);
      if (dest === f) lines.add(r.position.start.line);
    }
    if (lines.size === 0) out.push({ note, line: 0 });
    for (const line of [...lines].sort((a, b) => a - b)) out.push({ note, line });
  }
  return out.sort((a, b) => a.note.path.localeCompare(b.note.path) || a.line - b.line);
}

export class LibraryView extends ItemView {
  /** 主区域里的标签页：Esc 时 Obsidian 不会把前台切回最近的笔记 */
  navigation = true;
  q = "";
  folder = "";
  /** 只看这篇笔记里的图（路径）；空 = 全库。跟着切到的笔记走 */
  note = "";
  filter: Filter = "all";
  sort: Sort = "new";
  group: Group = "none";
  /** 看图片还是其他附件 */
  kind: Kind = "image";
  selected = new Set<string>();
  private order: string[] = [];
  private anchor: string | null = null;
  private focus: string | null = null;
  /** 触屏多选：长按进入，之后点一下是加 / 减 */
  private picking = false;
  private list: TFile[] = [];
  private refs = new Map<string, number>();
  private filterSel!: HTMLSelectElement;
  private unused: Set<string> | null = null;
  private scanning: Promise<void> | null = null;
  private grid!: ImageGrid;
  private detail!: HTMLElement;
  private banner!: HTMLElement;
  private countEl!: HTMLElement;
  private folderSel!: HTMLSelectElement;
  /** 排序、分组下拉：看本篇笔记时按笔记里的先后排，这两个用不上 */
  private ordered: HTMLSelectElement[] = [];
  private searchEl!: HTMLInputElement;
  private addQueue: Promise<void> = Promise.resolve();
  private readonly reload = debounce(() => this.rebuild(), 250, true);

  constructor(
    leaf: WorkspaceLeaf,
    private readonly host: LibraryHost,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return LIBRARY_VIEW;
  }

  getDisplayText(): string {
    return t.libraryTitle;
  }

  getIcon(): string {
    return "images";
  }

  /** 测试用 */
  state(): { ignored: string[]; shown: string[]; selected: string[]; unused: string[] | null; focus: string | null; groups: string[]; picking: boolean; note: string; kind: Kind } {
    return {
      kind: this.kind,
      note: this.note,
      picking: this.picking,
      shown: this.list.map((f) => f.path),
      ignored: [...this.host.cleanupIgnored()].sort(),
      selected: [...this.selected],
      unused: this.unused ? [...this.unused].sort() : null,
      focus: this.focus,
      groups: [...this.contentEl.querySelectorAll(".ggi-grid-head > span:first-child")].map((e) => e.textContent ?? ""),
    };
  }

  async onOpen(): Promise<void> {
    this.restorePrefs();
    const root = this.contentEl;
    root.empty();
    root.addClass("ggi-lib");
    root.toggleClass("is-other", this.kind === "other");
    // 焦点要在图片库里：否则关菜单（Esc）时 Obsidian 把焦点还给后面那篇笔记的编辑器，笔记就跑到前台
    root.tabIndex = -1;
    root.addEventListener("pointerdown", (e) => {
      if (!(e.target as HTMLElement).closest("input, select, textarea, button, a")) root.focus({ preventScroll: true });
    });
    if (Platform.isPhone) {
      root.addClass("is-phone");
      // 手机上标题栏、底部导航栏浮在页面上：要让出的高度只在外面一层有
      const sync = (): void => {
        const cs = getComputedStyle(this.containerEl);
        root.style.setProperty("--ggi-top", cs.getPropertyValue("--view-top-spacing").trim() || "0px");
        root.style.setProperty("--ggi-bottom", cs.getPropertyValue("--view-bottom-spacing").trim() || "0px");
      };
      sync();
      this.registerEvent(this.app.workspace.on("css-change", sync));
      this.registerEvent(this.app.workspace.on("resize", sync));
    }
    const bar = root.createDiv({ cls: "ggi-lib-bar" });
    this.searchEl = bar.createEl("input", { cls: "ggi-lib-search", attr: { type: "search", placeholder: t.librarySearch, spellcheck: "false" } });
    this.searchEl.addEventListener("input", () => {
      this.q = this.searchEl.value;
      this.rebuild();
    });
    // 手机上下拉框挤在一行里横着滑
    const filters = bar.createDiv({ cls: "ggi-lib-filters" });
    this.folderSel = filters.createEl("select", { cls: "dropdown ggi-lib-folder" });
    this.folderSel.addEventListener("change", () => {
      const v = this.folderSel.value;
      if (v === NOTE_OPT) {
        this.note = this.host.lastNote()?.path ?? "";
        this.folder = "";
      } else {
        this.note = "";
        this.folder = v;
      }
      this.rebuild();
      if (v !== NOTE_OPT) this.savePrefs();
    });
    /** remember：改了要记下来（全部 / 未引用 / 已引用不记） */
    const sel = <T extends string>(cls: string, opts: Record<T, string>, get: () => T, set: (v: T) => void, remember = true): HTMLSelectElement => {
      const s = filters.createEl("select", { cls: `dropdown ${cls}` });
      for (const [v, label] of Object.entries(opts) as [T, string][]) s.createEl("option", { value: v, text: label });
      s.value = get();
      s.addEventListener("change", () => {
        set(s.value as T);
        this.rebuild();
        if (remember) this.savePrefs();
      });
      return s;
    };
    sel<Kind>("ggi-lib-kind", { image: t.kindImages, other: t.kindOther }, () => this.kind, (v) => this.setKind(v, false));
    this.filterSel = sel<Filter>("ggi-lib-filter", { all: t.libraryAll, unused: t.libraryUnused, used: t.libraryUsed, ignored: t.libraryIgnored }, () => this.filter, (v) => this.setFilter(v, false), false);
    sel<Sort>(
      "ggi-lib-sort",
      { new: t.sortNew, old: t.sortOld, big: t.sortBig, small: t.sortSmall, name: t.sortName, refs: t.sortRefs },
      () => this.sort,
      (v) => (this.sort = v),
    );
    this.ordered = [this.contentEl.querySelector<HTMLSelectElement>(".ggi-lib-sort")!];
    sel<Group>("ggi-lib-group", { none: t.groupNone, folder: t.groupFolder, month: t.groupMonth, type: t.groupType }, () => this.group, (v) => (this.group = v));
    this.ordered.push(this.contentEl.querySelector<HTMLSelectElement>(".ggi-lib-group")!);
    this.countEl = filters.createDiv({ cls: "ggi-lib-count" });
    const uploadBtn = filters.createEl("button", { cls: "ggi-lib-upload", attr: { type: "button", "aria-label": t.libraryUpload } });
    setIcon(uploadBtn.createSpan({ cls: "ggi-lib-upload-icon" }), "upload");
    uploadBtn.createSpan({ text: t.libraryUpload });
    const uploadInput = bar.createEl("input", {
      cls: "ggi-lib-upload-input",
      attr: { type: "file", accept: "image/*", multiple: "true", tabindex: "-1", "aria-hidden": "true" },
    });
    uploadBtn.addEventListener("click", () => {
      uploadInput.value = "";
      uploadInput.click();
    });
    uploadInput.addEventListener("change", () => {
      const picked = Array.from(uploadInput.files ?? []);
      uploadInput.value = "";
      if (picked.length) void this.addFiles(picked);
    });
    this.banner = root.createDiv({ cls: "ggi-lib-banner" });
    this.banner.hide();
    const body = root.createDiv({ cls: "ggi-lib-body" });
    this.grid = new ImageGrid(body, {
      tile: Platform.isPhone ? 104 : 140,
      selected: (f) => this.selected.has(f.path),
      icon: (f) => (this.isOther(f) ? iconFor(f.extension) : null),
      sub: (f) => {
        const d = knownSize(f);
        return (d ? `${d[0]}×${d[1]} · ` : "") + fmtSize(f.stat.size);
      },
      mark: (f) => this.isIgnored(f) ? t.libraryIgnored : this.unused?.has(f.path) ? t.libraryUnusedMark : null,
      onClick: (f, e) => this.click(f, e),
      onDblClick: (f) => {
        if (!this.picking) this.view(f);
      },
      onLongPress: (f) => this.longPress(f),
      onContext: (f, e) => {
        if (!this.selected.has(f.path)) this.click(f, new MouseEvent("click"));
        this.contextMenu(e);
      },
    });
    this.detail = body.createDiv({ cls: "ggi-lib-detail" });

    this.scope = new Scope(this.app.scope);
    // 看大图时快捷键都留给大图（Esc 关大图，别清掉选中、别删图）
    const viewing = (): boolean => !!(root.doc.querySelector(".ggi-lightbox") || activeDocument.querySelector(".ggi-lightbox"));
    this.registerDomEvent(root, "paste", (evt) => {
      if (evt.defaultPrevented || viewing()) return;
      if (isEditableEl(evt.target as Element | null) || isEditableEl(root.doc.activeElement)) return;
      const dt = evt.clipboardData;
      if (!dt) return;
      const files = Array.from(dt.files);
      if (files.length === 0 || files.some((f) => !extOf(f))) return;
      evt.preventDefault();
      void this.addFiles(files);
    });
    this.scope.register(["Mod"], "a", (e) => {
      if (viewing() || (e.target as Node | null)?.instanceOf?.(HTMLInputElement)) return true;
      this.selectPaths(this.list.map((f) => f.path));
      return false;
    });
    this.scope.register([], "Escape", () => {
      if (viewing() || !this.selected.size) return true;
      this.selectPaths([]);
      return false;
    });
    for (const key of ["Delete", "Backspace"])
      this.scope.register([], key, (e) => {
        if (viewing() || (e.target as Node | null)?.instanceOf?.(HTMLInputElement) || !this.selected.size) return true;
        this.trash(this.picked());
        return false;
      });

    const changed = (f: unknown): void => {
      if (f instanceof TFile && ALL_EXT.has(f.extension.toLowerCase())) this.reload();
    };
    this.registerEvent(this.app.vault.on("create", changed));
    this.registerEvent(this.app.vault.on("delete", changed));
    this.registerEvent(
      this.app.vault.on("rename", (f, old) => {
        if (this.selected.delete(old)) this.selected.add(f.path);
        if (this.focus === old) this.focus = f.path;
        changed(f);
      }),
    );
    this.registerEvent(this.app.vault.on("modify", changed));
    // 看本篇笔记时跟着切到的笔记走；文件夹下拉里「本篇笔记」的名字也跟着变
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf === this.leaf && !root.contains(root.doc.activeElement) && !root.doc.querySelector(".modal-container")) {
          root.focus({ preventScroll: true });
        }
        const f = leaf?.view instanceof MarkdownView ? leaf.view.file : null;
        if (!f) return;
        if (this.note && f.path !== this.note) this.note = f.path;
        this.reload();
      }),
    );
    // 笔记里加、删了引用：引用数、未引用要重算
    this.registerEvent(
      this.app.metadataCache.on("resolved", () => {
        if (this.unused) void this.scan();
        this.reload();
      }),
    );
    this.rebuild();
  }

  async onClose(): Promise<void> {
    this.grid?.destroy();
  }

  /** 打开时恢复上次的类型、文件夹、排序、分组；记住的文件夹没了 rebuild 会回到全部 */
  private restorePrefs(): void {
    const p = this.host.libraryPrefs();
    if (!p) return;
    if (p.kind && KINDS.includes(p.kind)) this.kind = p.kind;
    if (typeof p.folder === "string") this.folder = p.folder;
    if (p.sort && SORTS.includes(p.sort)) this.sort = p.sort;
    if (p.group && GROUPS.includes(p.group)) this.group = p.group;
  }

  /** 用户在下拉里改了类型、文件夹、排序、分组：记下来（rebuild 之后，文件夹没了的话记成全部） */
  private savePrefs(): void {
    this.host.saveLibraryPrefs({ kind: this.kind, folder: this.folder, sort: this.sort, group: this.group });
  }

  /** 只看这篇笔记里的图（命令「查看本篇笔记的图片」） */
  showNote(note: TFile): void {
    this.note = note.path;
    this.folder = "";
    if (this.filter !== "all") this.setFilter("all", false);
    this.rebuild();
  }

  /** 切换看图片还是其他附件；选中的清掉 */
  setKind(k: Kind, rebuild = true): void {
    if (k === this.kind) return;
    this.kind = k;
    const s = this.contentEl.querySelector<HTMLSelectElement>(".ggi-lib-kind");
    if (s) s.value = k;
    this.contentEl.toggleClass("is-other", k === "other");
    this.selected.clear();
    this.order = [];
    this.focus = this.anchor = null;
    this.setPicking(false);
    if (rebuild) this.rebuild();
  }

  /** 串行处理上传 / 粘贴，避免并发抢 {序号} 或叠加 {输入} 弹窗 */
  private addFiles(files: File[]): Promise<void> {
    const run = (): Promise<void> => this.doAddFiles(files);
    this.addQueue = this.addQueue.then(run, run);
    return this.addQueue;
  }

  private async doAddFiles(files: File[]): Promise<void> {
    if (!files.length) return;
    const folderOverride = !this.note && this.folder ? this.folder : undefined;
    const res = await saveLibraryImages(this.host.pasteOpts(), files, folderOverride);
    if (res.saved.length) {
      if (this.kind === "other") {
        this.setKind("image", false);
        this.savePrefs();
      }
      if (this.unused) {
        for (const f of res.created) this.unused.add(f.path);
      }
      this.rebuild();
      const visible = res.saved.filter((f) => this.list.includes(f));
      if (visible.length) {
        this.selectPaths(visible.map((f) => f.path));
        this.grid.scrollTo(visible[0]);
      }
      new Notice(res.skipped ? t.libraryAddedSkipped(res.saved.length, res.skipped) : t.libraryAdded(res.saved.length));
    } else if (res.skipped && !res.failed) {
      new Notice(t.libraryUploadUnsupported);
    }
  }

  private exts(): Set<string> {
    return this.kind === "other" ? ATTACH_EXT : IMAGE_EXT;
  }

  private isOther(f: TFile): boolean {
    return !IMAGE_EXT.has(f.extension.toLowerCase());
  }

  /** 切到「未引用」：要先扫一遍全库（读笔记、白板原文） */
  setFilter(f: Filter, rebuild = true): void {
    this.filter = f;
    if (f === "unused" && !this.unused) void this.scan();
    if (rebuild) this.rebuild();
  }

  /** 扫完了的 Promise（测试用） */
  whenScanned(): Promise<void> {
    return this.scanning ?? Promise.resolve();
  }

  private scan(): Promise<void> {
    if (this.scanning) return this.scanning;
    this.banner.show();
    this.banner.empty();
    this.banner.createSpan({ text: t.cleanupScanning });
    this.scanning = findUnused(this.app, ALL_EXT)
      .then((fs) => {
        this.unused = new Set(fs.map((f) => f.path));
      })
      .finally(() => {
        this.scanning = null;
        this.rebuild();
      });
    return this.scanning;
  }

  private isIgnored(f: TFile): boolean {
    return this.host.cleanupIgnored().has(f.path);
  }

  refreshIgnored(): void {
    // 先让 vault 的改名事件把选中路径更新完。
    queueMicrotask(() => this.rebuild());
  }

  private rebuild(): void {
    if (!this.grid) return;
    const all = allImages(this.app, this.exts());
    const showIgnored = this.filter === "ignored" || all.some((f) => this.isIgnored(f));
    const option = this.filterSel.querySelector('option[value="ignored"]');
    if (showIgnored && !option) this.filterSel.createEl("option", { value: "ignored", text: t.libraryIgnored });
    if (!showIgnored) option?.remove();
    this.filterSel.value = this.filter;
    this.refs = new Map();
    for (const targets of Object.values(this.app.metadataCache.resolvedLinks))
      for (const p of Object.keys(targets)) this.refs.set(p, (this.refs.get(p) ?? 0) + 1);
    // 文件夹下拉：有图的文件夹（连上级）
    const folders = new Set<string>();
    for (const f of all) for (let p = folderOf(f.path); p; p = folderOf(p)) folders.add(p);
    const want = [...folders].sort((a, b) => a.localeCompare(b));
    const noteFile = this.note ? this.app.vault.getAbstractFileByPath(this.note) : null;
    if (this.note && !(noteFile instanceof TFile)) this.note = "";
    const cur = noteFile instanceof TFile ? noteFile : this.host.lastNote();
    const opts: [string, string][] = [["", t.libraryAllFolders], ...(cur ? [[NOTE_OPT, t.libraryThisNote(cur.basename)] as [string, string]] : []), ...want.map((p): [string, string] => [p, p])];
    const have = Array.from(this.folderSel.options);
    if (have.length !== opts.length || opts.some(([v, l], i) => have[i].value !== v || have[i].text !== l)) {
      this.folderSel.empty();
      for (const [v, l] of opts) this.folderSel.createEl("option", { value: v, text: l });
    }
    if (this.folder && !folders.has(this.folder)) this.folder = "";
    this.folderSel.value = this.note ? NOTE_OPT : this.folder;
    this.contentEl.toggleClass("is-note", !!this.note);
    for (const s of this.ordered) s.disabled = !!this.note;

    const words = this.q.toLowerCase().split(/\s+/).filter(Boolean);
    const source = noteFile instanceof TFile ? noteImages(this.app, noteFile, this.exts()) : all;
    let skipped = 0;
    let list = source.filter((f) => {
      if (this.folder && !f.path.startsWith(this.folder + "/")) return false;
      if (words.length && !words.every((w) => f.path.toLowerCase().includes(w))) return false;
      if (this.filter === "ignored") return this.isIgnored(f);
      if (this.filter === "unused") {
        if (!this.unused?.has(f.path)) return false;
        if (this.isIgnored(f)) {
          skipped++;
          return false;
        }
      }
      if (this.filter === "used") return (this.refs.get(f.path) ?? 0) > 0;
      return true;
    });
    const by: Record<Sort, (a: TFile, b: TFile) => number> = {
      new: (a, b) => b.stat.mtime - a.stat.mtime,
      old: (a, b) => a.stat.mtime - b.stat.mtime,
      big: (a, b) => b.stat.size - a.stat.size,
      small: (a, b) => a.stat.size - b.stat.size,
      name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
      refs: (a, b) => (this.refs.get(b.path) ?? 0) - (this.refs.get(a.path) ?? 0),
    };
    const cmp = (a: TFile, b: TFile): number => by[this.sort](a, b) || a.path.localeCompare(b.path);
    const keyOf = (f: TFile): string => {
      if (this.group === "folder") return folderOf(f.path) || "/";
      if (this.group === "type") return f.extension.toUpperCase();
      const d = new Date(f.stat.mtime);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    };
    const entries: Entry[] = [];
    if (this.note) {
      // 本篇笔记：按在笔记里出现的先后，不分组
      for (const f of list) entries.push({ kind: "img", file: f });
    } else if (this.group === "none") {
      list.sort(cmp);
      for (const f of list) entries.push({ kind: "img", file: f });
    } else {
      const groups = new Map<string, TFile[]>();
      for (const f of list) {
        const k = keyOf(f);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k)!.push(f);
      }
      const keys = [...groups.keys()].sort((a, b) => (this.group === "month" ? b.localeCompare(a) : a.localeCompare(b)));
      list = [];
      for (const k of keys) {
        const fs = groups.get(k)!.sort(cmp);
        entries.push({ kind: "head", text: k, count: fs.length });
        for (const f of fs) entries.push({ kind: "img", file: f });
        list.push(...fs);
      }
    }
    this.list = list;
    const live = new Set((this.filter === "ignored" || this.filter === "unused" ? list : all).map((f) => f.path));
    for (const p of [...this.selected]) if (!live.has(p)) this.selected.delete(p);
    this.order = this.order.filter((p) => this.selected.has(p));
    if (this.focus && !live.has(this.focus)) this.focus = null;
    if (this.anchor && !live.has(this.anchor)) this.anchor = null;
    if (this.picking && !this.selected.size) this.setPicking(false);
    this.grid.setEntries(entries);
    const total = list.reduce((s, f) => s + f.stat.size, 0);
    this.countEl.setText((this.kind === "other" ? t.otherCount : t.libraryCount)(list.length, fmtSize(total)));
    this.renderBanner(list, total, skipped);
    this.renderDetail();
  }

  private renderBanner(list: TFile[], total: number, skipped: number): void {
    const b = this.banner;
    if (this.scanning) return;
    b.empty();
    if (this.filter !== "unused" && this.filter !== "ignored") return void b.hide();
    b.show();
    const other = this.kind === "other";
    if (this.filter === "ignored") return void b.createSpan({ text: t.libraryIgnoredCount(list.length, other) });
    if (list.length) b.createSpan({ text: (other ? t.otherFound : t.cleanupFound)(list.length, fmtSize(total)) });
    else if (!skipped) b.createSpan({ text: other ? t.otherNone : t.cleanupNone });
    if (skipped) b.createEl("button", { cls: "ggi-lib-show-ignored", text: t.libraryIgnoredCount(skipped, other) }).addEventListener("click", () => this.setFilter("ignored"));
    if (!list.length) return;
    b.createSpan({ cls: "ggi-lib-banner-hint", text: this.permanent() ? t.cleanupPermanentHint : t.cleanupTrashHint });
    b.createEl("button", { cls: "mod-warning ggi-lib-trash-all", text: this.permanent() ? t.cleanupDelete(list.length) : t.cleanupTrash(list.length) }).addEventListener("click", () =>
      this.trash(list.slice(), true),
    );
  }

  private picked(): TFile[] {
    return this.list.filter((f) => this.selected.has(f.path));
  }

  /** 测试用：直接选中 */
  selectPaths(paths: string[]): void {
    if (!paths.length) this.setPicking(false);
    this.selected = new Set(paths);
    this.order = paths.slice();
    this.focus = paths.length ? paths[paths.length - 1] : null;
    this.anchor = this.focus;
    this.grid.restyle();
    this.renderDetail();
  }

  private setPicking(on: boolean): void {
    this.picking = on;
    this.contentEl.toggleClass("is-picking", on);
  }

  /** 触屏长按：没在多选就进入多选、加上这张；已经在多选就弹菜单 */
  private longPress(f: TFile): void {
    if (this.picking) {
      if (!this.selected.has(f.path)) this.click(f, new MouseEvent("click"));
      const r = this.contentEl.querySelector(`.ggi-tile[data-path="${CSS.escape(f.path)}"]`)?.getBoundingClientRect();
      this.contextMenu(new MouseEvent("contextmenu", { clientX: r ? r.left + r.width / 2 : 0, clientY: r ? r.top + r.height / 2 : 0 }));
      return;
    }
    this.setPicking(true);
    if (!this.selected.has(f.path)) {
      this.selected.add(f.path);
      this.order.push(f.path);
    }
    this.focus = this.anchor = f.path;
    this.grid.restyle();
    this.renderDetail();
  }

  private click(f: TFile, e: MouseEvent): void {
    const multi = e.metaKey || e.ctrlKey || this.picking;
    if (e.shiftKey && this.anchor) {
      const a = this.list.findIndex((x) => x.path === this.anchor);
      const b = this.list.indexOf(f);
      if (a >= 0 && b >= 0) {
        const range = this.list.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.path);
        if (!multi) this.selected.clear();
        for (const p of range) this.selected.add(p);
        this.order = [...this.selected];
      }
    } else if (multi) {
      if (this.selected.delete(f.path)) this.order = this.order.filter((p) => p !== f.path);
      else {
        this.selected.add(f.path);
        this.order.push(f.path);
      }
      this.anchor = f.path;
    } else {
      this.selected = new Set([f.path]);
      this.order = [f.path];
      this.anchor = f.path;
    }
    this.focus = this.selected.has(f.path) ? f.path : (this.order[this.order.length - 1] ?? null);
    if (this.picking && !this.selected.size) this.setPicking(false);
    this.grid.restyle();
    this.renderDetail();
  }

  private srcOf(f: TFile): string {
    if (/^(heic|heif|tiff?)$/i.test(f.extension)) return cachedTile(f)?.url ?? "";
    return this.app.vault.getResourcePath(f);
  }

  private view(f: TFile): void {
    if (this.isOther(f)) return void this.openFile(f);
    const items = this.list.map((x) => ({ src: this.srcOf(x), alt: x.name }));
    const img = createEl("img", { attr: { src: this.srcOf(f), alt: f.name } });
    openImageViewer(img, "ggi-lightbox", { close: t.closeImage, rotate: t.rotateView }, undefined, { items, index: Math.max(0, this.list.indexOf(f)) });
  }

  private renderDetail(): void {
    const d = this.detail;
    d.empty();
    const picked = this.picked();
    if (picked.length === 0) {
      d.addClass("is-empty");
      const other = this.kind === "other";
      d.createDiv({ cls: "ggi-lib-hint", text: Platform.isMobile ? (other ? t.otherPickHintTouch : t.libraryPickHintTouch) : other ? t.otherPickHint : t.libraryPickHint });
      return;
    }
    d.removeClass("is-empty");
    const actions = (files: TFile[]): void => {
      const box = d.createDiv({ cls: "ggi-lib-actions" });
      const btn = (text: string, cls: string, run: () => void): void => {
        box.createEl("button", { cls, text, attr: { type: "button" } }).addEventListener("click", run);
      };
      const other = files.some((f) => this.isOther(f));
      if (other) {
        if (files.length === 1) btn(t.libraryOpen, "mod-cta ggi-lib-open", () => this.openFile(files[0]));
      } else btn(t.libraryInsert, "mod-cta ggi-lib-insert", () => void this.insert(files));
      btn(files.length > 1 ? t.libraryRenameMany : t.libraryRename, "ggi-lib-rename", () => this.rename(files));
      btn(t.libraryMove, "ggi-lib-move", () => this.move(files));
      if (!other) btn(t.batchOpen, "ggi-lib-batch", () => new BatchModal(this.app, this.host.convertOpts(), { kind: "files", files }, null, this.host.nameTemplate()).open());
      this.ignoreActions(files, btn);
      btn(this.permanent() ? t.libraryDelete : t.libraryTrash, "mod-warning ggi-lib-trash", () => this.trash(files));
    };
    if (picked.length > 1) {
      const size = picked.reduce((s, f) => s + f.stat.size, 0);
      d.createDiv({ cls: "ggi-lib-multi", text: (this.kind === "other" ? t.otherSelected : t.librarySelected)(picked.length, fmtSize(size)) });
      const strip = d.createDiv({ cls: "ggi-lib-strip" });
      for (const f of picked.slice(0, 12)) {
        const src = cachedTile(f)?.url;
        if (src) strip.createEl("img", { attr: { src, alt: "" } });
      }
      actions(picked);
      d.createEl("button", { cls: "ggi-lib-clear", text: t.libraryClear, attr: { type: "button" } }).addEventListener("click", () => this.selectPaths([]));
      return;
    }
    const f = picked[0];
    const pv = d.createDiv({ cls: "ggi-lib-preview" });
    const meta = createDiv({ cls: "ggi-lib-meta" });
    if (this.isOther(f)) {
      pv.addClass("is-file");
      fileIcon(pv, iconFor(f.extension), f.extension).addEventListener("click", () => this.openFile(f));
    } else {
      // 先放已经有的缩略图，大图加载好再换上：选图时预览不会先空一下（GitHub #13）
      const full = this.srcOf(f);
      const thumb = cachedTile(f)?.url;
      const im = pv.createEl("img", { attr: { src: thumb && thumb !== full ? thumb : full, alt: "" } });
      if (thumb && thumb !== full && full) {
        const pre = new Image();
        pre.onload = () => {
          if (im.isConnected) im.src = full;
        };
        pre.src = full;
      }
      im.addEventListener("click", () => this.view(f));
      const dim = knownSize(f);
      const dimEl = meta.createDiv({ text: dim ? `${dim[0]} × ${dim[1]}` : "" });
      if (!dim)
        im.addEventListener("load", () => {
          // 先放的是缩略图时，它的尺寸不算：等换成大图再读
          if (im.naturalWidth && im.getAttribute("src") === full) dimEl.setText(`${im.naturalWidth} × ${im.naturalHeight}`);
        });
    }
    d.createDiv({ cls: "ggi-lib-name", text: f.name });
    d.appendChild(meta);
    meta.createDiv({ text: fmtSize(f.stat.size) });
    meta.createDiv({ text: new Date(f.stat.mtime).toLocaleString() });
    meta.createDiv({ cls: "ggi-lib-path", text: folderOf(f.path) || "/" });
    actions([f]);
    // 看本篇笔记时这篇的引用排在前面
    const refs = refsOf(this.app, f).sort((a, b) => Number(b.note.path === this.note) - Number(a.note.path === this.note));
    const head = d.createDiv({ cls: "ggi-lib-refs-head", text: t.libraryRefs(new Set(refs.map((r) => r.note.path)).size) });
    if (!refs.length) head.setText(this.isIgnored(f) ? t.libraryIgnoredNoRefs : this.unused?.has(f.path) || this.unused === null ? t.libraryNoRefs : t.libraryMentioned);
    const ul = d.createDiv({ cls: "ggi-lib-refs" });
    for (const r of refs) {
      const a = ul.createEl("a", { cls: "ggi-lib-ref", attr: { href: "#", "data-path": r.note.path, "data-line": String(r.line) } });
      a.createSpan({ cls: "ggi-lib-ref-name", text: r.note.basename });
      a.createSpan({ cls: "ggi-lib-ref-line", text: t.libraryLine(r.line + 1) });
      a.addEventListener("click", (e) => {
        e.preventDefault();
        void this.jump(r);
      });
    }
  }

  /** 其他附件：Obsidian 能看的（PDF、音视频）在新标签页打开，别的交给系统默认程序 */
  private openFile(f: TFile): void {
    const app = this.app as unknown as { viewRegistry?: { isExtensionRegistered(e: string): boolean }; openWithDefaultApp?(p: string): void };
    if (app.viewRegistry?.isExtensionRegistered(f.extension.toLowerCase()) || !app.openWithDefaultApp) void this.app.workspace.getLeaf("tab").openFile(f);
    else app.openWithDefaultApp(f.path);
  }

  /** 打开笔记并跳到那一行（笔记已经开着就切过去） */
  async jump(r: Ref): Promise<void> {
    let leaf: WorkspaceLeaf | null = null;
    this.app.workspace.iterateAllLeaves((l) => {
      if (!leaf && l.view.getViewType() === "markdown" && (l.view as MarkdownView).file === r.note) leaf = l;
    });
    const target: WorkspaceLeaf = leaf ?? this.app.workspace.getLeaf("tab");
    await target.openFile(r.note, { active: true, eState: { line: r.line } });
    const v = target.view as MarkdownView;
    if (v.getViewType() === "markdown" && v.getMode() === "source") {
      v.editor.setCursor({ line: r.line, ch: 0 });
      v.editor.scrollIntoView({ from: { line: r.line, ch: 0 }, to: { line: r.line, ch: 0 } }, true);
    }
  }

  private ignoreActions(files: TFile[], add: (text: string, cls: string, run: () => void) => void): void {
    const eligible = files.filter((f) => !this.isIgnored(f) && (this.refs.get(f.path) ?? 0) === 0);
    const ignored = files.filter((f) => this.isIgnored(f));
    const update = (items: TFile[], ignore: boolean): void => {
      const change = ignore ? addIgnored : removeIgnored;
      this.host.setCleanupIgnored(change([...this.host.cleanupIgnored()], items.map((f) => f.path)));
      new Notice(ignore ? t.libraryIgnoreDone : t.libraryUnignoreDone);
    };
    if (eligible.length) add(t.libraryIgnore, "ggi-lib-ignore", () => update(eligible, true));
    if (ignored.length) add(t.libraryUnignore, "ggi-lib-unignore", () => update(ignored, false));
  }

  private contextMenu(e: MouseEvent): void {
    const files = this.picked();
    if (!files.length) return;
    const m = new Menu();
    const other = files.some((f) => this.isOther(f));
    if (!other) m.addItem((i) => i.setTitle(t.libraryInsert).setIcon("image-plus").onClick(() => void this.insert(files)));
    if (files.length === 1)
      m.addItem((i) =>
        other
          ? i.setTitle(t.libraryOpen).setIcon("file-symlink").onClick(() => this.openFile(files[0]))
          : i.setTitle(t.view).setIcon("maximize-2").onClick(() => this.view(files[0])),
      );
    m.addItem((i) => i.setTitle(files.length > 1 ? t.libraryRenameMany : t.libraryRename).setIcon("pencil").onClick(() => this.rename(files)));
    m.addItem((i) => i.setTitle(t.libraryMove).setIcon("folder-input").onClick(() => this.move(files)));
    if (!other) m.addItem((i) => i.setTitle(t.batchOpen).setIcon("layers").onClick(() => new BatchModal(this.app, this.host.convertOpts(), { kind: "files", files }, null, this.host.nameTemplate()).open()));
    this.ignoreActions(files, (text, _cls, run) => m.addItem((i) => i.setTitle(text).setIcon("eye-off").onClick(run)));
    if (files.length === 1) this.app.workspace.trigger("file-menu", m, files[0], "gogoga-image-library", this.leaf);
    m.addItem((i) =>
      i
        .setTitle(this.permanent() ? t.libraryDelete : t.libraryTrash)
        .setIcon("trash-2")
        .setWarning(true)
        .onClick(() => this.trash(files)),
    );
    m.showAtMouseEvent(e);
  }

  private permanent(): boolean {
    return (this.app.vault as unknown as { getConfig(k: string): unknown }).getConfig("trashOption") === "none";
  }

  /** 插入到最近用的笔记光标处 */
  async insert(files: TFile[]): Promise<void> {
    const mv = await this.host.lastMarkdown();
    if (!mv?.file) return void new Notice(t.libraryNoNote);
    // 按点选的先后
    const sorted = [...files].sort((a, b) => this.order.indexOf(a.path) - this.order.indexOf(b.path));
    new InsertModal(this.app, mv, sorted, true).open();
  }

  /** 移到回收站（被引用的先确认） */
  trash(files: TFile[], fromCleanup = false): void {
    if (!files.length) return;
    const used = files.filter((f) => (this.refs.get(f.path) ?? 0) > 0).length;
    const o = files.some((f) => this.isOther(f));
    new ConfirmModal(this.app, this.permanent() ? (o ? t.otherDeleteConfirm : t.libraryDeleteConfirm)(files.length) : (o ? t.otherTrashConfirm : t.libraryTrashConfirm)(files.length), used ? (o ? t.otherTrashUsed : t.libraryTrashUsed)(used) : this.permanent() ? t.cleanupPermanentHint : t.cleanupTrashHint, this.permanent() ? t.libraryDelete : t.libraryTrash, async () => {
      let n = 0;
      for (const f of files) {
        try {
          await this.app.fileManager.trashFile(f);
          n++;
        } catch (err) {
          console.error("[gogoga-image] trash failed", f.path, err);
        }
      }
      if (fromCleanup || this.unused) for (const f of files) this.unused?.delete(f.path);
      new Notice(this.permanent() ? (o ? t.otherDeleted : t.cleanupDeleted)(n) : (o ? t.otherTrashed : t.cleanupTrashed)(n));
    }).open();
  }

  rename(files: TFile[]): void {
    if (files.length === 1) {
      const f = files[0];
      new PromptModal(this.app, t.libraryRename, f.basename, null, async (v) => {
        const base = sanitize(v);
        if (!base || base === f.basename) return;
        const to = (folderOf(f.path) ? folderOf(f.path) + "/" : "") + `${base}.${f.extension}`;
        if (this.app.vault.getAbstractFileByPath(to)) return void new Notice(t.libraryExists);
        await moveImage(this.app, f, to);
      }).open();
      return;
    }
    const sorted = [...files].sort((a, b) => this.order.indexOf(a.path) - this.order.indexOf(b.path));
    new PromptModal(this.app, t.libraryRenameMany, t.libraryRenameDefault, t.libraryRenameDesc, async (tpl) => {
      if (!tpl.trim()) return;
      let i = 0;
      let n = 0;
      for (const f of sorted) {
        i++;
        const base = sanitize(renderName(tpl, { note: "", date: new Date(f.stat.mtime), orig: f.basename }, i));
        if (!base || base === f.basename) continue;
        const dir = folderOf(f.path);
        let to = (dir ? dir + "/" : "") + `${base}.${f.extension}`;
        for (let k = 2; this.app.vault.getAbstractFileByPath(to); k++) to = (dir ? dir + "/" : "") + `${base}-${k}.${f.extension}`;
        await moveImage(this.app, f, to);
        n++;
      }
      new Notice((sorted.some((f) => this.isOther(f)) ? t.otherRenamed : t.libraryRenamed)(n));
    }).open();
  }

  move(files: TFile[]): void {
    const folders = this.app.vault
      .getAllLoadedFiles()
      .filter((f): f is TFolder => f instanceof TFolder && !f.isRoot())
      .map((f) => f.path)
      .sort();
    const start = files.length === 1 ? folderOf(files[0].path) : "";
    new PromptModal(this.app, t.libraryMove, start, t.libraryMoveDesc, async (v) => {
      const dir = v.trim().replace(/^\/+|\/+$/g, "").split("/").filter((s) => s && s !== "." && s !== "..").join("/");
      let n = 0;
      for (const f of files) {
        if (folderOf(f.path) === dir) continue;
        let to = (dir ? dir + "/" : "") + f.name;
        for (let k = 2; this.app.vault.getAbstractFileByPath(to); k++) to = (dir ? dir + "/" : "") + `${f.basename}-${k}.${f.extension}`;
        await moveImage(this.app, f, to);
        n++;
      }
      new Notice((files.some((f) => this.isOther(f)) ? t.otherMoved : t.libraryMoved)(n, dir || "/"));
    }, folders).open();
  }
}

/** 一行输入框的小对话框（改名、挪到哪个文件夹） */
export class PromptModal extends Modal {
  constructor(
    app: ItemView["app"],
    private readonly title: string,
    private readonly value: string,
    private readonly desc: string | null,
    private readonly done: (v: string) => Promise<void>,
    private readonly suggest: string[] = [],
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-prompt");
    this.titleEl.setText(this.title);
    const c = this.contentEl;
    if (this.desc) c.createDiv({ cls: "ggi-prompt-desc", text: this.desc });
    const input = c.createEl("input", { cls: "ggi-prompt-input", attr: { type: "text", spellcheck: "false" } });
    input.value = this.value;
    // 候选（文件夹）：用 Obsidian 自己的建议列表，样式跟主题走、能用方向键选（系统 datalist 又小又丑，GitHub #13）
    const sg = this.suggest.length ? new ListSuggest(this.app, input, this.suggest, () => void ok()) : null;
    let busy = false;
    const ok = async (): Promise<void> => {
      if (busy) return;
      busy = true;
      try {
        await this.done(input.value);
        this.close();
      } catch (err) {
        console.error("[gogoga-image]", err);
        new Notice(String(err));
        busy = false;
      }
    };
    new Setting(c)
      .addButton((b) => b.setButtonText(t.cancel).onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(t.ok)
          .setCta()
          .onClick(() => void ok()),
      );
    input.addEventListener("keydown", (e) => {
      // 建议列表开着时 Enter 是选这一项，不是确定
      if (e.key === "Enter" && !e.isComposing && !sg?.shown) {
        e.preventDefault();
        void ok();
      }
    });
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** 输入框下面的建议列表：包含输入的字（不分大小写）就列出来，空着列全部；打的字不是已有的一项时它排第一 */
class ListSuggest extends AbstractInputSuggest<string> {
  shown = false;

  constructor(
    app: App,
    private readonly input: HTMLInputElement,
    private readonly items: string[],
    private readonly submit: () => void,
  ) {
    super(app, input);
    this.limit = 200;
  }

  protected getSuggestions(query: string): string[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.items;
    const hits = this.items.filter((s) => s.toLowerCase().includes(q));
    // 打的是新文件夹：它排第一个（默认高亮的那个），直接按 Enter 还是打的这个，不会被换成已有的文件夹
    return hits.some((s) => s.toLowerCase() === q) ? hits : [query.trim(), ...hits];
  }

  renderSuggestion(value: string, el: HTMLElement): void {
    el.setText(value || "/");
  }

  selectSuggestion(value: string): void {
    // 选的就是框里已经写着的（打完字直接 Enter）：当成确定
    if (value === this.input.value.trim()) {
      this.close();
      this.submit();
      return;
    }
    this.setValue(value);
    this.input.dispatchEvent(new Event("input"));
    this.close();
  }

  open(): void {
    super.open();
    this.shown = true;
  }

  close(): void {
    super.close();
    this.shown = false;
  }
}

export class ConfirmModal extends Modal {
  constructor(
    app: ItemView["app"],
    private readonly title: string,
    private readonly desc: string,
    private readonly okText: string,
    private readonly run: () => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-confirm");
    this.titleEl.setText(this.title);
    this.contentEl.createDiv({ cls: "ggi-prompt-desc", text: this.desc });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText(t.cancel).onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(this.okText)
          .setWarning()
          .setClass("ggi-confirm-ok")
          .onClick(async () => {
            b.setDisabled(true);
            await this.run();
            this.close();
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
