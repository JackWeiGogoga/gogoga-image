/**
 * 从图片库挑图插入（纯逻辑）：一张就是一行链接（要对齐、环绕、题注再跟一行注释）；
 * 2～4 张排成一行并排；更多的排成一块多行拼图（每行最多 4 张，尽量平均）。题注是整块的。
 */

import { type Align, chunkRows, expandInline, findBlocks, lastLine, MAX_GRID, type Meta, parseImgLine, placeBid, renderImg, type Wrap, writeMeta } from "./blocks";

export interface InsertOpts {
  a?: Align;
  wrap?: Wrap;
  cap?: string;
}

export const ROW_MAX = 4;

export function buildInsert(links: string[], o: InsertOpts): string[] {
  if (links.length === 0) return [];
  const cap = o.cap?.trim() || undefined;
  if (links.length === 1) {
    const meta: Meta = o.wrap ? { wrap: o.wrap, cap } : { a: o.a, cap };
    const m = writeMeta(meta);
    return m ? [links[0], m] : [links[0]];
  }
  // 超过一块拼图能放的：分成几块，中间空一行；题注写在最后一块
  const out: string[] = [];
  for (let i = 0; i < links.length; i += MAX_GRID) {
    const chunk = links.slice(i, i + MAX_GRID);
    if (out.length) out.push("");
    out.push(...chunk);
    const n = chunk.length;
    const meta: Meta = n >= 2 ? { row: n, a: o.a } : { a: o.a };
    if (n > ROW_MAX) meta.rows = chunkRows(n);
    if (i + MAX_GRID >= links.length) meta.cap = cap;
    const m = writeMeta(meta);
    if (m) out.push(m);
  }
  return out;
}

/**
 * 粘贴、拖入的几张图写成哪几行：设了显示宽度就写进链接（|宽度）；
 * row 时两张以上并排（同 buildInsert，一行最多 4 张），否则每张一行。
 */
export function pastedLines(links: string[], o: { width: number; row: boolean }): string[] {
  const sized = o.width > 0 ? links.map((l) => {
    const img = parseImgLine(l);
    return img ? renderImg({ ...img, width: o.width, height: undefined }) : l;
  }) : links;
  return o.row && sized.length >= 2 ? buildInsert(sized, {}) : sized;
}

/**
 * 接着粘贴的图片并进上面那块（用户反馈：粘完第一张，再粘的第 2、3 张自动和它并排）。
 * 光标在一块图片的最后一行末尾（刚粘完图就停在这里），或在紧挨着它下面的空行上：返回把这块改写成什么。
 * 一行满 4 张再粘就另起一行（成多行拼图），一块最多 MAX_GRID 张；环绕的、列表图、同一行写的几张不并。
 * last：刚粘完、笔记和光标都没动过时，刚粘的那块最后一行（实时预览里光标会被挪出块）。
 * 不并返回 null。行号都是原文的（from～to 两行都含）。
 */
export function joinPasted(real: string[], line: number, ch: number, links: string[], last?: number): { from: number; to: number; lines: string[] } | null {
  if (links.length === 0 || line < 0 || line >= real.length) return null;
  const cur = real[line];
  let target: number;
  // 刚粘完、光标没动过（实时预览里光标会被挪出图片块）：就是刚粘的那一块
  if (last !== undefined) target = last;
  else if (cur.trim() === "") target = line - 1;
  else if (ch >= cur.length) target = line;
  else return null;
  if (target < 0 || target >= real.length) return null;
  const ex = expandInline(real);
  const b = findBlocks(ex.lines).find((x) => ex.map[lastLine(x)] === target);
  if (!b || b.list || b.meta.wrap) return null;
  const start = ex.map[b.start];
  // 同一行挨着写的几张（展开出来的）：不动
  for (let k = b.start + 1; k <= lastLine(b); k++) if (ex.map[k] === ex.map[k - 1]) return null;
  const n0 = b.imgs.length;
  const n = n0 + links.length;
  if (n > MAX_GRID) return null;
  const meta: Meta = { ...b.meta };
  const rows = meta.rows ? [...meta.rows] : [n0];
  for (let i = 0; i < links.length; i++) {
    if (rows[rows.length - 1] < ROW_MAX) rows[rows.length - 1]++;
    else rows.push(1);
  }
  // 单张图的题注是这张图的：并排后挪到它自己那一格下面
  if (n0 === 1 && meta.cap) {
    meta.caps = [meta.cap];
    delete meta.cap;
  }
  if (meta.caps) meta.caps = [...meta.caps, ...links.map(() => "")];
  meta.row = n;
  if (rows.length > 1) meta.rows = rows;
  else delete meta.rows;
  delete meta.cols;
  const text = writeMeta(meta);
  if (text === null) return null;
  // 块 id 跟着挪到新的最后一行
  return { from: start, to: target, lines: [...placeBid([...b.imgs.map((i) => i.raw), ...links]), text] };
}

/** 列表图后面新起一项用的记号：缩进、符号不变，序号加一，任务框换成没勾的 */
export function nextListPrefix(prefix: string): string {
  // 标题里的图：后面新起普通的一行，不再接一个标题
  if (prefix.startsWith("#")) return "";
  return prefix
    .replace(/^([ \t]*)(\d{1,9})([.)])/, (_m, sp: string, n: string, d: string) => `${sp}${Number(n) + 1}${d}`)
    .replace(/\[[xX]\]/, "[ ]");
}

/** 一行里只有列表记号（「- 」「1. 」「- [ ] 」，或标题记号「## 」），后面还没写字 */
const ONLY_PREFIX = /^(?:[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?|#{1,6}[ \t]+)$/;

/**
 * 光标停在只有列表记号的一行（「- 」后面，#12）：图片直接接在记号后面，不另起一行。
 * 几张时第一张接在这一项，其余各起一项（序号接着编）。不是这种情况返回 null
 */
export function listPasted(before: string, after: string, links: string[], width: number): string | null {
  if (!ONLY_PREFIX.test(before) || after.trim() || !links.length) return null;
  const sized = pastedLines(links, { width, row: false });
  let prefix = before;
  return sized
    .map((l, i) => {
      if (i === 0) return l;
      prefix = nextListPrefix(prefix);
      return prefix + l;
    })
    .join("\n");
}
