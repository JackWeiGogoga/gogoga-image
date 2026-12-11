/**
 * 文件名模板里有 {输入}（{prompt}）时，粘贴、拖入后先弹这个框让人填一段文字（#9）。
 * 一次几张只问一次；回车确定，Esc、点「跳过」或者留空 = 这段空着（模板里它连同多出来的分隔符一起去掉）
 */

import { type App, Modal, Setting } from "obsidian";
import { t } from "../i18n";

class InputModal extends Modal {
  private value = "";
  private done = false;

  constructor(
    app: App,
    private readonly count: number,
    private readonly preview: (input: string) => string,
    private readonly resolve: (input: string) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ggi-input-modal");
    this.titleEl.setText(this.count > 1 ? t.inputTitleMany(this.count) : t.inputTitle);
    const c = this.contentEl;
    const input = c.createEl("input", { type: "text", cls: "ggi-input-field", attr: { placeholder: t.inputPlaceholder } });
    const hint = c.createDiv({ cls: "ggi-input-preview" });
    const sync = (): void => {
      this.value = input.value;
      hint.setText(t.inputPreview(this.preview(this.value)));
    };
    input.addEventListener("input", sync);
    input.addEventListener("keydown", (ev) => {
      if (ev.isComposing || ev.key !== "Enter") return;
      ev.preventDefault();
      this.finish(this.value);
    });
    sync();
    new Setting(c)
      .addButton((b) => b.setButtonText(t.inputSkip).onClick(() => this.finish("")))
      .addButton((b) =>
        b
          .setButtonText(t.inputOk)
          .setCta()
          .onClick(() => this.finish(this.value)),
      );
    window.setTimeout(() => input.focus(), 0);
  }

  private finish(v: string): void {
    this.done = true;
    this.resolve(v.trim());
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
    // Esc、点遮罩关掉：当没填
    if (!this.done) this.resolve("");
  }
}

/** 问一段文字；preview(输入) 给出按模板会起成的文件名，框里跟着显示 */
export function askInput(app: App, count: number, preview: (input: string) => string): Promise<string> {
  return new Promise((resolve) => new InputModal(app, count, preview, resolve).open());
}
