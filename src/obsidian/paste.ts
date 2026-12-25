/**
 * 粘贴、拖入图片：按模板命名（可选压缩），存到 Obsidian 设置的附件位置，链接单独占一行（好排版）。
 * 粘贴网页、Word 内容：等 Obsidian 转成 Markdown 后，把里面的网络图片下载下来换成本地链接。
 * 别的插件已经接手（defaultPrevented）就不动；混着别的文件时交给 Obsidian。
 */

import { type App, type Editor, type MarkdownFileInfo, MarkdownView, Notice, requestUrl, TFile } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { extOfMime, findSame, type GotSeq, hasInput, type NameVars, noteTitle, pickName, renderCaption, renderFolder, renderName, resolveAttachmentFolder } from "../core/naming";
import { askInput } from "./input-modal";
import { type Insertion, planPaste, type Pos, quoteText } from "../core/container";
import type { ConvertOpts } from "../core/convert";
import { decodeDataUrl, findRemote, localAlias, nameFromUrl, type RemoteImg, sniffExt } from "../core/remote";
import { t } from "../i18n";
import { convert } from "./convert";
import { activeDrawing, drawingSaver } from "./drawing";
import { ensureFolder, folderOf, loadImage, sameBytes, toBuffer } from "./files";
import { fmtSize } from "./cleanup";
import { recordOrigin } from "./origins";

const IMG_NAME = /\.(png|jpe?g|gif|webp|svg|bmp|avif|heic|heif|tiff?)$/i;
const MAX_BYTES = 50 * 1024 * 1024;

export interface PasteOpts {
  app: App;
  enabled: () => boolean;
  template: () => string;
  /** 题注模板；空 = 不写题注（#17）。只管粘贴、拖入到笔记里 */
  caption?: () => string;
  /** 「把替代文字当题注」开着 */
  captionAlt?: () => boolean;
  localize: () => boolean;
  convert: () => ConvertOpts;
  /** 保存文件夹模板；空 = 跟着 Obsidian 的附件位置 */
  folder: () => string;
  /** 粘贴后的显示宽度；0 = 不写 */
  width?: () => number;
  /** 一次几张时并排 */
  row?: () => boolean;
  /** 粘贴、拖入后压缩了的话提示省了多少（#8） */
  notice?: () => boolean;
}

/** 一次粘贴里压缩前后的总大小：只算真的转了格式、缩小了的 */
export interface Shrunk {
  n: number;
  before: number;
  after: number;
  /** 设了转格式却留了原图的张数：JPG / WebP 默认不重新压缩、转完反而更大、读取或转换失败 */
  lossy: number;
  bigger: number;
  failed: number;
}

export function newShrunk(): Shrunk {
  return { n: 0, before: 0, after: 0, lossy: 0, bigger: 0, failed: 0 };
}

/**
 * 压缩过就提示一次「1.2 MB → 180 KB（省 85%）」，几张合在一起；
 * 设了转格式却有图没转，也说一句为什么（微信群：拖图转格式「有时成功有时失败」，其实是 JPG 默认不转、转完更大留原图）。
 * 什么都没发生、设置关了都不提示
 */
export function shrunkNotice(o: PasteOpts, s: Shrunk): void {
  const lines: string[] = [];
  // 「压缩后提示」关了也要说转换失败：这是出错，不是省了多少
  if (o.notice?.() ?? true) {
    if (s.n > 0 && s.after < s.before) lines.push(t.pasteShrunk(s.n, fmtSize(s.before), fmtSize(s.after), Math.round((1 - s.after / s.before) * 100)));
    if (s.lossy) lines.push(t.pasteKeptLossy(s.lossy));
    if (s.bigger) lines.push(t.pasteKeptBigger(s.bigger));
  }
  if (s.failed) lines.push(t.pasteKeptFailed(s.failed));
  if (lines.length) new Notice(lines.join("\n"), lines.length > 1 || s.lossy || s.failed ? 7000 : 4000);
}

