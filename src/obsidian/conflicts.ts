/**
 * 会冲突的图片插件：也处理粘贴图片的、也改图片显示和点击的。
 * 我们照常接管（体验优先），只提示用户停用对方，不替用户停用。
 */

import { type App, Notice } from "obsidian";
import { t } from "../i18n";

const PASTE = [
  "obsidian-paste-image-rename",
  "paste-image-rename-convert",
  "image-converter",
  "obsidian-paste-png-to-jpeg",
  "hash-pasted-image",
  "image-classify-paste",
  "obsidian-custom-attachment-location",
  "obsidian-image-auto-upload-plugin",
  "obsidian-local-images-plus",
  "attachment-management",
  "unique-attachments",
];
const LAYOUT = ["image-captions", "obsidian-image-layouts", "md-image-caption", "oz-image-plugin", "awesome-image", "mousewheel-image-zoom", "image-converter", "obsidian-image-toolkit"];

export interface Found {
  id: string;
  name: string;
}

interface PluginsApi {
  enabledPlugins: Set<string>;
  manifests: Record<string, { name: string } | undefined>;
}

export function findConflicts(app: App): { paste: Found[]; layout: Found[] } {
  const p = (app as unknown as { plugins: PluginsApi }).plugins;
  const on = (ids: string[]): Found[] => ids.filter((id) => p.enabledPlugins.has(id)).map((id) => ({ id, name: p.manifests[id]?.name ?? id }));
  return { paste: on(PASTE), layout: on(LAYOUT) };
}

export function openCommunityPlugins(app: App): void {
  const s = (app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
  s?.open();
  s?.openTabById("community-plugins");
}

/** 列表写进 el（设置页、提示共用） */
export function describe(el: HTMLElement, f: { paste: Found[]; layout: Found[] }): void {
  const item = (list: Found[], why: string): void => {
    if (!list.length) return;
    const p = el.createEl("p");
    p.createEl("strong", { text: list.map((x) => x.name).join("、") });
    p.appendText(" " + why);
  };
  item(f.paste, t.conflictPaste);
  item(f.layout.filter((x) => !f.paste.some((y) => y.id === x.id)), t.conflictLayout);
}

/** 启动时：有没提示过的冲突插件就弹一个不会自己消失的提示 */
export function noticeConflicts(app: App, ignored: string[], onIgnore: (ids: string[]) => void): Notice | null {
  const f = findConflicts(app);
  const all = [...f.paste, ...f.layout].map((x) => x.id);
  if (all.every((id) => ignored.includes(id))) return null;
  const frag = createFragment((d) => {
    const box = d.createDiv({ cls: "ggi-conflict" });
    box.createEl("strong", { cls: "ggi-conflict-title", text: t.conflictTitle });
    describe(box, f);
    box.createEl("p", { text: t.conflictAdvice });
    const row = box.createDiv({ cls: "ggi-conflict-btns" });
    const open = row.createEl("button", { cls: "mod-cta", text: t.conflictOpen });
    const ignore = row.createEl("button", { text: t.conflictIgnore });
    open.addEventListener("click", (e) => {
      e.stopPropagation();
      openCommunityPlugins(app);
      notice.hide();
    });
    ignore.addEventListener("click", (e) => {
      e.stopPropagation();
      onIgnore(Array.from(new Set([...ignored, ...all])));
      notice.hide();
    });
  });
  const notice = new Notice(frag, 0);
  return notice;
}
