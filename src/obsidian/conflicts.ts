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
  "obsidian-local-images-plus",
  "attachment-management",
  "unique-attachments",
];
/** 图床插件：粘贴时传到图床。用图床的人要的是关掉我们的粘贴命名和转存（排版照用），不是停用它 */
const HOST = ["obsidian-image-auto-upload-plugin", "obsidian-imgur-plugin"];
const LAYOUT = ["image-captions", "obsidian-image-layouts", "md-image-caption", "oz-image-plugin", "awesome-image", "mousewheel-image-zoom", "image-converter", "obsidian-image-toolkit"];

export interface Found {
  id: string;
  name: string;
}

interface PluginsApi {
  enabledPlugins: Set<string>;
  manifests: Record<string, { name: string } | undefined>;
}

export interface Conflicts {
  paste: Found[];
  layout: Found[];
  /** 图床插件；我们的粘贴命名、转存网络图片都关了就不算冲突 */
  host: Found[];
}

/** uploads：本插件的粘贴命名或转存网络图片开着（和图床插件抢粘贴） */
export function findConflicts(app: App, uploads: boolean): Conflicts {
  const p = (app as unknown as { plugins: PluginsApi }).plugins;
  const on = (ids: string[]): Found[] => ids.filter((id) => p.enabledPlugins.has(id)).map((id) => ({ id, name: p.manifests[id]?.name ?? id }));
  return { paste: on(PASTE), layout: on(LAYOUT), host: uploads ? on(HOST) : [] };
}

export function hasConflicts(f: Conflicts): boolean {
  return f.paste.length + f.layout.length + f.host.length > 0;
}

export function openCommunityPlugins(app: App): void {
  const s = (app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
  s?.open();
  s?.openTabById("community-plugins");
}

/** 列表写进 el（设置页、提示共用） */
export function describe(el: HTMLElement, f: Conflicts): void {
  const item = (list: Found[], why: string): void => {
    if (!list.length) return;
    const p = el.createEl("p");
    p.createEl("strong", { text: list.map((x) => x.name).join("、") });
    p.appendText(" " + why);
  };
  item(f.paste, t.conflictPaste);
  item(f.layout.filter((x) => !f.paste.some((y) => y.id === x.id)), t.conflictLayout);
  item(f.host, t.conflictHost);
}

/** 建议：别的冲突插件建议停用；图床插件建议关掉我们的两项 */
export function advise(el: HTMLElement, f: Conflicts): void {
  if (f.paste.length + f.layout.length) el.createEl("p", { text: t.conflictAdvice });
  if (f.host.length) el.createEl("p", { text: t.conflictHostAdvice });
}

/** 启动时：有没提示过的冲突插件就弹一个不会自己消失的提示 */
export function noticeConflicts(app: App, uploads: boolean, ignored: string[], onIgnore: (ids: string[]) => void, useHost: () => void): Notice | null {
  const f = findConflicts(app, uploads);
  const all = [...f.paste, ...f.layout, ...f.host].map((x) => x.id);
  if (all.every((id) => ignored.includes(id))) return null;
  const frag = createFragment((d) => {
    const box = d.createDiv({ cls: "ggi-conflict" });
    box.createEl("strong", { cls: "ggi-conflict-title", text: t.conflictTitle });
    describe(box, f);
    advise(box, f);
    const row = box.createDiv({ cls: "ggi-conflict-btns" });
    const others = f.paste.length + f.layout.length > 0;
    const btn = (text: string, cta: boolean, run: () => void): void => {
      const el = row.createEl("button", { cls: cta ? "mod-cta" : "", text });
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        run();
        notice.hide();
      });
    };
    if (others) btn(t.conflictOpen, true, () => openCommunityPlugins(app));
    if (f.host.length) btn(t.conflictUseHost, !others, useHost);
    btn(t.conflictIgnore, false, () => onIgnore(Array.from(new Set([...ignored, ...all]))));
  });
  const notice = new Notice(frag, 0);
  return notice;
}