export function extOf(f: File): string | null {
  const byMime = extOfMime(f.type);
  if (byMime) return byMime;
  const m = IMG_NAME.exec(f.name);
  return m ? m[1].toLowerCase().replace("jpeg", "jpg").replace("tiff", "tif").replace("heif", "heic") : null;
}

/** 保存到哪个文件夹：给了 folderOverride（图片库当前筛选的具体文件夹）优先用它；否则按模板；空模板跟着 Obsidian 的附件位置 */
export async function saveFolder(o: PasteOpts, note: TFile | null, date: Date, ext: string, folderOverride?: string): Promise<string> {
  const override = folderOverride ? resolveAttachmentFolder(folderOverride) : "";
  if (override) return override;
  const noteFolder = note?.parent && note.parent.path !== "/" ? note.parent.path : "";
  const custom = renderFolder(o.folder(), { note: note ? noteTitle(note.basename) : "", noteFolder, date });
  if (custom !== null) return custom;
  if (note) return folderOf(await o.app.fileManager.getAvailablePathForAttachment(`image.${ext}`, note.path));
  const vault = o.app.vault as unknown as { getConfig?: (k: string) => unknown };
  if (typeof vault.getConfig === "function") return resolveAttachmentFolder(vault.getConfig("attachmentFolderPath"));
  try {
    return resolveAttachmentFolder(folderOf(await o.app.fileManager.getAvailablePathForAttachment(`image.${ext}`, "")));
  } catch {
    return "";
  }
}

/** 文件名模板或题注模板里有 {输入} 就弹框问一次（一次几张也只问一次），都没有返回 undefined。caption 是题注模板，不写题注的地方不给 */
export async function inputFor(o: PasteOpts, note: TFile | null, date: Date, orig: string, count: number, caption = ""): Promise<string | undefined> {
  const tpl = o.template();
  const name = hasInput(tpl);
  const cap = hasInput(caption);
  if (!name && !cap) return undefined;
  return askInput(o.app, count, (input) => {
    const v = { note: note ? noteTitle(note.basename) : "", date, orig: orig || "image", input };
    return { name: name ? renderName(tpl, v, 1) : undefined, caption: cap ? renderCaption(caption, v, 1) : undefined };
  });
}

/** 存好的图用的变量和 {序号}：题注模板用同一套 */
export interface Named extends GotSeq {
  vars?: NameVars;
  reused?: boolean;
}

/** 存一张图：转格式、缩小（按设置）、按模板命名、放进保存文件夹。named 给了就记下起名用的变量 */
export async function saveImage(o: PasteOpts, raw: Uint8Array, rawExt: string, orig: string, note: TFile | null, date: Date, shrunk?: Shrunk, input?: string, named?: Named, folderOverride?: string): Promise<TFile> {
  const { app } = o;
  const { bytes, ext, changed, kept } = await convert(raw, rawExt, o.convert());
  if (shrunk && changed && bytes.byteLength < raw.byteLength) {
    shrunk.n++;
    shrunk.before += raw.byteLength;
    shrunk.after += bytes.byteLength;
  }
  if (shrunk && kept) shrunk[kept]++;
  const folder = await saveFolder(o, note, date, ext, folderOverride);
  await ensureFolder(app, folder);
  const at = (b: string) => (folder ? `${folder}/${b}.${ext}` : `${b}.${ext}`);
  const vars = { note: note ? noteTitle(note.basename) : "", date, orig: orig || "image", bytes, input };
  if (named) named.vars = vars;
  // 名字里有 {md5}、同名的那张内容也一样：直接用它，不再存一份带 -2 的（#4）
  const fileAt = (b: string) => {
    const f = app.vault.getAbstractFileByPath(at(b));
    return f instanceof TFile ? f : null;
  };
  const same = await findSame(o.template(), vars, fileAt, (f) => sameBytes(app, f, bytes), named);
  if (same) {
    if (named) named.reused = true;
    return same;
  }
  const base = pickName(o.template(), vars, (b) => !!app.vault.getAbstractFileByPath(at(b)), named);
  return app.vault.createBinary(at(base), toBuffer(bytes));
}

export interface SaveLibraryResult {
  saved: TFile[];
  created: TFile[];
  skipped: number;
  failed: number;
}

