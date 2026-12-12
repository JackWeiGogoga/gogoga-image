/**
 * 挪动、改名图片（图片库、批量换格式用）：文件挪过去，再把笔记、白板里指向它的链接改掉。
 * 不用 fileManager.renameFile：「自动更新链接」关着时它每张都弹确认框，批量时没法用；链接按我们自己的规则改（core/relink），
 * 原来怎么写（只写文件名、完整路径、相对路径、wiki 还是 md）就怎么写。
 * 链接的位置在挪之前从 metadataCache 取（挪之后旧路径就解析不到了），改的时候核对原文还在那个位置。
 */

import { type App, MarkdownView, normalizePath, TFile } from "obsidian";
import { decodeMdPath, findLinks, newTarget, parseRef, relativePath, relinkCanvas, replaceTarget } from "../core/relink";
import { mentions } from "../core/remote";
import { ensureFolder, folderOf } from "./files";

interface Ref {
  start: number;
  end: number;
  original: string;
}

/** 批量处理时一张张挪，笔记原文读一次用一阵（按修改时间核对，过一会儿清掉） */
const texts = new Map<string, { mtime: number; text: string }>();
let clearTexts = 0;
async function noteText(app: App, f: TFile): Promise<string> {
  window.clearTimeout(clearTexts);
  clearTexts = window.setTimeout(() => texts.clear(), 15000);
  const c = texts.get(f.path);
  if (c && c.mtime === f.stat.mtime) return c.text;
  const text = await app.vault.cachedRead(f);
  texts.set(f.path, { mtime: f.stat.mtime, text });
  return text;
}

/**
 * Obsidian 索引漏掉的链接（引用块里 `>` 后面直接跟 Tab 的那行：实时预览显示成图，索引里没有）：
 * 原文里提到这个文件名的笔记扫一遍，指向这张图、又不在索引里的也算上
 */
