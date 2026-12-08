/**
 * 「统一图片尺寸和对齐」窗（#6）：本篇（或选中的几行）里的图一起改成等宽 / 等高、同一种对齐。
 * 改动见 core/uniform.ts；笔记开着就在编辑器里一次改完（⌘Z 一步撤回），没开就直接改文件。
 */

import { type App, type Editor, MarkdownView, Modal, Notice, Setting, type TFile } from "obsidian";
import type { Align, Img } from "../core/blocks";
import { expandInline, findBlocks } from "../core/blocks";
import { type SizeMode, uniform, type UniformOpts } from "../core/uniform";
import { t } from "../i18n";
import { defaultAlign, imgSrc } from "./render";

type SizeChoice = "none" | SizeMode;
type AlignChoice = "none" | Align;

/** 上次用的值（同一次启动里记着） */
const last: { size: SizeChoice; width: number | null; height: number; align: AlignChoice } = { size: "width", width: null, height: 300, align: "none" };

/** 读一张图的原始宽高比；读不到 undefined */
function loadRatio(src: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const im = activeDocument.createElement("img");
    const done = (v: number | undefined) => {
      window.clearTimeout(timer);
      resolve(v);
    };
    const timer = window.setTimeout(() => done(undefined), 8000);
    im.onload = () => done(im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : undefined);
    im.onerror = () => done(undefined);
    im.src = src;
  });
}

/** 笔记开着的编辑器（实时预览、源码模式）；没开 null */
function editorOf(app: App, file: TFile): Editor | null {
  let ed: Editor | null = null;
  app.workspace.iterateAllLeaves((leaf) => {
    if (!ed && leaf.view instanceof MarkdownView && leaf.view.file === file && leaf.view.getMode() === "source") ed = leaf.view.editor;
  });
  return ed;
}

