/**
 * 阅读视图（也是 PDF 导出走的路）：带注释的图片块换成我们的排版，注释本来就不显示。
 * 没带注释的单图不动，照原生显示（原生的点开放大、右键菜单都在）。
 *
 * 一块图片在阅读视图里是一个段落（<p> 里 图、<br>、图……），段落前面可能还连着几行文字：
 * 只把属于这块的那几张图从段落里摘出来，换成我们画的块，放在段落后面。
 */

import type { App, MarkdownPostProcessorContext } from "obsidian";
import { findBlocks, wrapEnd } from "../core/blocks";
import { renderBlock } from "./render";

export interface ReadingHost {
  app: App;
  enabled(): boolean;
}

export function readingProcessor(host: ReadingHost) {
  return (el: HTMLElement, ctx: MarkdownPostProcessorContext): void => {
    if (!host.enabled()) return;
    const info = ctx.getSectionInfo(el);
    if (!info) return;
    const lines = info.text.split("\n");
    const blocks = findBlocks(lines);
    if (blocks.length === 0) return;
    // 这一段是某个环绕块结束的地方：清掉浮动
    for (const b of blocks) {
      if (b.meta.wrap && wrapEnd(lines, b) === info.lineStart) el.addClass("ggi-clear");
    }
    const mine = blocks.filter((b) => b.metaLine !== null && b.start >= info.lineStart && b.end - 1 <= info.lineEnd);
    if (mine.length === 0) return;
    const p = el.querySelector(":scope > p");
    if (!p) return;
    // 段落里的图片（原生的嵌入 span、或 markdown 图片的 img），按出现顺序对应段落里的行
    const embeds = Array.from(p.querySelectorAll<HTMLElement>(":scope > .internal-embed, :scope > img"));
    const paraImgLines = lines.slice(info.lineStart, info.lineEnd + 1).map((t, k) => ({ k: info.lineStart + k, t })).filter(({ k }) => blocks.some((b) => k >= b.start && k < b.end));
    if (embeds.length < paraImgLines.length) return;
    // 段落末尾那几张图对应这几行（段落前面可能还有带图的文字行，那些图不在 embeds 末尾之外）
    const offset = embeds.length - paraImgLines.length;
    for (const b of mine) {
      const nodes: HTMLElement[] = [];
      for (let line = b.start; line < b.end; line++) {
        const idx = paraImgLines.findIndex((x) => x.k === line);
        if (idx >= 0) nodes.push(embeds[offset + idx]);
      }
      if (nodes.length !== b.imgs.length) continue;
      // 摘掉这几张图前后的换行，图片元素本身挪进我们的块里
      for (const n of nodes) {
        const prev = n.previousSibling;
        if (prev?.instanceOf(HTMLBRElement)) prev.remove();
        const next = n.nextSibling;
        if (next?.instanceOf(HTMLBRElement) && nodes.includes(next.nextSibling as HTMLElement)) next.remove();
        n.remove();
      }
      const box = createDiv();
      renderBlock(box, b, { app: host.app, sourcePath: ctx.sourcePath, reuse: nodes });
      p.after(box);
    }
    // 段落摘空了（只剩空白、换行）就去掉
    if (!p.textContent?.trim() && !p.querySelector("img, .internal-embed")) p.remove();
  };
}
