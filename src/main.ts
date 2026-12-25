import { type App, debounce, type Editor, MarkdownView, Notice, Plugin, PluginSettingTab, Setting, TFile } from "obsidian";
import { initWhatsNew } from "./shared/whatsnew";
import { WHATS_NEW } from "./whatsnew-data";
import type { EditorView } from "@codemirror/view";
import { t } from "./i18n";
import { livePreviewImages, makeBlocksField, refreshEffect } from "./obsidian/live-preview";
import { layoutSig, readingProcessor } from "./obsidian/reading";
import { readingMenuHandler } from "./obsidian/reading-menu";
import { clickViewHandler } from "./obsidian/click-view";
import { bumpImageEpoch, markImageChanged, setCaptionAlt } from "./obsidian/render";
import { DEFAULT_TEMPLATE } from "./core/naming";
import { followRenames } from "./obsidian/follow";
import { hookAttachCommand, localize, localizeNote, onPasteOrDrop, type PasteOpts, savePastedFile, savePastedFor } from "./obsidian/paste";
import { type EditCallbacks, type EditItem, editItems } from "./obsidian/edit-items";
import { savedNotice } from "./obsidian/edit-modal";
import { type ConvertOpts, legacyQuality, legacyTarget, type LimitMode, type Target } from "./core/convert";
import { BatchModal } from "./obsidian/batch";
import { deleteIgnored, normalizeIgnored, pruneIgnored, renameIgnored } from "./core/cleanup-ignore";
import { type Filter, LIBRARY_VIEW, type LibraryPrefs, LibraryView } from "./obsidian/library";
import { InsertModal } from "./obsidian/insert-modal";
import { hookExcalidraw } from "./obsidian/excalidraw";
import { UniformModal } from "./obsidian/uniform-modal";
import { expandInline, findBlocks, setVideos, videosOn } from "./core/blocks";
import { initTiles, pruneTiles, stopTiles, tileCount } from "./obsidian/tiles";
import { initThumbs, pruneThumbs, stopThumbs, thumbCount } from "./obsidian/thumbs";
import { initOrigins, pruneOrigins, renameOrigin, stopOrigins } from "./obsidian/origins";
import { backupUsage, initBackups, pruneBackups, renameBackup, stopBackups } from "./obsidian/backups";
import { fmtSize } from "./obsidian/cleanup";
import { advise, describe, findConflicts, hasConflicts, noticeConflicts, openCommunityPlugins } from "./obsidian/conflicts";
import { EDITABLE } from "./obsidian/files";
import { WidgetHost } from "./obsidian/widget";
import { editHistory, renameEdits } from "./obsidian/edit-history";

type CaptionSize = "small" | "normal" | "large" | "xlarge";
const CAPTION_SIZES: CaptionSize[] = ["small", "normal", "large", "xlarge"];

interface Settings {
  live: boolean;
  reading: boolean;
  captionAlt: boolean;
  /** 题注用斜体 */
  captionItalic: boolean;
  /** 题注字号：small 比正文小一号（默认）、normal 和正文一样、large、xlarge */
  captionSize: CaptionSize;
  /** 没设对齐的图片默认居中（不装 gogoga 主题也能用；主题的「图片居中」开着也算） */
  centerDefault: boolean;
  paste: boolean;
  template: string;
  /** 粘贴、拖入时按这个模板写题注（#17）；空 = 不写 */
  captionTemplate: string;
  conflictCheck: boolean;
  conflictIgnored: string[];
  annotColor: string;
  annotSize: number;
  annotRecent: string[];
  localize: boolean;
  /** 转成什么格式（旧版叫「粘贴时压缩」，键名沿用） */
  compress: Target;
  /** 1～100（旧版是 high / medium / low，读入时换算） */
  quality: number;
  /** JPG、WebP 也转 */
  lossy: boolean;
  limitMode: LimitMode;
  limitPx: number;
  /** 保存文件夹模板；空 = 跟着 Obsidian 的附件位置 */
  folder: string;
  /** 粘贴、拖入后的显示宽度（写成 |宽度）；0 = 不写 */
  pasteWidth: number;
  /** 一次粘贴、拖入几张时排成并排（一行最多 4 张） */
  pasteRow: boolean;
  /** 粘贴、拖入后压缩了的话提示省了多少（#8） */
  pasteNotice: boolean;
  thumbs: boolean;
  /** 更新后右下角提示「已更新到 x.y.z」（shared/whatsnew.ts） */
  whatsNew: boolean;
  lastSeenVersion: string;
  /** 图片库上次的筛选条件（#19），不在设置页里 */
  library?: Partial<LibraryPrefs>;
  cleanupIgnored: string[];
}

