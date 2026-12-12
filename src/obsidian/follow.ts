/**
 * 笔记改名、挪动后，它的附件跟着走（B 站 sgzswljqb：想用它替代 Attachment Management）。
 * 只动「明显是按这篇笔记生成的」附件，免得误伤：
 * - 只被这一篇笔记引用（别的笔记、白板也在用的不动）；
 * - 文件名能对上「用旧笔记名套命名模板」才换成新笔记名，手动起的名字不碰；
 * - 保存位置模板跟笔记有关（{笔记名}、{笔记文件夹}、./ 开头；没写就看 Obsidian 的附件位置是不是 ./ 开头）、
 *   附件正好在旧笔记对应的位置，才挪到新位置；挪空的旧文件夹删掉。
 * 关了「粘贴、拖入图片时按模板命名」就不管（交给别的附件插件）。改完提示一次。
 */

import { type App, Notice, TFile, TFolder } from "obsidian";
import { folderForNote, renameForNote } from "../core/naming";
import { t } from "../i18n";
import { ATTACH_EXT, IMAGE_EXT } from "./cleanup";
import { folderOf } from "./files";
import { moveImage } from "./move";

export interface FollowOpts {
  app: App;
  enabled: () => boolean;
  template: () => string;
  folder: () => string;
}

/** 笔记的名字（不带扩展名）和所在文件夹 */
function noteOf(path: string): { note: string; noteFolder: string } {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return { note: name.replace(/\.md$/i, ""), noteFolder: folderOf(path) };
}

/** 保存位置模板；设置里没写就用 Obsidian 的附件位置（只有 ./ 开头的跟笔记有关） */
function folderTemplate(o: FollowOpts): string {
  const own = o.folder().trim();
  if (own) return own;
  const v = (o.app.vault as unknown as { getConfig(k: string): unknown }).getConfig("attachmentFolderPath");
  const cfg = typeof v === "string" ? v : "";
  return cfg.startsWith("./") || cfg === "." ? cfg : "";
}

/** 只被这一篇笔记引用：别的笔记、白板里有它就不算 */
async function onlyUsedBy(app: App, f: TFile, note: string): Promise<boolean> {
  for (const [src, targets] of Object.entries(app.metadataCache.resolvedLinks)) if (targets[f.path] && src !== note) return false;
  const needle = JSON.stringify(f.path).slice(1, -1);
  for (const c of app.vault.getFiles()) if (c.extension === "canvas" && (await app.vault.cachedRead(c)).includes(needle)) return false;
  return true;
}

/** 目标位置被占了：名字后面加 -2、-3 */
function freePath(app: App, folder: string, base: string, ext: string, self: TFile): string {
  const at = (b: string) => (folder ? `${folder}/${b}.${ext}` : `${b}.${ext}`);
  let p = at(base);
  for (let i = 2; app.vault.getAbstractFileByPath(p) && app.vault.getAbstractFileByPath(p) !== self; i++) p = at(`${base}-${i}`);
  return p;
}

/** 一篇笔记从 oldPath 改成 note.path 之后：挪它的附件，返回挪了几个 */
export async function followNote(o: FollowOpts, note: TFile, oldPath: string): Promise<number> {
  const { app } = o;
  const old = noteOf(oldPath);
  const now = noteOf(note.path);
  if (old.note === now.note && old.noteFolder === now.noteFolder) return 0;
  const tpl = o.template();
  const ftpl = folderTemplate(o);
  const targets = Object.keys(app.metadataCache.resolvedLinks[note.path] ?? {});
  const emptied = new Set<string>();
  let n = 0;
  for (const p of targets) {
    const f = app.vault.getAbstractFileByPath(p);
    if (!(f instanceof TFile) || !(IMAGE_EXT.has(f.extension.toLowerCase()) || ATTACH_EXT.has(f.extension.toLowerCase()))) continue;
    const base = renameForNote(tpl, f.basename, old.note, now.note);
    const cur = folderOf(f.path);
    const folder = folderForNote(ftpl, cur, old, now);
    if (base === null && folder === null) continue;
    if (!(await onlyUsedBy(app, f, note.path))) continue;
    const target = freePath(app, folder ?? cur, base ?? f.basename, f.extension, f);
    if (target === f.path) continue;
    try {
      await moveImage(app, f, target, { path: note.path, staleFolder: old.noteFolder });
      n++;
      if (folder !== null) emptied.add(cur);
    } catch (err) {
      console.error("[gogoga-image] follow note rename failed", f.path, err);
    }
  }
  // 挪空了的旧文件夹删掉（只删空的；往上一层也空了一起删，到笔记所在文件夹为止）
  for (const dir of emptied) {
    let d = dir;
    while (d && d !== old.noteFolder && d !== now.noteFolder) {
      const folder = app.vault.getAbstractFileByPath(d);
      if (!(folder instanceof TFolder) || folder.children.length) break;
      await app.fileManager.trashFile(folder);
      d = folderOf(d);
    }
  }
  return n;
}

/**
 * 接到 vault 的 rename 事件上：笔记（.md）改名、挪动先攒着，等 Obsidian 把链接、索引更新完再一起处理
 * （挪整个文件夹时一下来很多条，合成一次提示）
 */
export function followRenames(o: FollowOpts): (file: unknown, oldPath: string) => void {
  const queue = new Map<TFile, string>();
  let timer = 0;
  const flush = async (): Promise<void> => {
    const jobs = [...queue];
    queue.clear();
    let n = 0;
    for (const [f, old] of jobs) if (f.parent) n += await followNote(o, f, old);
    if (n) new Notice(t.followMoved(n), 4000);
  };
  return (file, oldPath) => {
    if (!(file instanceof TFile) || file.extension !== "md" || !o.enabled()) return;
    // 同一篇连着改了两次：记最早的旧路径
    if (!queue.has(file)) queue.set(file, oldPath);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), 800);
  };
}
