/**
 * 从图片库插入：先挑图（缩略图网格、搜名字，点几张就按点的先后并排），再选对齐、环绕、写题注，一次插好。
 * 图片库里选好了再点「插入到笔记」的，不再挑，直接到选项这一步。
 */

import { type Editor, type MarkdownView, Modal, Notice, Platform, setIcon, type TFile } from "obsidian";
import type { Align, Wrap } from "../core/blocks";
import { buildInsert, ROW_MAX } from "../core/insert";
import { t } from "../i18n";
import { fmtSize, IMAGE_EXT } from "./cleanup";
import { ImageGrid } from "./grid";
import { knownSize } from "./tiles";
import { defaultAlign } from "./render";

export class InsertModal extends Modal {
  private picked: TFile[];
  // 打开时按默认对齐（主题可以把默认改成居中）
  private a: Align = defaultAlign(activeDocument.body);
  private wrap: Wrap | null = null;
  private cap = "";
  private grid: ImageGrid | null = null;
  private go!: HTMLButtonElement;
  private wrapRow!: HTMLElement;
  private q = "";
  private segs: { row: HTMLElement; get: () => string }[] = [];

  constructor(
    app: Modal["app"],
    private readonly mv: MarkdownView,
    preset: TFile[] = [],
    /** 从图片库来的：图已经挑好了 */
    private readonly picked0 = false,
  ) {
    super(app);
    this.picked = preset.slice();
  }

  /** 测试用 */
  state(): { picked: string[]; a: Align; wrap: Wrap | null; cap: string; shown: string[] } {
    return { picked: this.picked.map((f) => f.path), a: this.a, wrap: this.wrap, cap: this.cap, shown: this.grid?.files().map((f) => f.path) ?? [] };
  }

  /** 测试用 */
  set(o: { picked?: string[]; a?: Align; wrap?: Wrap | null; cap?: string }): void {
    if (o.picked) this.picked = o.picked.map((p) => this.app.vault.getFileByPath(p)).filter((f): f is TFile => !!f);
    if (o.a) this.a = o.a;
    if (o.wrap !== undefined) this.wrap = o.wrap;
    if (o.cap !== undefined) this.cap = o.cap;
    this.sync();
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-insert");
    if (this.picked0) this.modalEl.addClass("is-picked");
    if (Platform.isPhone) this.modalEl.addClass("is-phone");
    this.titleEl.setText(t.insertTitle);
    const c = this.contentEl;
    if (!this.picked0) {
      const search = c.createEl("input", { cls: "ggi-insert-search", attr: { type: "search", placeholder: t.librarySearch, spellcheck: "false" } });
      search.addEventListener("input", () => {
        this.q = search.value;
        this.fill();
      });
      this.grid = new ImageGrid(c, {
        tile: Platform.isPhone ? 96 : 120,
        selected: (f) => this.picked.includes(f),
        order: (f) => {
          const i = this.picked.indexOf(f);
          return i >= 0 && this.picked.length > 1 ? i + 1 : null;
        },
        sub: (f) => {
          const d = knownSize(f);
          return (d ? `${d[0]}×${d[1]} · ` : "") + fmtSize(f.stat.size);
        },
        onClick: (f) => {
          const i = this.picked.indexOf(f);
          if (i >= 0) this.picked.splice(i, 1);
          else this.picked.push(f);
          this.sync();
        },
        onDblClick: (f) => {
          if (!this.picked.includes(f)) this.picked.push(f);
          this.insert();
        },
      });
      this.grid.el.addClass("ggi-insert-grid");
      // 手机上自动聚焦会弹出键盘盖住半屏
      if (!Platform.isMobile) window.setTimeout(() => search.focus(), 0);
    }
    const opts = c.createDiv({ cls: "ggi-insert-opts" });
    const seg = <T extends string>(label: string, items: [T, string, string][], get: () => T, set: (v: T) => void): HTMLElement => {
      const row = opts.createDiv({ cls: "ggi-insert-row" });
      row.createSpan({ cls: "ggi-insert-label", text: label });
      const g = row.createDiv({ cls: "ggi-seg" });
      for (const [v, text, icon] of items) {
        const b = g.createEl("button", { cls: "ggi-seg-btn", attr: { type: "button", "data-v": v, "aria-label": text } });
        if (icon) setIcon(b, icon);
        else b.setText(text);
        b.addEventListener("click", () => {
          set(v);
          this.sync();
        });
      }
      this.segs.push({ row, get });
      return row;
    };
    seg<Align>(
      t.insertAlign,
      [
        ["left", t.alignLeft, "align-left"],
        ["center", t.alignCenter, "align-center"],
        ["right", t.alignRight, "align-right"],
      ],
      () => (this.wrap ? ("" as Align) : this.a),
      (v) => {
        this.a = v;
        this.wrap = null;
      },
    ).addClass("ggi-insert-align");
    this.wrapRow = seg<"none" | Wrap>(
      t.insertWrap,
      [
        ["none", t.unwrap, ""],
        ["left", t.wrapLeft, "panel-left"],
        ["right", t.wrapRight, "panel-right"],
      ],
      () => this.wrap ?? "none",
      (v) => (this.wrap = v === "none" ? null : v),
    );
    this.wrapRow.addClass("ggi-insert-wrap");
    const capRow = opts.createDiv({ cls: "ggi-insert-row" });
    capRow.createSpan({ cls: "ggi-insert-label", text: t.caption });
    const cap = capRow.createEl("input", { cls: "ggi-insert-cap", attr: { type: "text", placeholder: t.insertCapPlaceholder } });
    cap.value = this.cap;
    cap.addEventListener("input", () => (this.cap = cap.value));
    const foot = c.createDiv({ cls: "ggi-insert-foot" });
    foot.createDiv({ cls: "ggi-insert-hint", text: t.insertHint(ROW_MAX) });
    foot.createEl("button", { text: t.cancel, attr: { type: "button" } }).addEventListener("click", () => this.close());
    this.go = foot.createEl("button", { cls: "mod-cta ggi-insert-go", attr: { type: "button" } });
    this.go.addEventListener("click", () => this.insert());
    this.scope.register(["Mod"], "Enter", (e) => {
      e.preventDefault();
      this.insert();
      return false;
    });
    if (this.picked0) {
      this.scope.register([], "Enter", (e) => {
        if (e.isComposing) return true;
        e.preventDefault();
        this.insert();
        return false;
      });
      if (!Platform.isMobile) window.setTimeout(() => cap.focus(), 0);
    }
    this.fill();
    this.sync();
  }