const DEFAULTS: Settings = {
  cleanupIgnored: [],
  live: true,
  reading: true,
  captionAlt: false,
  captionItalic: false,
  captionSize: "small",
  centerDefault: false,
  paste: true,
  template: DEFAULT_TEMPLATE,
  captionTemplate: "",
  conflictCheck: true,
  conflictIgnored: [],
  annotColor: "#e5373b",
  annotSize: 1,
  annotRecent: [],
  localize: true,
  compress: "webp",
  quality: 92,
  lossy: false,
  limitMode: "off",
  limitPx: 1920,
  folder: "",
  pasteWidth: 0,
  pasteRow: true,
  pasteNotice: true,
  thumbs: true,
  whatsNew: true,
  lastSeenVersion: "",
};

const IMAGE_EXT = new Set([...EDITABLE, "gif", "svg", "bmp", "avif"]);

/**
 * 给别的插件用的接口：`app.plugins.plugins["gogoga-image"].api`。
 * - savePasted / savePastedFile：按本插件的命名、转格式、保存位置存一张粘贴的图（关了「粘贴时处理」返回 null，调用方照自己的方式存）
 * - editItems：一张本地图的编辑项（和阅读视图右键里的一样），调用方放进自己的菜单
 */
export interface ImageApi {
  version: number;
  savePasted: (file: File, sourcePath: string) => Promise<string | null>;
  savePastedFile: (file: File, sourcePath: string) => Promise<TFile | null>;
  editItems: (file: TFile, cb: EditCallbacks) => EditItem[];
  savedNotice: (f: TFile) => void;
}

export default class GogogaImage extends Plugin {
  settings: Settings = { ...DEFAULTS };
  /** 测试用 */
  host: WidgetHost | null = null;
  conflictNotice: Notice | null = null;
  pasteOpts: PasteOpts | null = null;
  /** 给别的插件用的接口（gogoga Table 格子里粘图、gogoga Mind Map 节点里粘图和编辑图片），见 ImageApi */
  api: ImageApi | null = null;
  /** 最近用过的笔记（图片库「插入到笔记」插到这里） */
  lastMd: MarkdownView | null = null;