/**
 * 图片库上传、粘贴：不依赖「粘贴到笔记时处理」（settings.paste）开关，直接按当前模板和转换设置保存。
 * 非支持格式的文件跳过并计数；单张失败不影响同一批的其他图片。
 */
export async function saveLibraryImages(o: PasteOpts, files: File[], folderOverride?: string): Promise<SaveLibraryResult> {
  const supported: { file: File; ext: string }[] = [];
  let skipped = 0;
  for (const file of files) {
    const ext = extOf(file);
    if (ext) supported.push({ file, ext });
    else skipped++;
  }
  if (supported.length === 0) return { saved: [], created: [], skipped, failed: 0 };
  const date = new Date();
  const shrunk = newShrunk();
  const orig0 = supported[0].file.name.replace(/\.[^.]+$/, "");
  const input = await inputFor(o, null, date, orig0, supported.length);
  const saved: TFile[] = [];
  const created: TFile[] = [];
  let failed = 0;
  for (const { file, ext } of supported) {
    try {
      const named: Named = {};
      const orig = file.name.replace(/\.[^.]+$/, "");
      const f = await saveImage(o, new Uint8Array(await file.arrayBuffer()), ext, orig, null, date, shrunk, input, named, folderOverride);
      saved.push(f);
      if (!named.reused) created.push(f);
    } catch (err) {
      failed++;
      console.error("[gogoga-image] library save failed", file.name, err);
      new Notice(t.pasteFailed + String((err as Error)?.message ?? err));
    }
  }
  if (saved.length > 0) shrunkNotice(o, shrunk);
  return { saved, created, skipped, failed };
}

/**
 * 给别的插件用（gogoga Table 格子里粘图）：按这里的设置命名、转格式、存文件夹，返回要插的嵌入链接。
 * 设置里关掉了「接管粘贴」、不是图片、或者存失败时返回 null，对方照它自己的办法存
 */
export async function savePastedFor(o: PasteOpts, file: File, sourcePath: string): Promise<string | null> {
  const saved = await savePastedFile(o, file, sourcePath);
  return saved ? "!" + o.app.fileManager.generateMarkdownLink(saved, sourcePath) : null;
}

/** 同上，返回存好的文件（调用方自己写链接，比如脑图一律写 ![[…]]）。关了「粘贴时处理」、不是图片、存失败都返回 null */
export async function savePastedFile(o: PasteOpts, file: File, sourcePath: string): Promise<TFile | null> {
  if (!o.enabled()) return null;
  const ext = extOf(file);
  const note = o.app.vault.getAbstractFileByPath(sourcePath);
  if (!ext || !(note instanceof TFile)) return null;
  try {
    const shrunk = newShrunk();
    const date = new Date();
    const orig = file.name.replace(/\.[^.]+$/, "");
    const input = await inputFor(o, note, date, orig, 1);
    const saved = await saveImage(o, new Uint8Array(await file.arrayBuffer()), ext, orig, note, date, shrunk, input);
    shrunkNotice(o, shrunk);
    return saved;
  } catch (err) {
    console.error("[gogoga-image] paste failed", err);
    return null;
  }
}

/** editor-paste、editor-drop 都走这里 */
export function onPasteOrDrop(o: PasteOpts, evt: ClipboardEvent | DragEvent, dt: DataTransfer | null, editor: Editor, info: MarkdownFileInfo): void {
  if (handleFiles(o, evt, dt, editor, info)) return;
  if (evt instanceof ClipboardEvent && !evt.defaultPrevented && dt && info.file && o.localize()) watchPastedText(o, dt, editor, info.file);
}

