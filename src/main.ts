import { type App, debounce, MarkdownView, Notice, Plugin, PluginSettingTab, Setting, TFile } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { t } from "./i18n";
import { livePreviewImages, makeBlocksField, refreshEffect } from "./obsidian/live-preview";
import { readingProcessor } from "./obsidian/reading";
import { bumpImageEpoch, markImageChanged, setCaptionAlt } from "./obsidian/render";
import { DEFAULT_TEMPLATE } from "./core/naming";
import { localizeNote, onPasteOrDrop, type PasteOpts } from "./obsidian/paste";
import type { CompressFormat, CompressQuality } from "./obsidian/compress";
import { CleanupModal } from "./obsidian/cleanup";
import { initThumbs, pruneThumbs, stopThumbs, thumbCount } from "./obsidian/thumbs";
import { initOrigins, pruneOrigins, renameOrigin, stopOrigins } from "./obsidian/origins";
import { backupUsage, initBackups, pruneBackups, renameBackup, stopBackups } from "./obsidian/backups";
import { fmtSize } from "./obsidian/cleanup";
import { describe, findConflicts, noticeConflicts, openCommunityPlugins } from "./obsidian/conflicts";
import { EDITABLE } from "./obsidian/files";
import { WidgetHost } from "./obsidian/widget";
import { editHistory, renameEdits } from "./obsidian/edit-history";

interface Settings {
  live: boolean;
  reading: boolean;
  captionAlt: boolean;
  paste: boolean;
  template: string;
  conflictCheck: boolean;
  conflictIgnored: string[];
  annotColor: string;
  annotSize: number;
  annotRecent: string[];
  localize: boolean;
  compress: CompressFormat;
  quality: CompressQuality;
  thumbs: boolean;
  lastSeenVersion: string;
}

const DEFAULTS: Settings = {
  live: true,
  reading: true,
  captionAlt: false,
  paste: true,
  template: DEFAULT_TEMPLATE,
  conflictCheck: true,
  conflictIgnored: [],
  annotColor: "#e5373b",
  annotSize: 1,
  annotRecent: [],
  localize: true,
  compress: "webp",
  quality: "high",
  thumbs: true,
  lastSeenVersion: "",
};

const IMAGE_EXT = new Set([...EDITABLE, "gif", "svg", "bmp", "avif"]);

export default class GogogaImage extends Plugin {
  settings: Settings = { ...DEFAULTS };
  /** 测试用 */
  host: WidgetHost | null = null;
  conflictNotice: Notice | null = null;
  pasteOpts: PasteOpts | null = null;
  /** 测试用 */
  lastCleanup: CleanupModal | null = null;

  async onload(): Promise<void> {
    this.settings = { ...DEFAULTS, ...((await this.loadData()) as Partial<Settings> | null) };
    setCaptionAlt(this.settings.captionAlt);
    const blocksField = makeBlocksField(() => this.settings.live);
    const host = new WidgetHost(this.app, (view) => view.state.field(blocksField, false) ?? []);
    this.host = host;
    this.registerEditorExtension(livePreviewImages(host, blocksField));
    this.registerEditorExtension(editHistory((p) => {
      const f = this.app.vault.getAbstractFileByPath(p);
      return f instanceof TFile ? f : null;
    }));
    this.registerMarkdownPostProcessor(readingProcessor({ app: this.app, enabled: () => this.settings.reading }));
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
      localize: () => this.settings.localize,
      compress: () => ({ fmt: this.settings.compress, q: this.settings.quality }),
    };
    this.pasteOpts = po;
    this.registerEvent(this.app.workspace.on("editor-paste", (evt, editor, info) => onPasteOrDrop(po, evt, evt.clipboardData, editor, info)));
    this.registerEvent(this.app.workspace.on("editor-drop", (evt, editor, info) => onPasteOrDrop(po, evt, evt.dataTransfer, editor, info)));