/** 范围里图片最常见的宽度（等宽的默认值） */
function commonWidth(lines: string[], range?: { from: number; to: number }): number | null {
  const ex = expandInline(lines);
  const count = new Map<number, number>();
  for (const b of findBlocks(ex.lines)) {
    if (b.imgs.length !== 1 || b.imgs[0].width === undefined) continue;
    const l = ex.map[b.start];
    if (range && (l < range.from || l > range.to)) continue;
    count.set(b.imgs[0].width, (count.get(b.imgs[0].width) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [w, n] of count) if (best === null || n > (count.get(best) ?? 0)) best = w;
  return best;
}

export class UniformModal extends Modal {
  private ratios = new Map<string, number | undefined>();
  private summary!: HTMLElement;
  private okBtn: HTMLButtonElement | null = null;
  private size: SizeChoice = last.size;
  private width = 600;
  private height = last.height;
  private align: AlignChoice = last.align;

  constructor(
    app: App,
    private readonly file: TFile,
    /** 只改这几行（原文行号，含两头）；不给是整篇 */
    private readonly range?: { from: number; to: number },
  ) {
    super(app);
  }

  private async text(): Promise<string> {
    return editorOf(this.app, this.file)?.getValue() ?? (await this.app.vault.cachedRead(this.file));
  }

  async onOpen(): Promise<void> {
    this.modalEl.addClass("ggi-uniform");
    this.titleEl.setText(this.range ? t.uniformTitleSel : t.uniformTitle);
    const lines = (await this.text()).split("\n");
    this.width = last.width ?? commonWidth(lines, this.range) ?? 600;
    const c = this.contentEl;

    let valueSetting: Setting;
    new Setting(c).setName(t.uniformSize).addDropdown((d) =>
      d
        .addOptions({ none: t.uniformKeep, width: t.uniformWidth, height: t.uniformHeight })
        .setValue(this.size)
        .onChange((v) => {
          this.size = v as SizeChoice;
          refreshValue();
          void this.update();
        }),
    );
    let input: HTMLInputElement;
    valueSetting = new Setting(c).addText((tx) => {
      input = tx.inputEl;
      tx.inputEl.type = "number";
      tx.inputEl.min = "16";
      tx.inputEl.addClass("ggi-uniform-value");
      tx.onChange((v) => {
        const n = Math.round(Number(v));
        if (!Number.isFinite(n) || n < 16) return;
        if (this.size === "height") this.height = n;
        else this.width = n;
        void this.update();
      });
    });
    const refreshValue = () => {
      valueSetting.settingEl.toggle(this.size !== "none");
      valueSetting.setName(this.size === "height" ? t.uniformHeightPx : t.uniformWidthPx);
      input.value = String(this.size === "height" ? this.height : this.width);
    };
    refreshValue();
    new Setting(c).setName(t.uniformAlign).addDropdown((d) =>
      d
        .addOptions({ none: t.uniformKeep, left: t.alignLeft, center: t.alignCenter, right: t.alignRight })
        .setValue(this.align)
        .onChange((v) => {
          this.align = v as AlignChoice;
          void this.update();
        }),
    );
    this.summary = c.createDiv({ cls: "ggi-prompt-desc ggi-uniform-summary" });
    new Setting(c)
      .addButton((b) => b.setButtonText(t.cancel).onClick(() => this.close()))
      .addButton((b) => {
        this.okBtn = b.buttonEl;
        b.setButtonText(t.uniformApply)
          .setCta()
          .setClass("ggi-uniform-ok")
          .onClick(() => void this.apply());
      });
    await this.update();
  }

  private opts(): UniformOpts {
    return {
      size: this.size === "none" ? undefined : { mode: this.size, value: this.size === "height" ? this.height : this.width },
      align: this.align === "none" ? undefined : this.align,
      defAlign: defaultAlign(activeDocument.body),
      range: this.range,
    };
  }

  /** 等高要先读出各张图的原始比例 */
  private async loadRatios(lines: string[]): Promise<void> {
    const ex = expandInline(lines);
    const todo: Promise<void>[] = [];
    for (const b of findBlocks(ex.lines)) {
      if (b.imgs.length !== 1) continue;
      const src = imgSrc(this.app, b.imgs[0], this.file.path);
      if (!src || this.ratios.has(src)) continue;
      this.ratios.set(src, undefined);
      todo.push(loadRatio(src).then((r) => void this.ratios.set(src, r)));
    }
    await Promise.all(todo);
  }

  private ratio = (img: Img): number | undefined => {
    const src = imgSrc(this.app, img, this.file.path);
    return src ? this.ratios.get(src) : undefined;
  };

  private async compute() {
    const lines = (await this.text()).split("\n");
    if (this.size === "height") await this.loadRatios(lines);
    return uniform(lines, this.opts(), this.ratio);
  }

  private async update(): Promise<void> {
    const r = await this.compute();
    const parts = [t.uniformSummary(r.total, r.changed)];
    if (r.inRow) parts.push(t.uniformInRow(r.inRow));
    if (r.keptAlign) parts.push(t.uniformKeptAlign(r.keptAlign));
    if (r.noRatio) parts.push(t.uniformNoRatio(r.noRatio));
    this.summary.setText(parts.join(t.uniformSep));
    this.okBtn?.toggleAttribute("disabled", r.changed === 0);
  }

  private async apply(): Promise<void> {
    last.size = this.size;
    last.width = this.width;
    last.height = this.height;
    last.align = this.align;
    const r = await this.compute();
    if (r.changed === 0) return this.close();
    const ed = editorOf(this.app, this.file);
    if (ed) {
      // 一次改完，⌘Z 一步撤回；只换动过的行
      const n = ed.lineCount();
      const end = (l: number) => ({ line: l, ch: ed.getLine(l).length });
      const changes = r.edits.map((e) => {
        if (e.from === e.to) return { from: end(e.from - 1), text: "\n" + e.lines.join("\n") };
        if (e.lines.length > 0) return { from: { line: e.from, ch: 0 }, to: end(e.to - 1), text: e.lines.join("\n") };
        if (e.to < n) return { from: { line: e.from, ch: 0 }, to: { line: e.to, ch: 0 }, text: "" };
        return { from: end(e.from - 1), to: end(e.to - 1), text: "" };
      });
      ed.transaction({ changes });
    } else {
      await this.app.vault.process(this.file, (data) => {
        // 打开窗口后文件被改过：按现在的内容重算
        const now = uniform(data.split("\n"), this.opts(), this.ratio);
        return now.lines.join("\n");
      });
    }
    new Notice(t.uniformDone(r.changed));
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