/** 返回 true 表示接手了 */
export function handleFiles(o: PasteOpts, evt: ClipboardEvent | DragEvent, dt: DataTransfer | null, editor: Editor, info: MarkdownFileInfo): boolean {
  if (!o.enabled() || evt.defaultPrevented || !dt) return false;
  const note = info.file;
  if (!note) return false;
  const files = Array.from(dt.files);
  if (files.length === 0 || files.some((f) => !extOf(f))) return false;
  evt.preventDefault();
  if (evt instanceof DragEvent) {
    // 拖入：放在松手那一行的上面或下面（看落在行的上半还是下半），不把文字拆开
    const cm = (editor as unknown as { cm?: EditorView }).cm;
    const pos = cm?.posAtCoords({ x: evt.clientX, y: evt.clientY });
    if (cm && pos !== null && pos !== undefined) {
      const line = cm.state.doc.lineAt(pos);
      const box = cm.coordsAtPos(line.from);
      const upper = box ? evt.clientY < (box.top + box.bottom) / 2 && line.text.trim() !== "" : false;
      editor.setCursor(editor.offsetToPos(upper ? line.from : line.to));
    }
  }
  void saveAll(o, files, editor, note, evt instanceof ClipboardEvent);
  return true;
}

/** 这张图写多宽：比设置的显示宽度还窄的不写，按原尺寸显示，不放大变糊（#14）。SVG 放大不糊，照写 */
async function showWidth(app: App, file: TFile, width: number): Promise<number> {
  if (width <= 0 || file.extension.toLowerCase() === "svg") return width;
  try {
    const w = (await loadImage(app, file)).naturalWidth;
    return w > 0 && w < width ? 0 : width;
  } catch {
    return width;
  }
}

async function saveAll(o: PasteOpts, files: File[], editor: Editor, note: TFile, paste = false): Promise<void> {
  const { app } = o;
  const links: string[] = [];
  const widths: number[] = [];
  const date = new Date();
  const shrunk = newShrunk();
  const caps: string[] = [];
  const tpl = o.caption?.() ?? "";
  // 不写题注的地方（「- 」后面、表格、代码块里）：不为题注弹框
  const fits = tpl && placePasted(o, editor, files.map((_f, i) => `![[${i}.png]]`), 0, paste, files.map(() => CAP_PROBE))?.text.includes(CAP_PROBE);
  const input = await inputFor(o, note, date, files[0].name.replace(/\.[^.]+$/, ""), files.length, fits ? tpl : "");
  for (const f of files) {
    try {
      const named: Named = {};
      const file = await saveImage(o, new Uint8Array(await f.arrayBuffer()), extOf(f)!, f.name.replace(/\.[^.]+$/, ""), note, date, shrunk, input, named);
      // {序号} 和文件名里的一致；文件名里没有 {序号} 时是这次粘贴的第几张
      if (tpl && named.vars) caps[links.length] = renderCaption(tpl, named.vars, named.seq ?? links.length + 1);
      links.push("!" + app.fileManager.generateMarkdownLink(file, note.path));
      widths.push(await showWidth(app, file, o.width?.() ?? 0));
    } catch (err) {
      console.error("[gogoga-image] paste failed", err);
      new Notice(t.pasteFailed + String((err as Error)?.message ?? err));
    }
  }
  if (links.length === 0) return;
  shrunkNotice(o, shrunk);
  const at = placePasted(o, editor, links, widths, paste, tpl ? caps : undefined);
  if (!at) {
    editor.replaceSelection(links.join(" "));
    return;
  }
  at.apply();
  if (at.last !== null) remember(editor, at.last);
}

/** 试着摆一遍、看题注写不写得进去时用的题注 */
const CAP_PROBE = "\uE000";

/**
 * 算好图片写到哪、写成什么，apply 才真的写。caps 是每张图的题注，没设题注模板不给。
 * 光标在表格里（实时预览的表格格子、源码里的表格行）返回 null：就地插在光标处，不换行、不加宽度和题注（换行会把表格行拆断，
 * 宽度的 | 会被当成分隔列；B 站 ZeroZenHeroBiLi：裁切的图粘到表格里）
 */
