/**
 * 从图片库挑图插入（纯逻辑）：一张就是一行链接（要对齐、环绕、题注再跟一行注释）；
 * 2～4 张排成一行并排；更多的排成一块多行拼图（每行最多 4 张，尽量平均）。题注是整块的。
 */

import { type Align, chunkRows, MAX_GRID, type Meta, parseImgLine, renderImg, type Wrap, writeMeta } from "./blocks";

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