    this.addCommand({
      id: "localize-note",
      name: t.cmdLocalize,
      editorCheckCallback: (checking, _editor, ctx) => {
        if (!ctx.file) return false;
        if (!checking) void localizeNote(po, ctx.file);
        return true;
      },
    });
    this.addCommand({ id: "cleanup-unused", name: t.cmdCleanup, callback: () => this.openCleanup() });

    // 大图缩略图、编辑前的版本（都在插件目录的 cache 里）
    const pluginDir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
    await initThumbs(this.app, pluginDir, () => this.settings.thumbs && this.settings.live);
    await initBackups(this.app, pluginDir);
    await initOrigins(this.app, pluginDir);
    this.registerEvent(this.app.vault.on("rename", (f, old) => {
      if (!(f instanceof TFile)) return;
      void renameBackup(old, f);
      void renameOrigin(old, f);
      renameEdits(old, f.path);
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
      window.setTimeout(() => {
        void pruneThumbs();
        void pruneBackups();
      }, 5000);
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
    this.conflictNotice?.hide();
    stopThumbs();
    stopBackups();
    stopOrigins();
  }

  openCleanup(): void {
    const m = new CleanupModal(this.app);
    this.lastCleanup = m;
    m.open();
  }

  /** 有会冲突的图片插件就提示一次（不再提示的除外） */
  checkConflicts(): void {
    if (!this.settings.conflictCheck) return;
    this.conflictNotice?.hide();
    this.conflictNotice = noticeConflicts(this.app, this.settings.conflictIgnored, (ids) => {
      this.settings.conflictIgnored = ids;
      void this.saveData(this.settings);
    });
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    setCaptionAlt(this.settings.captionAlt);
    this.refreshAll();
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
    const toggle = (name: string, desc: string, key: "live" | "reading" | "captionAlt" | "paste" | "conflictCheck" | "localize" | "thumbs") =>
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

    new Setting(el).setName(t.headPaste).setHeading();
    toggle(t.settingsPaste, t.settingsPasteDesc, "paste");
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
    toggle(t.settingsLocalize, t.settingsLocalizeDesc, "localize");
    const quality = (): Setting =>
      new Setting(el)
        .setName(t.settingsQuality)
        .setClass("ggi-set-quality")
        .addDropdown((d) =>
          d
            .addOptions({ high: t.qualityHigh, medium: t.qualityMedium, low: t.qualityLow })
            .setValue(s.quality)
            .onChange(async (v) => {
              s.quality = v as CompressQuality;
              await this.plugin.saveData(s);
            }),
        );
    let q: Setting | null = null;
    new Setting(el)
      .setName(t.settingsCompress)
      .setDesc(t.settingsCompressDesc)
      .addDropdown((d) =>
        d
          .addOptions({ off: t.compressOff, jpeg: t.compressJpeg, webp: t.compressWebp })
          .setValue(s.compress)
          .onChange(async (v) => {
            s.compress = v as CompressFormat;
            await this.plugin.saveData(s);
            q?.settingEl.toggle(s.compress !== "off");
          }),
      );
    q = quality();
    q.settingEl.toggle(s.compress !== "off");

    new Setting(el).setName(t.headTidy).setHeading();
    toggle(t.settingsThumbs, t.settingsThumbsDesc, "thumbs").addButton((b) =>
      b.setButtonText(t.thumbsClear(thumbCount())).onClick(async () => {
        const n = await pruneThumbs(true);
        new Notice(t.thumbsCleared(n));
        b.setButtonText(t.thumbsClear(thumbCount()));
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
    new Setting(el).setName(t.headOther).setHeading();
    toggle(t.settingsConflict, t.settingsConflictDesc, "conflictCheck");
    const f = findConflicts(this.app);
    const box = el.createDiv({ cls: "ggi-conflict-setting" });
    if (f.paste.length + f.layout.length === 0) box.createEl("p", { text: t.conflictNone });
    else {
      describe(box, f);
      new Setting(box).addButton((b) => b.setButtonText(t.conflictOpen).onClick(() => openCommunityPlugins(this.app)));
    }
  }
}