  async onload(): Promise<void> {
    const saved = (await this.loadData()) as Partial<Settings> | null;
    this.settings = { ...DEFAULTS, ...saved };
    this.settings.cleanupIgnored = normalizeIgnored(this.settings.cleanupIgnored);
    let ignored = new Set(this.settings.cleanupIgnored);
    const setCleanupIgnored = (paths: string[]): void => {
      const next = normalizeIgnored(paths);
      if (next.length === ignored.size && next.every((p) => ignored.has(p))) return;
      ignored = new Set(next);
      this.settings.cleanupIgnored = next;
      void this.saveData(this.settings);
      for (const leaf of this.app.workspace.getLeavesOfType(LIBRARY_VIEW)) {
        if (leaf.view instanceof LibraryView) leaf.view.refreshIgnored();
      }
    };
    initWhatsNew(this, {
      name: "gogoga Image",
      icon: "image",
      notes: WHATS_NEW,
      changelogUrl: {
        zh: "https://github.com/JackWeiGogoga/gogoga-image/blob/main/CHANGELOG.zh-CN.md",
        en: "https://github.com/JackWeiGogoga/gogoga-image/blob/main/CHANGELOG.md",
      },
      enabled: () => this.settings.whatsNew,
      lastSeen: () => this.settings.lastSeenVersion || undefined,
      setLastSeen: async (v) => {
        this.settings.lastSeenVersion = v;
        await this.saveData(this.settings);
      },
      // 之前没存过设置 = 新装：只记版本不弹
      fresh: saved == null,
    });
    // 旧版设置：压缩只有 off / jpeg / webp、质量是三档
    this.settings.compress = legacyTarget(this.settings.compress);
    this.settings.quality = legacyQuality(this.settings.quality);
    setCaptionAlt(this.settings.captionAlt);
    this.applyCaptionStyle();
    // 视频：开着 Media Extended 时交给它（它的播放器有倍速、时间戳笔记这些，用户装它就是为了这个）。
    // 中途开关它也跟着变：没有事件可听，隔两秒看一眼（只是查一个 Set）
    this.syncVideos(false);
    this.registerInterval(window.setInterval(() => this.syncVideos(true), 2000));
    this.registerEvent(this.app.workspace.on("window-open", (w) => this.applyCaptionStyle(w.doc)));
    const blocksField = makeBlocksField(() => this.settings.live);
    const host = new WidgetHost(this.app, (view) => view.state.field(blocksField, false) ?? []);
    this.host = host;
    this.registerEditorExtension(livePreviewImages(host, blocksField));
    this.registerEditorExtension(editHistory((p) => {
      const f = this.app.vault.getAbstractFileByPath(p);
      return f instanceof TFile ? f : null;
    }));
    const readingDrawn = this.syncReading();
    this.registerMarkdownPostProcessor(readingProcessor({ app: this.app, enabled: () => this.settings.reading, drawn: readingDrawn }));
    this.addSettingTab(new ImageSettingTab(this.app, this));

    host.annotPrefs = () => ({ color: this.settings.annotColor, size: this.settings.annotSize, recent: [...this.settings.annotRecent] });
    host.saveAnnotPrefs = (p) => {
      this.settings.annotColor = p.color;
      this.settings.annotSize = p.size;
      this.settings.annotRecent = p.recent ?? [];
      void this.saveData(this.settings);
    };

    // 粘贴、拖入图片：按模板命名、可选压缩；粘贴的文字里有网络图片就转存
    const po: PasteOpts = {
      app: this.app,
      enabled: () => this.settings.paste,
      template: () => this.settings.template,
      caption: () => this.settings.captionTemplate,
      captionAlt: () => this.settings.captionAlt,
      localize: () => this.settings.localize,
      convert: () => this.convertOpts(),
      folder: () => this.settings.folder,
      width: () => this.settings.pasteWidth,
      row: () => this.settings.pasteRow,
      notice: () => this.settings.pasteNotice,
    };
    this.pasteOpts = po;
    // 单张网络图片下载到库里（编辑 / 阅读模式右键「下载到本地」）：和整篇转存同一套命名、格式、保存位置
    host.localizeOne = async (note, url) => {
      const r = await localize(po, note, [url]);
      if (r.ok) new Notice(t.downloaded);
      return r.ok > 0;
    };
    // 阅读视图里右键图片（#3）：捕获阶段接管，先于 Obsidian 自己的文件菜单
    const readingMenu = readingMenuHandler({ app: this.app, enabled: () => this.settings.reading, widgets: host });
    this.registerDomEvent(activeDocument, "contextmenu", readingMenu, true);
    this.registerEvent(this.app.workspace.on("window-open", (w) => this.registerDomEvent(w.doc, "contextmenu", readingMenu, true)));
    // 悬停预览、图片标签页里点图片看大图（#5）；阅读视图正文里单击图片也用看大图（#15，跟设置 reading）
    const clickView = clickViewHandler({ app: this.app, reading: () => this.settings.reading });
    this.registerDomEvent(activeDocument, "click", clickView, true);
    this.registerEvent(this.app.workspace.on("window-open", (w) => this.registerDomEvent(w.doc, "click", clickView, true)));
    // 别的插件（gogoga Table 格子里粘图）调这个，按图片插件的命名、格式设置存
    this.api = {
      version: 2,
      savePasted: (file: File, sourcePath: string) => savePastedFor(po, file, sourcePath),
      savePastedFile: (file: File, sourcePath: string) => savePastedFile(po, file, sourcePath),
      editItems: (file: TFile, cb: EditCallbacks) => editItems(this.app, file, host, cb),
      savedNotice: (f: TFile) => savedNotice(f),
    };
    this.registerEvent(this.app.workspace.on("editor-paste", (evt, editor, info) => onPasteOrDrop(po, evt, evt.clipboardData, editor, info)));
    this.registerEvent(this.app.workspace.on("editor-drop", (evt, editor, info) => onPasteOrDrop(po, evt, evt.dataTransfer, editor, info)));
    // 「插入附件」（命令、手机工具栏附件按钮）插的图也按粘贴的规则改名、转格式
    this.app.workspace.onLayoutReady(() => this.register(hookAttachCommand(po)));
    // Excalidraw「标注图片」「裁剪图片」：选中的图当成光标所在的图，换成画板后连块一起改（#7）
    this.app.workspace.onLayoutReady(() => this.register(hookExcalidraw({ app: this.app, enabled: () => this.settings.live, selected: (v) => host.selectedOf(v), blocks: (v) => v.state.field(blocksField, false) ?? [] })));

    this.addCommand({
      id: "localize-note",
      name: t.cmdLocalize,
      editorCheckCallback: (checking, _editor, ctx) => {
        if (!ctx.file) return false;
        if (!checking) void localizeNote(po, ctx.file);
        return true;
      },
    });
    // 笔记的右键菜单（文件列表、标签页、笔记右上角 ⋯）：转存网络图片、批量处理这篇的图片（改名、转格式）。B 站反馈
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file, source) => {
        if (!(file instanceof TFile) || file.extension !== "md" || source === "link-context-menu") return;
        menu.addItem((i) => i.setSection("action").setTitle(t.menuLocalize).setIcon("download").onClick(() => void localizeNote(po, file)));
        menu.addItem((i) =>
          i
            .setSection("action")
            .setTitle(t.menuBatchNote)
            .setIcon("images")
            .onClick(() => new BatchModal(this.app, this.convertOpts(), { kind: "note", note: file }, file, this.settings.template).open()),
        );
        menu.addItem((i) => i.setSection("action").setTitle(t.menuUniform).setIcon("ruler").onClick(() => new UniformModal(this.app, file).open()));
      }),
    );
    // 统一图片尺寸和对齐（#6）：选了文字就只改选中的几行里的图
    this.addCommand({
      id: "uniform-images",
      name: t.cmdUniform,
      editorCheckCallback: (checking, editor, ctx) => {
        if (!ctx.file) return false;
        if (!checking) new UniformModal(this.app, ctx.file, selRange(editor)).open();
        return true;
      },
    });
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, ctx) => {
        const range = selRange(editor);
        const file = ctx.file;
        if (!range || !file || !hasImages(editor.getValue().split("\n"), range)) return;
        menu.addItem((i) => i.setSection("action").setTitle(t.menuUniformSel).setIcon("ruler").onClick(() => new UniformModal(this.app, file, range).open()));
      }),
    );
    this.addCommand({ id: "cleanup-unused", name: t.cmdCleanup, callback: () => void this.openLibrary("unused") });
    this.addCommand({ id: "open-library", name: t.cmdLibrary, callback: () => void this.openLibrary() });
    this.addCommand({ id: "batch-process", name: t.cmdBatch, callback: () => this.openBatch() });
    this.addCommand({
      id: "note-images",
      name: t.cmdNoteImages,
      checkCallback: (checking) => {
        const f = this.noteForLibrary();
        if (!f) return false;
        if (!checking) void this.openLibrary().then((v) => v?.showNote(f));
        return true;
      },
    });
    this.addCommand({
      id: "insert-from-library",
      name: t.cmdInsert,
      editorCheckCallback: (checking, _editor, ctx) => {
        if (!(ctx instanceof MarkdownView) || !ctx.file) return false;
        if (!checking) new InsertModal(this.app, ctx).open();
        return true;
      },
    });
    this.registerView(
      LIBRARY_VIEW,
      (leaf) =>
        new LibraryView(leaf, {
          convertOpts: () => this.convertOpts(),
          nameTemplate: () => this.settings.template,
          pasteOpts: () => po,
          lastMarkdown: () => this.markdownForInsert(),
          lastNote: () => this.noteForLibrary(),
          cleanupIgnored: () => ignored,
          setCleanupIgnored,
          libraryPrefs: () => this.settings.library,
          saveLibraryPrefs: (p) => {
            this.settings.library = p;
            void this.saveData(this.settings);
          },
        }),
    );
    this.addRibbonIcon("images", t.libraryTitle, () => void this.openLibrary());
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf?.view instanceof MarkdownView) this.lastMd = leaf.view;
      }),
    );

    // 大图缩略图、编辑前的版本（都在插件目录的 cache 里）
    const pluginDir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
    await initThumbs(this.app, pluginDir, () => this.settings.thumbs && this.settings.live);
    await initBackups(this.app, pluginDir);
    await initOrigins(this.app, pluginDir);
    await initTiles(this.app, pluginDir);
    // 笔记改名、挪动：按它生成的附件跟着改名、挪过去
    const follow = followRenames({ app: this.app, enabled: () => this.settings.paste, template: () => this.settings.template, folder: () => this.settings.folder });
    this.registerEvent(this.app.vault.on("rename", (f, old) => {
      if (ignored.size) setCleanupIgnored(renameIgnored(this.settings.cleanupIgnored, old, f.path));
      follow(f, old);
      if (!(f instanceof TFile)) return;
      void renameBackup(old, f);
      void renameOrigin(old, f);
      renameEdits(old, f.path);
    }));

    this.registerEvent(this.app.vault.on("delete", (f) => {
      if (ignored.size) setCleanupIgnored(deleteIgnored(this.settings.cleanupIgnored, f.path));
    }));

    // 图片改过（裁剪、标注、别处改的）：图片块重画
    const changed = debounce(() => {
      bumpImageEpoch();
      this.refreshAll();
    }, 150, true);
    this.registerEvent(this.app.vault.on("modify", (f) => {
      if (!(f instanceof TFile) || !IMAGE_EXT.has(f.extension.toLowerCase())) return;
      markImageChanged(f.path);
      changed();
    }));

    this.app.workspace.onLayoutReady(() => {
      this.checkConflicts();
      // 图改过、删了的缩略图清掉
      const cleanupTimer = window.setTimeout(() => {
        if (ignored.size) {
          const files = this.app.vault.getFiles();
          if (files.length) setCleanupIgnored(pruneIgnored(this.settings.cleanupIgnored, new Set(files.map((f) => f.path))));
        }
        void pruneThumbs();
        void pruneTiles();
        void pruneBackups();
      }, 5000);
      this.register(() => window.clearTimeout(cleanupTimer));
      // 原网址要等链接都解析完再清（不然还链着的会被当成没人用）
      let pruned = false;
      const prune = (): void => {
        if (pruned) return;
        pruned = true;
        void pruneOrigins();
      };
      this.registerEvent(this.app.metadataCache.on("resolved", prune));
      window.setTimeout(prune, 60000);
    });
  }

  onunload(): void {
    for (const d of this.docs()) d.body.removeClass("ggi-cap-italic", "ggi-center-default", ...CAPTION_SIZES.map((z) => `ggi-cap-${z}`));
    this.conflictNotice?.hide();
    stopThumbs();
    stopBackups();
    stopOrigins();
    stopTiles();
  }

  /** 保存图片时的转换设置（粘贴、拖入用；批量处理有自己的一份，默认值从这里来） */
  convertOpts(): ConvertOpts {
    const s = this.settings;
    return { target: s.compress, quality: s.quality, lossy: s.lossy, limit: { mode: s.limitMode, px: s.limitPx } };
  }

  /** 「清理未引用的图片」并进了图片库：打开图片库、筛未引用 */
  openCleanup(): void {
    void this.openLibrary("unused");
  }

  /** 打开图片库（已经开着就切过去）；返回视图（测试用） */
  async openLibrary(filter?: Filter): Promise<LibraryView | null> {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(LIBRARY_VIEW)[0];
    if (!leaf) {
      leaf = ws.getLeaf("tab");
      await leaf.setViewState({ type: LIBRARY_VIEW, active: true });
    }
    await ws.revealLeaf(leaf);
    const v = leaf.view instanceof LibraryView ? leaf.view : null;
    v?.contentEl.focus({ preventScroll: true });
    if (v && filter) v.setFilter(filter);
    return v;
  }

  /** 图片库「本篇笔记」用哪篇：前台的笔记，否则最近用过的（没加载的标签页从视图状态里读） */
  noteForLibrary(): TFile | null {
    const v = this.app.workspace.getActiveViewOfType(MarkdownView) ?? (this.lastMd?.leaf.view === this.lastMd ? this.lastMd : null);
    if (v?.file) return v.file;
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const p = (leaf.getViewState().state as { file?: unknown } | undefined)?.file;
      const f = typeof p === "string" ? this.app.vault.getAbstractFileByPath(p) : null;
      if (f instanceof TFile) return f;
    }
    return null;
  }

  /** 批量处理：有开着的笔记默认处理这篇的图 */
  openBatch(): BatchModal {
    const m = new BatchModal(this.app, this.convertOpts(), null, this.noteForBatch(), this.settings.template);
    m.open();
    return m;
  }

  /** 插入用的笔记：最近用过、还开着的；重启后没点开过的标签页还没加载（手机上常见），先加载 */
  async markdownForInsert(): Promise<MarkdownView | null> {
    const v = this.lastMd;
    if (v?.file && v.leaf.view === v && v.containerEl.isConnected) return v;
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (leaf.isDeferred) await leaf.loadIfDeferred();
      if (leaf.view instanceof MarkdownView && leaf.view.file) return leaf.view;
    }
    return null;
  }

  /** 批量处理默认的「当前笔记」：不用加载标签页，看它开着哪篇就行 */
  private noteForBatch(): TFile | null {
    const v = this.app.workspace.getActiveViewOfType(MarkdownView) ?? (this.lastMd?.leaf.view === this.lastMd ? this.lastMd : null);
    if (v?.file) return v.file;
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const p = leaf.getViewState().state?.file;
      const f = typeof p === "string" ? this.app.vault.getAbstractFileByPath(p) : null;
      if (f instanceof TFile) return f;
    }
    return null;
  }

  /** 有会冲突的图片插件就提示一次（不再提示的除外） */
  checkConflicts(): void {
    if (!this.settings.conflictCheck) return;
    this.conflictNotice?.hide();
    this.conflictNotice = noticeConflicts(this.app, this.settings, this.settings.conflictIgnored, (ids) => {
      this.settings.conflictIgnored = ids;
      void this.saveData(this.settings);
    }, () => void this.useImageHost(), () => void this.keepPastePlugin());
  }

  /** 接着用别的附件插件：粘贴、命名交给它（它还会下载网络图片的，转存也一起关），排版照用 */
  async keepPastePlugin(): Promise<void> {
    this.settings.paste = false;
    const both = findConflicts(this.app, this.settings).paste.length > 0;
    if (both) this.settings.localize = false;
    await this.saveSettings();
    new Notice(both ? t.conflictKeepDoneBoth : t.conflictKeepDone);
  }

  /** 用图床：粘贴交给图床插件，排版照用 */
  async useImageHost(): Promise<void> {
    this.settings.paste = false;
    this.settings.localize = false;
    await this.saveSettings();
    new Notice(t.conflictHostDone);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    setCaptionAlt(this.settings.captionAlt);
    this.applyCaptionStyle();
    this.refreshAll();
  }

  /** 题注样式挂在 body 上（每个窗口各一份） */
  private applyCaptionStyle(doc?: Document): void {
    const docs = doc ? [doc] : this.docs();
    for (const d of docs) {
      d.body.toggleClass("ggi-cap-italic", this.settings.captionItalic);
      // 题注字号（B 站用户反馈）：默认那档不挂类，样式表里的默认字号照旧
      for (const z of CAPTION_SIZES) d.body.toggleClass(`ggi-cap-${z}`, z !== "small" && this.settings.captionSize === z);
      d.body.toggleClass("ggi-center-default", this.settings.centerDefault);
    }
  }

  private docs(): Document[] {
    const out = new Set<Document>([document]);
    this.app.workspace.iterateAllLeaves((l) => out.add(l.view.containerEl.doc));
    return [...out];
  }

  /**
   * 阅读视图跟上排版的改动：在编辑模式改了对齐、题注（只动了注释那一行）再切到阅读视图，或者旁边的阅读视图跟着编辑器变时，
   * Obsidian 只重画变了的段落，图片那一段还是旧的排版。显示着的阅读视图排版和上次画的不一样就整篇重画
   */
  private syncReading(): () => void {
    const drawn = new WeakMap<MarkdownView, string>();
    // 阅读视图从藏着变成显示（切到阅读视图）时尺寸会变：用它当「切过来了」的信号，不依赖切换时有没有事件
    const seen = new WeakSet<HTMLElement>();
    const ro = new ResizeObserver(() => later());
    this.register(() => ro.disconnect());
    const check = (): void => {
      if (!this.settings.reading) return;
      this.app.workspace.iterateAllLeaves((leaf) => {
        const v = leaf.view;
        if (!(v instanceof MarkdownView)) return;
        const box = v.previewMode?.containerEl;
        if (box && !seen.has(box)) {
          seen.add(box);
          ro.observe(box);
        }
        if (v.getMode() !== "preview" || !v.file) return;
        // 同一个视图换了笔记会整篇重画，按笔记路径分开记
        const sig = v.file.path + "\u0004" + layoutSig(v.getViewData());
        const before = drawn.get(v);
        drawn.set(v, sig);
        // 第一次看到、换了笔记：刚整篇画过，不用重画
        if (before !== undefined && before !== sig && before.startsWith(v.file.path + "\u0004")) v.previewMode.rerender(true);
      });
    };
    const later = debounce(check, 300, true);
    // 切换模式时事件先到、视图过一会儿才变成阅读视图：马上看一次，稍后再看一次
    const now = (): void => {
      check();
      later();
    };
    this.registerEvent(this.app.workspace.on("layout-change", now));
    this.registerEvent(this.app.workspace.on("active-leaf-change", now));
    this.registerEvent(this.app.workspace.on("editor-change", later));
    this.registerEvent(this.app.vault.on("modify", later));
    // 阅读视图正在画（切到阅读视图、改了的段落重画）：画完再核对。整篇重画后排版一样，不会再重画
    const soon = debounce(check, 50, true);
    return () => soon();
  }

  /** 开着专门的视频插件就不接管视频；变了就重画 */
  private syncVideos(refresh: boolean): void {
    // 启动时看配置里开了没有（它可能还没加载完），中途开关看它加载没有
    const plugins = (this.app as App & { plugins?: { enabledPlugins?: Set<string>; plugins?: Record<string, unknown> } }).plugins;
    const on = !plugins?.enabledPlugins?.has("media-extended") && !plugins?.plugins?.["media-extended"];
    if (on === videosOn()) return;
    setVideos(on);
    if (refresh) this.refreshAll();
  }

  /** 设置改了：编辑器重算图片块，阅读视图重画 */
  refreshAll(): void {
    this.app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (!(v instanceof MarkdownView)) return;
      const cm = (v.editor as unknown as { cm?: EditorView }).cm;
      cm?.dispatch({ effects: refreshEffect.of(null) });
      v.previewMode?.rerender(true);
    });
  }
}