  onClose(): void {
    this.grid?.destroy();
    this.contentEl.empty();
  }

  private fill(): void {
    if (!this.grid) return;
    const words = this.q.toLowerCase().split(/\s+/).filter(Boolean);
    const fs = this.app.vault
      .getFiles()
      .filter((f) => IMAGE_EXT.has(f.extension.toLowerCase()) && !/^(heic|heif|tiff?)$/i.test(f.extension))
      .filter((f) => words.every((w) => f.path.toLowerCase().includes(w)))
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
    this.grid.setEntries(fs.map((file) => ({ kind: "img", file })));
  }

  private sync(): void {
    const n = this.picked.length;
    this.go.setText(n > 1 ? t.insertGoN(n) : t.insertGo);
    this.go.disabled = n === 0;
    // 环绕只对单张
    this.wrapRow.toggle(n <= 1);
    if (n > 1) this.wrap = null;
    for (const { row, get } of this.segs) {
      const v = get();
      for (const b of Array.from(row.querySelectorAll<HTMLElement>(".ggi-seg-btn"))) b.toggleClass("is-active", b.dataset.v === v);
    }
    this.grid?.restyle();
  }

  insert(): void {
    if (!this.picked.length) return;
    const note = this.mv.file;
    if (!note) return void new Notice(t.libraryNoNote);
    const links = this.picked.map((f) => "!" + this.app.fileManager.generateMarkdownLink(f, note.path));
    // 选的就是默认对齐：不写，跟着默认走
    const a = this.wrap || this.a === defaultAlign(activeDocument.body) ? undefined : this.a;
    const lines = buildInsert(links, { a, wrap: this.wrap ?? undefined, cap: this.cap });
    insertLines(this.mv.editor, lines);
    this.close();
    // 从图片库插入时笔记可能在别的标签页后面（手机上一定是）：切过去，看得到插进去的图
    void this.app.workspace.revealLeaf(this.mv.leaf).then(() => {
      // 手机上聚焦编辑器会弹出键盘，挡住刚插进去的图
      this.app.workspace.setActiveLeaf(this.mv.leaf, { focus: !Platform.isMobile });
      if (!Platform.isMobile) this.mv.editor.focus();
    });
  }
}

/** 在光标处插几行（自成一段：光标前后有字就各补换行） */
export function insertLines(editor: Editor, lines: string[]): void {
  const from = editor.getCursor("from");
  const to = editor.getCursor("to");
  const before = editor.getLine(from.line).slice(0, from.ch);
  const after = editor.getLine(to.line).slice(to.ch);
  editor.replaceSelection((before.trim() ? "\n" : "") + lines.join("\n") + (after.trim() ? "\n" : ""));
}