function placePasted(o: PasteOpts, editor: Editor, links: string[], width: number | number[], paste: boolean, caps?: string[]): { text: string; last: number | null; apply: () => void } | null {
  const tbl = inTable(editor);
  if (tbl === "cell" || (tbl === "row" && paste)) return null;
  const row = o.row?.() ?? false;
  const text = editor.getValue();
  const at = editor.getCursor();
  const rec = lastPaste.get(editor);
  // 粘贴（不是拖入）时光标就在一块图片下面：并进那一块，接着排（设置里「几张一起粘贴时并排」开着时）。
  // 否则链接单独占一行：光标前后有字就各补一个换行，引用、callout 里新加的行带上「> 」；
  // 光标在「- 」后面（这一项还没写字）：图片接在记号后面成列表图，不另起一行（#12）
  const plan = planPaste(text.split("\n"), editor.getCursor("from"), editor.getCursor("to"), links, {
    width,
    row,
    join: paste && row && !editor.somethingSelected(),
    last: rec && rec.text === text && rec.line === at.line && rec.ch === at.ch ? rec.last : undefined,
    caps: caps && { caps, alt: o.captionAlt?.() ?? false },
    table: tbl === "row",
  });
  if ("ins" in plan) return { text: plan.ins.text, last: plan.ins.last, apply: () => applyInsertion(editor, plan.ins) };
  const j = plan.join;
  const last = j.from + j.lines.length - 1;
  return {
    text: j.lines.join("\n"),
    last,
    apply: () =>
      editor.transaction({
        changes: [{ from: { line: j.from, ch: 0 }, to: { line: j.to, ch: editor.getLine(j.to).length }, text: j.lines.join("\n") }],
        selection: { from: { line: last, ch: j.lines[j.lines.length - 1].length } },
      }),
  };
}

/** 把算好的几行写进编辑器（一步撤销），光标停在插入内容的末尾 */
export function applyInsertion(editor: Editor, ins: Insertion): void {
  const same = (a: Pos, b: Pos): boolean => a.line === b.line && a.ch === b.ch;
  if (same(ins.from, editor.getCursor("from")) && same(ins.to, editor.getCursor("to"))) {
    editor.replaceSelection(ins.text);
    return;
  }
  // 光标在「> 」前缀里、callout 标题中间：插入的位置和光标不是一处
  const rows = ins.text.split("\n");
  const end = { line: ins.from.line + rows.length - 1, ch: rows[rows.length - 1].length + (rows.length === 1 ? ins.from.ch : 0) };
  editor.transaction({ changes: [{ from: ins.from, to: ins.to, text: ins.text }], selection: { from: end } });
}

/** 光标在表格里：实时预览里表格格子是单独的小编辑器（在 .cm-table-widget 里）；源码模式看这一行是不是表格行 */
function inTable(editor: Editor): "cell" | "row" | null {
  const cm = (editor as unknown as { cm?: EditorView }).cm;
  if (cm?.dom.closest(".cm-table-widget, .table-cell-wrapper")) return "cell";
  const at = editor.getCursor("from");
  // 引用里的表格也算：去掉「> 」再看
  const all = editor.getValue().split("\n");
  const isRow = (n: number): boolean => /^\s*\|.*\|\s*$/.test(quoteText(all, n));
  // 表格行：本行以 | 开头结尾，并且上下有一行也是（单独一行 |…| 不算表格）
  return isRow(at.line) && (isRow(at.line - 1) || isRow(at.line + 1)) ? "row" : null;
}

/** 刚粘完：记下笔记内容、光标（实时预览会把光标挪出图片块）和这块的最后一行，下次粘贴时笔记和光标都没动就并进这块 */
const lastPaste = new WeakMap<Editor, { text: string; line: number; ch: number; last: number }>();
function remember(editor: Editor, last: number): void {
  const at = editor.getCursor();
  lastPaste.set(editor, { text: editor.getValue(), line: at.line, ch: at.ch, last });
}

/* ---------- 网络图片转存 ---------- */

