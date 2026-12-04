/**
 * 清理未引用的图片：先列清单（缩略图、路径、大小），勾选后按 Obsidian 的删除设置移走。
 * 宁可多留：Obsidian 记下的链接之外，笔记、白板、Base 里只要原文提到文件名也算引用；
 * 标注图的原图（标注图元数据里记着）也留着，不然以后不能接着改标注。
 */

import { type App, Modal, Notice, Setting, TFile } from "obsidian";
import { mentions } from "../core/remote";
import { readPngText } from "../core/png-meta";
import { META_KEY, parseAnnot } from "../core/shapes";
import { t } from "../i18n";

export const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);
const TEXT_EXT = new Set(["md", "canvas", "base", "excalidraw", "html", "txt"]);

export async function findUnused(app: App): Promise<TFile[]> {
  const files = app.vault.getFiles();
  const used = new Set<string>();
  for (const targets of Object.values(app.metadataCache.resolvedLinks)) for (const p of Object.keys(targets)) used.add(p);
  let cand = files.filter((f) => IMAGE_EXT.has(f.extension.toLowerCase()) && !used.has(f.path));
  if (cand.length === 0) return [];
  // 原文里提到文件名的也算（白板、HTML 写法、插件自己的格式）
  for (const f of files) {
    if (!TEXT_EXT.has(f.extension.toLowerCase())) continue;
    const text = await app.vault.cachedRead(f);
    cand = cand.filter((c) => !mentions(text, c.path));
    if (cand.length === 0) return [];
  }
  // 标注图的原图：标注图的名字以原图名开头（原图名-标注.png），读它的元数据看 src
  const pngs = files.filter((f) => f.extension.toLowerCase() === "png");
  const keep = new Set<string>();
  for (const c of cand) {
    for (const p of pngs) {
      if (p === c || !p.basename.startsWith(c.basename + "-")) continue;
      try {
        const d = parseAnnot(readPngText(new Uint8Array(await app.vault.readBinary(p)), META_KEY));
        if (d?.src === c.path) keep.add(c.path);
      } catch {
        /* 读不出就算了 */
      }
    }
  }
  return cand.filter((c) => !keep.has(c.path)).sort((a, b) => a.path.localeCompare(b.path));
}

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export class CleanupModal extends Modal {
  private files: TFile[] = [];
  private picked = new Set<string>();
  private busy = false;

  constructor(app: App) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-cleanup");
    this.titleEl.setText(t.cleanupTitle);
    this.contentEl.createDiv({ cls: "ggi-cl-status", text: t.cleanupScanning });
    void findUnused(this.app).then((fs) => {
      this.files = fs;
      this.picked = new Set(fs.map((f) => f.path));
      this.render();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }

  /** 测试用 */
  state(): { files: string[]; picked: string[] } {
    return { files: this.files.map((f) => f.path), picked: [...this.picked] };
  }

  private permanent(): boolean {
    return (this.app.vault as unknown as { getConfig(k: string): unknown }).getConfig("trashOption") === "none";
  }

  private render(): void {
    const c = this.contentEl;
    c.empty();
    if (this.files.length === 0) {
      c.createDiv({ cls: "ggi-cl-status", text: t.cleanupNone });
      new Setting(c).addButton((b) => b.setButtonText(t.close).onClick(() => this.close()));
      return;
    }
    const total = this.files.reduce((s, f) => s + f.stat.size, 0);
    const head = c.createDiv({ cls: "ggi-cl-head" });
    head.createDiv({ cls: "ggi-cl-status", text: t.cleanupFound(this.files.length, fmtSize(total)) });
    const all = head.createEl("label", { cls: "ggi-cl-all" });
    const allBox = all.createEl("input", { attr: { type: "checkbox" } });
    all.appendText(t.cleanupAll);
    const list = c.createDiv({ cls: "ggi-cl-list" });
    const boxes: HTMLInputElement[] = [];
    const go = c.createDiv({ cls: "ggi-cl-foot" });
    go.createDiv({ cls: "ggi-cl-hint", text: this.permanent() ? t.cleanupPermanentHint : t.cleanupTrashHint });
    const cancel = go.createEl("button", { text: t.cancel, attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    const btn = go.createEl("button", { cls: "mod-warning ggi-cl-go", attr: { type: "button" } });
    const sync = (): void => {
      const n = this.picked.size;
      btn.setText(this.permanent() ? t.cleanupDelete(n) : t.cleanupTrash(n));
      btn.disabled = n === 0;
      allBox.checked = n === this.files.length;
      allBox.indeterminate = n > 0 && n < this.files.length;
    };
    allBox.addEventListener("change", () => {
      this.picked = allBox.checked ? new Set(this.files.map((f) => f.path)) : new Set();
      boxes.forEach((b) => (b.checked = allBox.checked));
      sync();
    });
    for (const f of this.files) {
      const row = list.createEl("label", { cls: "ggi-cl-row" });
      const box = row.createEl("input", { attr: { type: "checkbox", "data-path": f.path } });
      box.checked = this.picked.has(f.path);
      boxes.push(box);
      box.addEventListener("change", () => {
        if (box.checked) this.picked.add(f.path);
        else this.picked.delete(f.path);
        sync();
      });
      row.createEl("img", { cls: "ggi-cl-thumb", attr: { src: this.app.vault.getResourcePath(f), loading: "lazy", alt: "" } });
      const info = row.createDiv({ cls: "ggi-cl-info" });
      const name = info.createEl("a", { cls: "ggi-cl-name", text: f.name, attr: { href: "#" } });
      name.addEventListener("click", (e) => {
        e.preventDefault();
        void this.app.workspace.getLeaf("tab").openFile(f);
      });
      info.createDiv({ cls: "ggi-cl-path", text: `${f.parent?.path && f.parent.path !== "/" ? f.parent.path + " · " : ""}${fmtSize(f.stat.size)}` });
    }
    btn.addEventListener("click", () => void this.trash());
    sync();
  }

  private async trash(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    let n = 0;
    for (const f of this.files) {
      if (!this.picked.has(f.path)) continue;
      try {
        await this.app.fileManager.trashFile(f);
        n++;
      } catch (err) {
        console.error("[gogoga-image] trash failed", f.path, err);
      }
    }
    new Notice(this.permanent() ? t.cleanupDeleted(n) : t.cleanupTrashed(n));
    this.close();
  }
}

export function isImage(f: unknown): f is TFile {
  return f instanceof TFile && IMAGE_EXT.has(f.extension.toLowerCase());
}
