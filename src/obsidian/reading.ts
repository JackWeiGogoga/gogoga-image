/**
 * 阅读视图（也是 PDF 导出走的路）：带注释的图片块换成我们的排版，注释本来就不显示。
 * 没带注释的单图不动，照原生显示（原生的点开放大、右键菜单都在）。
 *
 * 一块图片在阅读视图里是一个段落（<p> 里 图、<br>、图……），段落前面可能还连着几行文字：
 * 只把属于这块的那几张图从段落里摘出来，换成我们画的块，放在段落后面。
 *
 * 导出 PDF：Obsidian 把整篇一次渲染再调后处理，getSectionInfo 一律是 null、拿不到行号。
 * 这时读整篇原文，把顶格的图片行按顺序和页面上独占一行的图片对上（引用、列表、表格里的不算），再照样换。
 */

import { type App, type MarkdownPostProcessorContext, MarkdownView, TFile } from "obsidian";
import { type Block, expandInline, findBlocks, type Img, wrapEnd } from "../core/blocks";
import { fileUrlSrc, imgFile, renderBlock } from "./render";

/**
 * 这篇笔记里图片块的排版（每块的图片行 + 注释行）。阅读视图按段落文字缓存画好的段落：只改了图片下面的注释
 * （对齐、加上或去掉注释）时，图片那一段原文没变，Obsidian 不重画它，排版就停在旧的样子。所以记下画的时候的排版，
 * 再显示时排版变了就整篇重画（见 main.ts 的 syncReading）
 */
export function layoutSig(text: string): string {
  const ex = expandInline(text.split("\n"));
  return findBlocks(ex.lines)
    .filter((b) => b.metaLine !== null)
    .map((b) => b.imgs.map((i) => i.raw).join("\u0001") + "\u0002" + (b.metaLine !== null ? ex.lines[b.metaLine] : ""))
    .join("\u0003");
}

export interface ReadingHost {
  app: App;
  enabled(): boolean;
  /** 阅读视图画了一段：稍后核对排版有没有变（见 main.ts 的 syncReading） */
  drawn?(): void;
}

export function readingProcessor(host: ReadingHost) {
  return (el: HTMLElement, ctx: MarkdownPostProcessorContext): Promise<void> | void => {
    if (!host.enabled()) return;
    host.drawn?.();
    const info = ctx.getSectionInfo(el);
    if (!info) {
      // 嵌入（![[笔记#^id]]、整篇嵌入）也拿不到行号：这一段的图正好是原笔记里一整块时按它的注释画
      if (!el.closest(".print")) return embedBlocks(host, el, ctx);
      const p = exportBlocks(host, el, ctx);
      // 印之前等我们换完（Obsidian 会等 ctx.promises）
      (ctx as MarkdownPostProcessorContext & { promises?: Promise<unknown>[] }).promises?.push(p);
      return p;
    }
    // 行号按展开后的算（同一行挨着的几张图展开成并排），段落的起止换算过来
    const ex = expandInline(info.text.split("\n"));
    const lines = ex.lines;
    const blocks = findBlocks(lines);
    if (blocks.length === 0) return;
    const ls = ex.map.findIndex((r) => r >= info.lineStart);
    if (ls < 0) return;
    let le = ls;
    while (le + 1 < ex.map.length && ex.map[le + 1] <= info.lineEnd) le++;
    // 这一段是某个环绕块结束的地方：清掉浮动
    for (const b of blocks) {
      if (b.meta.wrap && wrapEnd(lines, b) === ls) el.addClass("ggi-clear");
    }
    // 这一段里有图的块。块的几张图被空行隔成好几段时（Linter 之类的格式化工具，图片 #2）：
    // 第一张所在的那一段画整块（别的段里的图自己画），后面几段里属于它的图摘掉
    const mine = blocks.filter((b) => b.metaLine !== null && b.start <= le && b.end - 1 >= ls);
    // 块引用（![[笔记#^id]]）：Obsidian 只给被引用的那一段，注释不在里面 → 回原笔记找整块
    if (mine.length === 0) return blocks.some((b) => b.imgs.some((i) => i.bid)) ? embedBlocks(host, el, ctx) : undefined;
    const p = el.querySelector(":scope > p");
    if (!p) return;
    // 段落里的图片（原生的嵌入 span、或 markdown 图片的 img），按出现顺序对应段落里的行
    const embeds = Array.from(p.querySelectorAll<HTMLElement>(":scope > .internal-embed, :scope > img"));
    const paraImgLines = lines.slice(ls, le + 1).map((t, k) => ({ k: ls + k, t })).filter(({ k }) => blocks.some((b) => k >= b.start && k < b.end));
    if (embeds.length < paraImgLines.length) return;
    // 段落末尾那几张图对应这几行（段落前面可能还有带图的文字行，那些图不在 embeds 末尾之外）
    const offset = embeds.length - paraImgLines.length;
    for (const b of mine) {
      const nodes: (HTMLElement | undefined)[] = [];
      let here = 0;
      for (let line = b.start; line < b.end; line++) {
        const idx = paraImgLines.findIndex((x) => x.k === line);
        if (idx >= 0) {
          nodes[line - b.start] = embeds[offset + idx];
          here++;
        }
      }
      if (here !== Math.min(b.end - 1, le) - Math.max(b.start, ls) + 1) continue;
      if (b.start >= ls) replaceIn(p, b, nodes, host.app, ctx.sourcePath);
      else detach(nodes);
    }
    tidyParagraph(p);
  };
}