async function textRefs(app: App, file: TFile, known: Map<string, Ref[]>): Promise<void> {
  for (const note of app.vault.getMarkdownFiles()) {
    const text = await noteText(app, note);
    if (!mentions(text, file.path)) continue;
    const have = known.get(note.path) ?? [];
    const extra: Ref[] = [];
    for (const l of findLinks(text)) {
      if (have.some((r) => r.start < l.end && l.start < r.end)) continue;
      const ref = parseRef(l.original);
      if (!ref) continue;
      const raw = (ref.kind === "md" ? decodeMdPath(ref.raw) : ref.raw).replace(/[#^|].*$/, "").trim();
      if (!raw || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
      if (app.metadataCache.getFirstLinkpathDest(raw, note.path) !== file) continue;
      extra.push({ start: l.start, end: l.end, original: l.original });
    }
    if (extra.length) known.set(note.path, [...have, ...extra]);
  }
}

/** 哪些笔记的哪几处链接指向这张图（挪之前调） */
function collectRefs(app: App, file: TFile): Map<string, Ref[]> {
  const out = new Map<string, Ref[]>();
  for (const [src, targets] of Object.entries(app.metadataCache.resolvedLinks)) {
    if (!targets[file.path]) continue;
    const cache = app.metadataCache.getCache(src);
    if (!cache) continue;
    const refs: Ref[] = [];
    for (const r of [...(cache.embeds ?? []), ...(cache.links ?? [])]) {
      const linkpath = r.link.replace(/[#^].*$/, "");
      const dest = app.metadataCache.getFirstLinkpathDest(decodeMdPath(linkpath), src);
      if (dest !== file) continue;
      refs.push({ start: r.position.start.offset, end: r.position.end.offset, original: r.original });
    }
    if (refs.length) out.set(src, refs);
  }
  return out;
}

/** 新目标能不能解析到这张图；不能就写完整路径 */
function resolvable(app: App, target: string, src: string, file: TFile): boolean {
  return app.metadataCache.getFirstLinkpathDest(target.replace(/[#^].*$/, ""), src) === file;
}

/**
 * 笔记刚挪过文件夹、Obsidian 没替它改链接（「自动更新内部链接」关着）：它里面的相对路径还是按旧文件夹写的。
 * staleFolder 是这篇笔记原来的文件夹，这样写的链接按新文件夹重新算相对路径
 */
export interface MovedNote {
  path: string;
  staleFolder: string;
}

function rewrite(app: App, text: string, refs: Ref[], src: string, oldPath: string, file: TFile, moved?: MovedNote): string {
  const folder = folderOf(src);
  const stale = moved && moved.path === src && moved.staleFolder !== folder ? relativePath(moved.staleFolder, oldPath) : null;
  let out = text;
  for (const r of [...refs].sort((a, b) => b.start - a.start)) {
    // 原文不在记下的位置了（这期间改过）：在附近找同样的原文
    let at = out.slice(r.start, r.end) === r.original ? r.start : out.indexOf(r.original, Math.max(0, r.start - 200));
    if (at < 0) at = out.indexOf(r.original);
    if (at < 0) continue;
    const ref = parseRef(r.original);
    if (!ref) continue;
    const written = (ref.kind === "md" ? decodeMdPath(ref.raw) : ref.raw).replace(/^\.\//, "");
    let target = stale !== null && written === stale && written !== oldPath ? relativePath(folder, file.path) : newTarget(ref, oldPath, file.path, folder);
    const check = ref.kind === "md" ? decodeMdPath(target) : target;
    if (!resolvable(app, check, src, file)) target = file.path;
    out = out.slice(0, at) + replaceTarget(r.original, ref, target) + out.slice(at + r.original.length);
  }
  return out;
}

/** 文件挪到 newPath（文件夹没有就建），笔记、白板里的链接跟着改；返回改了几篇 */
export async function moveImage(app: App, file: TFile, newPath: string, moved?: MovedNote): Promise<number> {
  const target = normalizePath(newPath);
  if (target === file.path) return 0;
  const oldPath = file.path;
  const refs = collectRefs(app, file);
  await textRefs(app, file, refs);
  const canvases: TFile[] = [];
  for (const f of app.vault.getFiles()) {
    if (f.extension !== "canvas") continue;
    if ((await app.vault.cachedRead(f)).includes(JSON.stringify(oldPath).slice(1, -1))) canvases.push(f);
  }
  await ensureFolder(app, folderOf(target));
  await app.vault.rename(file, target);
  return relinkAll(app, refs, canvases, oldPath, file, moved);
}

/**
 * 合并内容相同的两张图（#4 批量改名时发现的重复）：指向 dup 的链接都改指向 keep，dup 移进回收站（按 Obsidian 的删除设置）。
 * 返回改了几篇
 */
export async function mergeImage(app: App, dup: TFile, keep: TFile): Promise<number> {
  if (dup === keep) return 0;
  const oldPath = dup.path;
  const refs = collectRefs(app, dup);
  await textRefs(app, dup, refs);
  const canvases: TFile[] = [];
  for (const f of app.vault.getFiles()) {
    if (f.extension !== "canvas") continue;
    if ((await app.vault.cachedRead(f)).includes(JSON.stringify(oldPath).slice(1, -1))) canvases.push(f);
  }
  const n = await relinkAll(app, refs, canvases, oldPath, keep);
  await app.fileManager.trashFile(dup);
  return n;
}

/** 把记下的那些链接（原来指向 oldPath）改成指向 file */
async function relinkAll(app: App, refs: Map<string, Ref[]>, canvases: TFile[], oldPath: string, file: TFile, moved?: MovedNote): Promise<number> {
  let n = 0;
  for (const [src, list] of refs) {
    const note = app.vault.getAbstractFileByPath(src);
    if (!(note instanceof TFile)) continue;
    // 开着的笔记在编辑器里改（光标、撤销都在），没开的改文件
    let done = false;
    app.workspace.iterateAllLeaves((l) => {
      if (done || !(l.view instanceof MarkdownView) || l.view.file !== note) return;
      const ed = l.view.editor;
      const before = ed.getValue();
      const after = rewrite(app, before, list, src, oldPath, file, moved);
      if (after !== before) {
        const changes = diffRange(before, after);
        ed.transaction({ changes: [{ from: ed.offsetToPos(changes.from), to: ed.offsetToPos(changes.to), text: changes.text }] });
      }
      done = true;
    });
    if (!done) await app.vault.process(note, (text) => rewrite(app, text, list, src, oldPath, file, moved));
    n++;
  }
  for (const c of canvases) {
    let changed = false;
    await app.vault.process(c, (json) => {
      const next = relinkCanvas(json, oldPath, file.path);
      changed = next !== null;
      return next ?? json;
    });
    if (changed) n++;
  }
  return n;
}

/** 两段文字不一样的那一截：编辑器里只换这一段（光标不跳） */
function diffRange(a: string, b: string): { from: number; to: number; text: string } {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length;
  let eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) {
    ea--;
    eb--;
  }
  return { from: s, to: ea, text: b.slice(s, eb) };
}