/** 粘贴的是文字：可能带网络图片。记下粘贴前光标和后面的长度，等 Obsidian 插完再找 */
function watchPastedText(o: PasteOpts, dt: DataTransfer, editor: Editor, note: TFile): void {
  const html = dt.getData("text/html");
  const plain = dt.getData("text/plain");
  if (!/<img\b/i.test(html) && !/!\[[^\]\n]*\]\(\s*<?(https?:|data:image\/)/i.test(plain)) return;
  const start = editor.posToOffset(editor.getCursor("from"));
  const tail = editor.getValue().length - editor.posToOffset(editor.getCursor("to"));
  let tries = 0;
  const look = (): void => {
    const end = editor.getValue().length - tail;
    const found = end > start ? findRemote(editor.getValue(), start, end) : [];
    if (found.length) void localize(o, note, found.map((r) => r.url));
    else if (++tries < 10) window.setTimeout(look, 100);
  };
  window.setTimeout(look, 50);
}

/** 当前笔记里的网络图片全部转存（命令） */
export async function localizeNote(o: PasteOpts, note: TFile): Promise<void> {
  const text = await o.app.vault.cachedRead(note);
  const view = o.app.workspace.getActiveViewOfType(MarkdownView);
  const cur = view?.file === note ? view.editor.getValue() : text;
  const urls = [...new Set(findRemote(cur).map((r) => r.url))];
  if (urls.length === 0) {
    new Notice(t.localizeNone);
    return;
  }
  await localize(o, note, urls);
}