/** 这几张图从段落里摘出来（连同前后的换行），放进我们画的块，块放在段落后面 */
function replaceIn(p: Element, b: Block, nodes: (HTMLElement | undefined)[], app: App, sourcePath: string): HTMLElement {
  detach(nodes);
  const box = createDiv();
  renderBlock(box, b, { app, sourcePath, reuse: nodes });
  // 同一段落里有好几块时按顺序排在后面
  let at: Element = p;
  while (at.nextElementSibling?.hasClass("ggi-placed")) at = at.nextElementSibling;
  box.addClass("ggi-placed");
  at.after(box);
  return box;
}

/** 把这几张图从段落里摘出来（连同前后的换行） */
function detach(nodes: (HTMLElement | undefined)[]): void {
  for (const n of nodes) {
    if (!n) continue;
    const prev = n.previousSibling;
    if (prev?.instanceOf(HTMLBRElement)) prev.remove();
    const next = n.nextSibling;
    if (next?.instanceOf(HTMLBRElement) && nodes.includes(next.nextSibling as HTMLElement)) next.remove();
    n.remove();
  }
}

/** 段落摘空了（只剩空白、换行）就去掉 */
function tidyParagraph(p: Element): void {
  if (!p.textContent?.trim() && !p.querySelector("img, .internal-embed")) p.remove();
}

/** 笔记原文：打开着的视图里有就用（导出时一定开着），否则读文件 */
async function noteText(app: App, path: string): Promise<string | null> {
  let found: string | null = null;
  app.workspace.iterateAllLeaves((leaf) => {
    if (found === null && leaf.view instanceof MarkdownView && leaf.view.file?.path === path) found = leaf.view.getViewData();
  });
  if (found !== null) return found;
  const f = app.vault.getAbstractFileByPath(path);
  return f instanceof TFile ? app.vault.cachedRead(f) : null;
}

/** 段落里独占一行的图片（同一行挨着的几张图也算）：前后（跳过空白、挨着的图）是段落边界或换行。文字中间的图不算 */
function aloneInLine(n: HTMLElement): boolean {
  const side = (dir: "previousSibling" | "nextSibling"): boolean => {
    let s = n[dir];
    while (s && ((s.nodeType === Node.TEXT_NODE && !s.textContent?.trim()) || (s as Element).matches?.(".internal-embed, img"))) s = s[dir];
    return !s || (s as Element).instanceOf?.(HTMLBRElement) === true;
  };
  return side("previousSibling") && side("nextSibling");
}