class ImageSettingTab extends PluginSettingTab {
  constructor(app: App, readonly plugin: GogogaImage) {
    super(app, plugin);
  }

  display(): void {
    const el = this.containerEl;
    el.empty();
    const s = this.plugin.settings;
    const toggle = (name: string, desc: string, key: "live" | "reading" | "captionAlt" | "captionItalic" | "centerDefault" | "paste" | "conflictCheck" | "localize" | "thumbs" | "pasteRow" | "pasteNotice" | "whatsNew") =>
      new Setting(el)
        .setName(name)
        .setDesc(desc)
        .addToggle((tg) =>
          tg.setValue(s[key]).onChange(async (v) => {
            s[key] = v;
            await this.plugin.saveSettings();
          }),
        );
    new Setting(el).setName(t.headLayout).setHeading();
    toggle(t.settingsLive, t.settingsLiveDesc, "live");
    toggle(t.settingsReading, t.settingsReadingDesc, "reading");
    toggle(t.settingsCaptionAlt, t.settingsCaptionAltDesc, "captionAlt");
    toggle(t.settingsCenterDefault, t.settingsCenterDefaultDesc, "centerDefault");
    toggle(t.settingsCaptionItalic, t.settingsCaptionItalicDesc, "captionItalic");
    new Setting(el)
      .setName(t.settingsCaptionSize)
      .setDesc(t.settingsCaptionSizeDesc)
      .addDropdown((d) =>
        d
          .addOptions({ small: t.captionSizeSmall, normal: t.captionSizeNormal, large: t.captionSizeLarge, xlarge: t.captionSizeXlarge })
          .setValue(s.captionSize)
          .onChange(async (v) => {
            s.captionSize = CAPTION_SIZES.includes(v as CaptionSize) ? (v as CaptionSize) : "small";
            await this.plugin.saveSettings();
          }),
      );

    new Setting(el).setName(t.headPaste).setHeading();
    toggle(t.settingsPaste, t.settingsPasteDesc, "paste");
    new Setting(el)
      .setName(t.settingsFolder)
      .setDesc(t.settingsFolderDesc)
      .addText((tx) =>
        tx
          .setPlaceholder(t.settingsFolderPlaceholder)
          .setValue(s.folder)
          .onChange(async (v) => {
            s.folder = v.trim();
            await this.plugin.saveData(s);
          }),
      );
    new Setting(el)
      .setName(t.settingsTemplate)
      .setDesc(t.settingsTemplateDesc)
      .addText((tx) =>
        tx
          .setPlaceholder(DEFAULT_TEMPLATE)
          .setValue(s.template)
          .onChange(async (v) => {
            s.template = v.trim() || DEFAULT_TEMPLATE;
            await this.plugin.saveData(s);
          }),
      );
    new Setting(el)
      .setName(t.settingsCaptionTemplate)
      .setDesc(t.settingsCaptionTemplateDesc)
      .addText((tx) =>
        tx
          .setPlaceholder(t.settingsCaptionTemplatePlaceholder)
          .setValue(s.captionTemplate)
          .onChange(async (v) => {
            s.captionTemplate = v.trim();
            await this.plugin.saveData(s);
          }),
      );
    new Setting(el)
      .setName(t.settingsPasteWidth)
      .setDesc(t.settingsPasteWidthDesc)
      .setClass("ggi-set-paste-width")
      .addText((tx) => {
        tx.inputEl.type = "number";
        tx.inputEl.min = "0";
        tx.setPlaceholder(t.settingsPasteWidthPlaceholder)
          .setValue(s.pasteWidth > 0 ? String(s.pasteWidth) : "")
          .onChange(async (v) => {
            const n = Math.round(Number(v.trim() || 0));
            if (!(n >= 0)) return;
            s.pasteWidth = n >= 16 ? Math.min(n, 9999) : 0;
            await this.plugin.saveData(s);
          });
      });
    toggle(t.settingsPasteRow, t.settingsPasteRowDesc, "pasteRow");
    toggle(t.settingsLocalize, t.settingsLocalizeDesc, "localize");
    const save = (): Promise<void> => this.plugin.saveData(s);
    const lossyRow = new Setting(el);
    const qualityRow = new Setting(el);
    const syncRows = (): void => {
      lossyRow.settingEl.toggle(s.compress !== "off");
      qualityRow.settingEl.toggle(s.compress === "jpeg" || s.compress === "webp");
    };
    const fmt = new Setting(el)
      .setName(t.settingsCompress)
      .setDesc(t.settingsCompressDesc)
      .addDropdown((d) =>
        d
          .addOptions({ off: t.compressOff, jpeg: t.compressJpeg, webp: t.compressWebp, png: t.compressPng })
          .setValue(s.compress)
          .onChange(async (v) => {
            s.compress = v as Target;
            await save();
            syncRows();
          }),
      );
    // 下拉框后面跟着两行：先建好再挪到格式这一行后面
    fmt.settingEl.after(qualityRow.settingEl);
    qualityRow.settingEl.after(lossyRow.settingEl);
    qualityRow
      .setName(t.settingsQuality)
      .setDesc(t.settingsQualityDesc)
      .setClass("ggi-set-quality")
      .addSlider((sl) =>
        sl
          .setLimits(10, 100, 1)
          .setValue(s.quality)
          .setDynamicTooltip()
          .onChange(async (v) => {
            s.quality = v;
            await save();
          }),
      );
    lossyRow
      .setName(t.settingsLossy)
      .setDesc(t.settingsLossyDesc)
      .addToggle((tg) =>
        tg.setValue(s.lossy).onChange(async (v) => {
          s.lossy = v;
          await save();
        }),
      );
    syncRows();
    let px: Setting | null = null;
    new Setting(el)
      .setName(t.settingsLimit)
      .setDesc(t.settingsLimitDesc)
      .setClass("ggi-set-limit")
      .addDropdown((d) =>
        d
          .addOptions({ off: t.limitOff, long: t.limitLong, width: t.limitWidth, height: t.limitHeight })
          .setValue(s.limitMode)
          .onChange(async (v) => {
            s.limitMode = v as LimitMode;
            await save();
            px?.settingEl.toggle(s.limitMode !== "off");
          }),
      );
    px = new Setting(el)
      .setName(t.settingsLimitPx)
      .setClass("ggi-set-limit-px")
      .addText((tx) => {
        tx.inputEl.type = "number";
        tx.inputEl.min = "16";
        tx.setValue(String(s.limitPx)).onChange(async (v) => {
          const n = Math.round(Number(v));
          if (!(n >= 16)) return;
          s.limitPx = n;
          await save();
        });
      });
    px.settingEl.toggle(s.limitMode !== "off");
    toggle(t.settingsPasteNotice, t.settingsPasteNoticeDesc, "pasteNotice");
    new Setting(el).addButton((b) => b.setButtonText(t.batchOpen).onClick(() => this.plugin.openBatch()));

    new Setting(el).setName(t.headTidy).setHeading();
    toggle(t.settingsThumbs, t.settingsThumbsDesc, "thumbs").addButton((b) =>
      b.setButtonText(t.thumbsClear(thumbCount() + tileCount())).onClick(async () => {
        const n = (await pruneThumbs(true)) + (await pruneTiles(true));
        new Notice(t.thumbsCleared(n));
        b.setButtonText(t.thumbsClear(thumbCount() + tileCount()));
      }),
    );
    const bu = backupUsage();
    new Setting(el)
      .setName(t.settingsBackups)
      .setDesc(t.settingsBackupsDesc)
      .addButton((b) =>
        b.setButtonText(t.backupsClear(bu.n, fmtSize(bu.bytes))).onClick(async () => {
          const n = await pruneBackups(true);
          new Notice(t.backupsCleared(n));
          const u = backupUsage();
          b.setButtonText(t.backupsClear(u.n, fmtSize(u.bytes)));
        }),
      );
    new Setting(el)
      .setName(t.settingsCleanup)
      .setDesc(t.settingsCleanupDesc)
      .addButton((b) => b.setButtonText(t.cleanupOpen).onClick(() => this.plugin.openCleanup()));
    new Setting(el)
      .setName(t.libraryTitle)
      .setDesc(t.settingsLibraryDesc)
      .addButton((b) => b.setButtonText(t.libraryOpen).onClick(() => void this.plugin.openLibrary()));
    new Setting(el).setName(t.headOther).setHeading();
    toggle(t.settingsWhatsNew, t.settingsWhatsNewDesc, "whatsNew");
    toggle(t.settingsConflict, t.settingsConflictDesc, "conflictCheck");
    const f = findConflicts(this.app, this.plugin.settings);
    const box = el.createDiv({ cls: "ggi-conflict-setting" });
    if (!hasConflicts(f)) box.createEl("p", { text: t.conflictNone });
    else {
      describe(box, f);
      advise(box, f);
      const s = new Setting(box);
      if (f.paste.length + f.layout.length) s.addButton((b) => b.setButtonText(t.conflictOpen).onClick(() => openCommunityPlugins(this.app)));
      if (f.paste.length) s.addButton((b) => b.setButtonText(t.conflictKeepPaste).onClick(async () => {
        await this.plugin.keepPastePlugin();
        this.display();
      }));
      if (f.host.length) s.addButton((b) => b.setButtonText(t.conflictUseHost).onClick(async () => {
        await this.plugin.useImageHost();
        this.display();
      }));
    }
  }
}

/** 编辑器里选中的几行（含两头）；没选东西 undefined */
function selRange(editor: Editor): { from: number; to: number } | undefined {
  if (!editor.somethingSelected()) return undefined;
  const a = editor.getCursor("from").line;
  const b = editor.getCursor("to");
  // 选到下一行开头（三击选行）不算那一行
  const to = b.ch === 0 && b.line > a ? b.line - 1 : b.line;
  return { from: a, to };
}

/** 这几行里有没有图片块 */
function hasImages(lines: string[], range: { from: number; to: number }): boolean {
  const ex = expandInline(lines);
  return findBlocks(ex.lines).some((b) => ex.map[b.start] <= range.to && ex.map[b.metaLine ?? b.end - 1] >= range.from);
}