async function download(url: string): Promise<{ bytes: Uint8Array; ext: string }> {
  let bytes: Uint8Array | null;
  if (/^data:/i.test(url)) bytes = decodeDataUrl(url);
  else {
    const r = await requestUrl({ url, method: "GET", throw: false });
    if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}`);
    bytes = new Uint8Array(r.arrayBuffer);
  }
  if (!bytes || bytes.byteLength === 0) throw new Error("empty");
  if (bytes.byteLength > MAX_BYTES) throw new Error("too large");
  const ext = sniffExt(bytes);
  if (!ext) throw new Error("not an image");
  if (ext === "svg" && !wellFormedSvg(bytes)) throw new Error("broken svg");
  return { bytes, ext };
}

/** SVG 只看文件头认不出残缺（比如地址被截断，只剩 <svg style="color:rgb(1,2,3）：解析一遍，出错就不存，原链接留着 */
function wellFormedSvg(bytes: Uint8Array): boolean {
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "image/svg+xml");
  return !doc.querySelector("parsererror") && doc.documentElement.localName === "svg";
}

/** 下载这些地址，存成本地图片，把笔记里指向它们的链接换掉；失败的留原链接、列出来 */
export async function localize(o: PasteOpts, note: TFile, urls: string[]): Promise<{ ok: number; failed: string[] }> {
  const { app } = o;
  const date = new Date();
  const done = new Map<string, TFile>();
  const failed: string[] = [];
  const progress = urls.length > 2 ? new Notice(t.localizing(urls.length), 0) : null;
  for (const url of urls) {
    try {
      const { bytes, ext } = await download(url);
      const f = await saveImage(o, bytes, ext, nameFromUrl(url), note, date);
      done.set(url, f);
      await recordOrigin(f.path, url);
    } catch (err) {
      console.warn("[gogoga-image] localize failed", url, err);
      failed.push(url);
    }
  }
  progress?.hide();
  if (done.size) await replaceLinks(app, note, done);
  if (failed.length) {
    const short = failed.map((u) => (u.startsWith("data:") ? "data:image…" : u.length > 80 ? u.slice(0, 77) + "…" : u));
    new Notice(`${t.localizeFailed(failed.length)}\n${short.join("\n")}`, 12000);
  } else if (urls.length > 2) new Notice(t.localizeDone(done.size));
  return { ok: done.size, failed };
}

/** 把笔记里指向 done 里地址的图片链接换成本地链接；笔记开着就在编辑器里改（一步撤销），没开就改文件 */
async function replaceLinks(app: App, note: TFile, done: Map<string, TFile>): Promise<void> {
  const link = (r: RemoteImg): string | null => {
    const f = done.get(r.url);
    if (!f) return null;
    return "!" + app.fileManager.generateMarkdownLink(f, note.path, undefined, localAlias(r.alt));
  };
  let editor: Editor | null = null;
  app.workspace.iterateAllLeaves((l) => {
    if (!editor && l.view instanceof MarkdownView && l.view.file === note) editor = l.view.editor;
  });
  if (editor) {
    const ed: Editor = editor;
    const changes = findRemote(ed.getValue())
      .map((r) => ({ r, text: link(r) }))
      .filter((x): x is { r: RemoteImg; text: string } => x.text !== null)
      .map(({ r, text }) => ({ from: ed.offsetToPos(r.from), to: ed.offsetToPos(r.to), text }));
    if (changes.length) ed.transaction({ changes });
    return;
  }
  await app.vault.process(note, (text) => {
    let out = "";
    let at = 0;
    for (const r of findRemote(text)) {
      const s = link(r);
      if (s === null) continue;
      out += text.slice(at, r.from) + s;
      at = r.to;
    }
    return out + text.slice(at);
  });
}

/* ---------- 「插入附件」命令 ---------- */

type SaveAttachment = (name: string, ext: string, data: ArrayBuffer, ...rest: unknown[]) => Promise<TFile>;
type EditorCallback = (...args: unknown[]) => unknown;
const ATTACH_WINDOW = 10 * 60 * 1000;

/**
 * Obsidian 的「插入附件」（电脑上的命令、手机工具栏的附件按钮、安卓的拍照）选好文件后调 app.saveAttachment 存文件，
 * 不经过 editor-paste / editor-drop，所以以前不改名、不转格式（用户反馈）。
 * 这个命令执行后的一段时间里（选文件可能要一会儿），图片交给 saveImage：和粘贴一样转格式、按模板命名、放进保存文件夹；
 * 别的文件、别的时候照旧走 Obsidian。
 * Excalidraw 往画板里加图也调 app.saveAttachment，在这里一起接（见 drawing.ts）；它不靠「插入附件」命令，命令找不到也照样接。
 * 返回卸载函数。
 */
export function hookAttachCommand(o: PasteOpts): () => void {
  const app = o.app as App & { saveAttachment?: SaveAttachment; commands?: { commands?: Record<string, { editorCallback?: EditorCallback }> } };
  const cmd = app.commands?.commands?.["editor:attach-file"];
  const origCb = cmd?.editorCallback;
  const origSave = app.saveAttachment;
  if (typeof origSave !== "function") return () => {};
  const ownSave = Object.prototype.hasOwnProperty.call(app, "saveAttachment");
  const toDrawing = drawingSaver(o);
  let until = 0;
  let live = true;
  const cb: EditorCallback = function (this: unknown, ...args: unknown[]) {
    until = Date.now() + ATTACH_WINDOW;
    return origCb?.apply(this, args);
  };
  const save: SaveAttachment = async function (this: unknown, name, ext, data, ...rest) {
    const m = live && o.enabled() ? IMG_NAME.exec(`x.${ext}`) : null;
    if (!m) return origSave.call(this, name, ext, data, ...rest);
    const raw = m[1].toLowerCase().replace("jpeg", "jpg").replace("tiff", "tif").replace("heif", "heic");
    const drawing = activeDrawing(app);
    if (drawing) return toDrawing(drawing, data, raw, name, () => origSave.call(this, name, ext, data, ...rest));
    const note = app.workspace.getActiveFile();
    if (Date.now() < until && note && note.extension === "md") {
      try {
        const shrunk = newShrunk();
        const date = new Date();
        const input = await inputFor(o, note, date, name, 1);
        const saved = await saveImage(o, new Uint8Array(data), raw, name, note, date, shrunk, input);
        shrunkNotice(o, shrunk);
        return saved;
      } catch (err) {
        console.error("[gogoga-image] attach failed", err);
        new Notice(t.pasteFailed + String((err as Error)?.message ?? err));
      }
    }
    return origSave.call(this, name, ext, data, ...rest);
  };
  if (cmd && origCb) cmd.editorCallback = cb;
  app.saveAttachment = save;
  return () => {
    // 别的插件又包了一层、换不回来时，留在里面的这层也不再处理
    live = false;
    if (cmd?.editorCallback === cb) cmd.editorCallback = origCb;
    if (app.saveAttachment !== save) return;
    if (ownSave) app.saveAttachment = origSave;
    else delete app.saveAttachment;
  };
}