function stripQuery(s: string): string {
  return s.replace(/[?#].*$/, "");
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** 页面上的这个图片元素是不是这一行的图 */
function sameImage(app: App, n: HTMLElement, img: Img, sourcePath: string): boolean {
  const want = imgFile(app, img, sourcePath);
  const src = n.getAttribute("src") ?? "";
  if (!want) {
    if (src === img.target) return true;
    // 库外图片：Obsidian 换成了资源地址（app://…）
    const local = /^file:\/\//i.test(img.target) ? fileUrlSrc(img.target) : null;
    return !!local && decodeSafe(stripQuery(src)) === decodeSafe(stripQuery(local));
  }
  if (n.hasClass("internal-embed")) {
    const f = app.metadataCache.getFirstLinkpathDest(decodeSafe(stripQuery(src)), sourcePath);
    return f === want;
  }
  if (src === img.target || decodeSafe(src) === decodeSafe(img.target)) return true;
  return stripQuery(src) === stripQuery(app.vault.getResourcePath(want));
}

/** 块后面第几个元素开始不再环绕：标题、分隔线，或者 n 段之后（和 wrapEnd 一样的规则，按元素数） */
function clearAfter(box: HTMLElement, b: Block, root: HTMLElement): void {
  // 从块（或包着它的那一节）往后数兄弟元素
  let cur: Element = box;
  while (!cur.nextElementSibling && cur.parentElement && cur.parentElement !== root) cur = cur.parentElement;
  let seen = 0;
  for (let s = cur.nextElementSibling; s; s = s.nextElementSibling) {
    const first = s.matches("h1, h2, h3, h4, h5, h6, hr") ? s : s.firstElementChild;
    const heading = !!first?.matches("h1, h2, h3, h4, h5, h6, hr");
    // 只有注释、空的节不算一段
    if (!heading && !s.textContent?.trim() && !s.querySelector("img, .internal-embed, table, hr")) continue;
    if (heading || (b.meta.n && seen >= b.meta.n)) {
      s.addClass("ggi-clear");
      return;
    }
    seen++;
  }
}

/**
 * 嵌入里的一段（B 站 groveree：在别处引用整个拼图）：段落里独占一行的图和原笔记里某个带注释的块一张不差地对上，
 * 就按那块的注释画（对不上的不动，宁可不排，不能排错）
 */
async function embedBlocks(host: ReadingHost, el: HTMLElement, ctx: MarkdownPostProcessorContext): Promise<void> {
  const cands = Array.from(el.querySelectorAll<HTMLElement>(":scope > p > .internal-embed, :scope > p > img")).filter(aloneInLine);
  if (cands.length === 0) return;
  const text = await noteText(host.app, ctx.sourcePath);
  if (!text) return;
  const ex = expandInline(text.split("\n"));
  const b = findBlocks(ex.lines).find(
    (x) => x.metaLine !== null && !x.list && x.imgs.length === cands.length && x.imgs.every((im, k) => sameImage(host.app, cands[k], im, ctx.sourcePath)),
  );
  if (!b) return;
  const p = cands[0].parentElement!;
  if (cands.some((c) => c.parentElement !== p)) return;
  replaceIn(p, b, cands, host.app, ctx.sourcePath);
  tidyParagraph(p);
}

async function exportBlocks(host: ReadingHost, el: HTMLElement, ctx: MarkdownPostProcessorContext): Promise<void> {
  const text = await noteText(host.app, ctx.sourcePath);
  if (!text) return;
  const blocks = findBlocks(expandInline(text.split("\n")).lines);
  if (!blocks.some((b) => b.metaLine !== null)) return;
  const cands = Array.from(el.querySelectorAll<HTMLElement>("p > .internal-embed, p > img")).filter(
    (n) => !n.parentElement!.closest("blockquote, li, table, .callout") && aloneInLine(n),
  );
  // 按顺序对：每张图往后找第一个对得上的；有一张找不到，后面的都不动（宁可不排，不能排错）
  const found: { b: Block; nodes: HTMLElement[] }[] = [];
  let j = 0;
  outer: for (const b of blocks) {
    const nodes: HTMLElement[] = [];
    for (const im of b.imgs) {
      let k = j;
      while (k < cands.length && !sameImage(host.app, cands[k], im, ctx.sourcePath)) k++;
      if (k >= cands.length) break outer;
      nodes.push(cands[k]);
      j = k + 1;
    }
    // 几张图可能被空行隔成了几段（Linter 之类的格式化工具）：整块放在第一段后面，别的段摘空就去掉
    if (b.metaLine !== null) found.push({ b, nodes });
  }
  const paras = new Set<Element>();
  for (const { b, nodes } of found) {
    const p = nodes[0].parentElement!;
    for (const n of nodes) paras.add(n.parentElement!);
    const box = replaceIn(p, b, nodes, host.app, ctx.sourcePath);
    if (b.meta.wrap) clearAfter(box, b, el);
  }
  for (const p of paras) tidyParagraph(p);
}
