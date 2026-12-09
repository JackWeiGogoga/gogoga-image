/**
 * 图片块的结构改动：并排、多行拼图、拆出、换位、删除。都返回改完的整篇行，适配层再算出最小改动写进编辑器。
 * 行号都按改之前的笔记算；块用 findBlocks 重新找，调用方传的是同一份行。
 */

import { type Block, blockId, chunkRows, findBlocks, lastLine, MAX_GRID, type Meta, placeBid, ROW_MAX, rowOfImg, rowsOf, stripBid, validRows, writeMeta } from "./blocks";

export const MAX_ROW = ROW_MAX;

/** 块的全部源码行（图片行 + 注释行） */
function blockLines(lines: string[], b: Block): string[] {
  return lines.slice(b.start, lastLine(b) + 1);
}

/** 按图片行和注释写出一块；注释没东西就不写。meta.caps 要和 imgLines 对齐（调用方维护）。
 * 块 id 放回最后一行（bid 不给就用这几行里带的） */
function emit(lines0: string[], meta: Meta, bid?: string): string[] {
  const imgLines = placeBid(lines0, bid);
  const m: Meta = { ...meta };
  if (imgLines.length >= 2) {
    m.row = imgLines.length;
    if (m.rows) m.rows = m.rows.filter((r) => r > 0);
    if (!validRows(m.rows, imgLines.length)) {
      delete m.rows;
      if (imgLines.length > ROW_MAX) m.rows = chunkRows(imgLines.length);
    }
    if (m.cols && m.cols.length !== imgLines.length) delete m.cols;
    if (m.caps && (m.caps.length !== imgLines.length || !m.caps.some((c) => c.trim()))) delete m.caps;
    delete m.wrap;
    delete m.n;
  } else {
    // 只剩一张：它自己的题注变成这一块的题注（整行题注也留着，接在后面）
    const own = m.caps?.[0]?.trim();
    if (own) m.cap = m.cap?.trim() ? `${own} · ${m.cap.trim()}` : own;
    delete m.row;
    delete m.rows;
    delete m.cols;
    delete m.caps;
    delete m.w;
  }
  const text = writeMeta(m);
  return text === null ? imgLines : [...imgLines, text];
}

/** 块里每张图自己的题注：并排看 caps，单图就是它的题注 */
function capsOf(b: Block): string[] {
  if (b.imgs.length === 1) return [b.meta.cap ?? ""];
  return b.meta.caps && b.meta.caps.length === b.imgs.length ? [...b.meta.caps] : b.imgs.map(() => "");
}

/** 单独一张图（带上它自己的题注）的几行 */
function single(raw: string, cap: string): string[] {
  const m = cap.trim() ? writeMeta({ cap: cap.trim() }) : null;
  return m ? [raw, m] : [raw];
}

function find(lines: string[], start: number): Block {
  const b = findBlocks(lines).find((x) => x.start === start);
  if (!b) throw new Error(`no image block at line ${start}`);
  return b;
}

/** 把一块换成新行（返回整篇） */
function replace(lines: string[], b: Block, next: string[]): string[] {
  return [...lines.slice(0, b.start), ...next, ...lines.slice(lastLine(b) + 1)];
}

/** 删掉块里第 idx 张图；整块没图了就连注释一起删，前后留下两个空行时并成一个 */
export function removeImg(lines: string[], start: number, idx: number): string[] {
  const b = find(lines, start);
  if (b.imgs.length <= 1) {
    let from = b.start;
    let to = lastLine(b) + 1;
    if (from > 0 && to < lines.length && lines[from - 1].trim() === "" && lines[to].trim() === "") to++;
    else if (to === lines.length && from > 0 && lines[from - 1].trim() === "") from--;
    return [...lines.slice(0, from), ...lines.slice(to)];
  }
  const imgLines = b.imgs.map((i) => i.raw);
  imgLines.splice(idx, 1);
  const meta = { ...b.meta, rows: rowsLess(b, idx) };
  if (meta.cols) meta.cols = meta.cols.filter((_c, i) => i !== idx);
  if (meta.caps) meta.caps = meta.caps.filter((_c, i) => i !== idx);
  return replace(lines, b, emit(imgLines, meta, blockId(b)));
}

/** 去掉第 idx 张以后每行几张（那一行空了就没了） */
function rowsLess(b: Block, idx: number): number[] {
  const rows = rowsOf(b.meta, b.imgs.length);
  rows[rowOfImg(rows, idx).r]--;
  return rows.filter((r) => r > 0);
}

export type Side = "before" | "after";

/**
 * 把 src 块里第 srcIdx 张图挪到 dst 块第 dstIdx 张的前面或后面（并排）。
 * dst 已经有 4 张返回 null。每张图的题注跟着图走（并排里存成 caps）；挪的那张的对齐、环绕不带过去，
 * dst 的对齐、整行题注留着，列宽回到等高排满。
 */
export function joinRow(lines: string[], srcStart: number, srcIdx: number, dstStart: number, dstIdx: number, side: Side): string[] | null {
  const src = find(lines, srcStart);
  const dst = find(lines, dstStart);
  const moving = stripBid(src.imgs[srcIdx].raw);
  if (src === dst || src.start === dst.start) return moveInRow(lines, srcStart, srcIdx, dstIdx, side);
  const rows = rowsOf(dst.meta, dst.imgs.length);
  const { r } = rowOfImg(rows, dstIdx);
  if (rows[r] >= MAX_ROW || dst.imgs.length >= MAX_GRID) return null;
  rows[r]++;
  const imgLines = dst.imgs.map((i) => i.raw);
  const at = side === "before" ? dstIdx : dstIdx + 1;
  imgLines.splice(at, 0, moving);
  const caps = capsOf(dst);
  caps.splice(at, 0, capsOf(src)[srcIdx] ?? "");
  const meta: Meta = { ...dst.meta, caps, rows };
  // 单图的题注是这张图自己的，进了 caps；不再当整行题注
  if (dst.imgs.length === 1) delete meta.cap;
  delete meta.cols;
  const dstNext = emit(imgLines, meta, blockId(dst));
  // 先改后面的块，前面的行号不受影响
  if (src.start > dst.start) {
    const afterSrc = removeImg(lines, src.start, srcIdx);
    return replace(afterSrc, dst, dstNext);
  }
  const replaced = replace(lines, dst, dstNext);
  return removeImg(replaced, src.start, srcIdx);
}

/**
 * 同一块里换位：第 from 张挪到第 to 张的前面或后面；同一行里列宽跟着图走。
 * 拼图里挪到别的一行：进那一行（那一行满了返回 null），列宽回到等高排满
 */
export function moveInRow(lines: string[], start: number, from: number, to: number, side: Side): string[] | null {
  const b = find(lines, start);
  const rows = rowsOf(b.meta, b.imgs.length);
  const rf = rowOfImg(rows, from).r;
  const rt = rowOfImg(rows, to).r;
  if (rf !== rt) {
    if (rows[rt] >= MAX_ROW) return null;
    rows[rf]--;
    rows[rt]++;
  }
  const order = b.imgs.map((_i, k) => k);
  const [moved] = order.splice(from, 1);
  let at = order.indexOf(to);
  if (at < 0) at = order.length;
  order.splice(side === "before" ? at : at + 1, 0, moved);
  if (rf === rt && order.every((v, k) => v === k)) return null;
  const meta: Meta = { ...b.meta, rows };
  if (meta.cols) meta.cols = rf === rt ? order.map((k) => b.meta.cols![k]) : undefined;
  if (meta.caps) meta.caps = order.map((k) => b.meta.caps![k] ?? "");
  return replace(lines, b, emit(order.map((k) => b.imgs[k].raw), meta));
}

/** 把并排里第 idx 张拆出来，单独放在这一块后面（不带注释） */
export function splitOut(lines: string[], start: number, idx: number): string[] | null {
  const b = find(lines, start);
  if (b.imgs.length < 2) return null;
  const moving = stripBid(b.imgs[idx].raw);
  const imgLines = b.imgs.map((i) => i.raw);
  imgLines.splice(idx, 1);
  const meta = { ...b.meta, rows: rowsLess(b, idx) };
  if (meta.cols) meta.cols = meta.cols.filter((_c, i) => i !== idx);
  const own = capsOf(b)[idx];
  if (meta.caps) meta.caps = meta.caps.filter((_c, i) => i !== idx);
  const next = emit(imgLines, meta, blockId(b));
  // 拆剩一张时，整行题注、对齐留给剩下那张；拆出来的带上它自己的题注
  return replace(lines, b, [...next, ...single(moving, own)]);
}

export type Where = "above" | "below";

/**
 * 多行拼图：把 src 块里第 srcIdx 张拖到 dst 块第 r 行的上面或下面，自己单独成一行。
 * 同一块里挪也行（从别的行拿出来）；原地不动返回 null。列宽回到等高排满
 */
export function newRow(lines: string[], srcStart: number, srcIdx: number, dstStart: number, r: number, where: Where): string[] | null {
  const src = find(lines, srcStart);
  const dst = find(lines, dstStart);
  const caps = capsOf(dst);
  const items = dst.imgs.map((im, k) => ({ raw: im.raw, cap: caps[k] ?? "" }));
  const rows = rowsOf(dst.meta, dst.imgs.length);
  const groups = rows.map((n, k) => items.slice(rows.slice(0, k).reduce((a, x) => a + x, 0), rows.slice(0, k).reduce((a, x) => a + x, 0) + n));
  let at = where === "above" ? r : r + 1;
  const same = src.start === dst.start;
  let moving: { raw: string; cap: string };
  if (same) {
    const { r: rf, first } = rowOfImg(rows, srcIdx);
    // 本来就单独一行、放回自己上面或下面：不动
    if (groups[rf].length === 1 && (at === rf || at === rf + 1)) return null;
    [moving] = groups[rf].splice(srcIdx - first, 1);
    if (groups[rf].length === 0) {
      groups.splice(rf, 1);
      if (rf < at) at--;
    }
  } else {
    if (dst.imgs.length >= MAX_GRID) return null;
    moving = { raw: stripBid(src.imgs[srcIdx].raw), cap: capsOf(src)[srcIdx] ?? "" };
  }
  groups.splice(at, 0, [moving]);
  const flat = groups.flat();
  const meta: Meta = { ...dst.meta, rows: groups.map((g) => g.length), caps: flat.map((x) => x.cap), cols: undefined };
  if (dst.imgs.length === 1) delete meta.cap;
  const dstNext = emit(flat.map((x) => x.raw), meta, blockId(dst));
  if (same) return replace(lines, dst, dstNext);
  if (src.start > dst.start) return replace(removeImg(lines, src.start, srcIdx), dst, dstNext);
  return removeImg(replace(lines, dst, dstNext), src.start, srcIdx);
}

/** 排成拼图：每行 per 张（per 不小于张数就是排成一行）；列宽回到等高排满 */
export function arrange(lines: string[], start: number, per: number): string[] | null {
  const b = find(lines, start);
  const n = b.imgs.length;
  if (n < 2) return null;
  const rows = per >= n ? [n] : chunkRows(n, per);
  const now = rowsOf(b.meta, n);
  if (rows.length === now.length && rows.every((x, k) => x === now[k])) return null;
  return replace(lines, b, emit(b.imgs.map((i) => i.raw), { ...b.meta, rows, cols: undefined }));
}

/** 这块下面隔着空行（或紧挨着）的下一块图片：能合成拼图的才返回（不是列表图、不环绕） */
export function nextMergeable(lines: string[], start: number): Block | null {
  const blocks = findBlocks(lines);
  const k = blocks.findIndex((x) => x.start === start);
  const a = blocks[k];
  const b = blocks[k + 1];
  if (!a || !b || a.list || b.list || a.meta.wrap || b.meta.wrap) return null;
  for (let i = lastLine(a) + 1; i < b.start; i++) if (lines[i].trim() !== "") return null;
  if (a.imgs.length + b.imgs.length > MAX_GRID) return null;
  return b;
}

/** 和下面的图片合成一块拼图：各自原来的行照旧（单图自己一行），中间的空行去掉；整块题注接起来 */
function mergeIsRow(a: Block, b: Block): boolean {
  return rowsOf(a.meta, a.imgs.length).length === 1 && rowsOf(b.meta, b.imgs.length).length === 1 && a.imgs.length + b.imgs.length <= MAX_ROW;
}

/** 「和下面的图片合成」会不会排成一行（菜单上叫「并排」还是「合成拼图」） */
export function mergeNextIsRow(lines: string[], start: number): boolean {
  const b = nextMergeable(lines, start);
  return !!b && mergeIsRow(find(lines, start), b);
}

/**
 * 和下面隔着空行的图片合成一块（群友 12-07：两张单图合成后只是上下间隙变小，以为是并排）：
 * 两块都只有一行、合起来不超过一行的上限时并排成一行，不然上下拼成多行拼图
 */
export function mergeNext(lines: string[], start: number): string[] | null {
  const a = find(lines, start);
  const b = nextMergeable(lines, start);
  if (!b) return null;
  const whole = (x: Block) => (x.imgs.length > 1 ? x.meta.cap?.trim() ?? "" : "");
  const cap = [whole(a), whole(b)].filter((c) => c).join(" · ");
  // 两块都只有一行、合起来一行放得下：排成一行（并排）；不然各自的行照旧，上下拼成多行拼图
  const rows = mergeIsRow(a, b) ? undefined : [...rowsOf(a.meta, a.imgs.length), ...rowsOf(b.meta, b.imgs.length)];
  const meta: Meta = { ...a.meta, rows, caps: [...capsOf(a), ...capsOf(b)], cols: undefined, cap: cap || undefined };
  const next = emit([...a.imgs, ...b.imgs].map((i) => i.raw), meta);
  return [...lines.slice(0, a.start), ...next, ...lines.slice(lastLine(b) + 1)];
}

/** 把块挪到第 line 行前面（拖到两段之间）；src 是并排里的一张时只挪那一张 */
export function moveTo(lines: string[], srcStart: number, srcIdx: number, line: number): string[] | null {
  const src = find(lines, srcStart);
  const whole = src.imgs.length === 1;
  if (line >= src.start && line <= lastLine(src) + 1) return null;
  const moving = whole ? blockLines(lines, src) : single(stripBid(src.imgs[srcIdx].raw), capsOf(src)[srcIdx]);
  const removed = removeImg(lines, src.start, srcIdx);
  // 删掉的行在目标前面时，目标行号往前挪
  const shift = line > src.start ? lines.length - removed.length : 0;
  const at = line - shift;
  return [...removed.slice(0, at), ...moving, ...removed.slice(at)];
}

/** 并排排版：各张图的宽度和整行高度。ratios 是各张宽高比，cols 是用户拖过的列宽比例 */
export function rowLayout(ratios: number[], width: number, gap: number, cols?: number[]): { height: number; widths: number[] } {
  const n = ratios.length;
  const room = Math.max(0, width - gap * (n - 1));
  const r = ratios.map((x) => (Number.isFinite(x) && x > 0 ? x : 1));
  const sum = r.reduce((a, b) => a + b, 0);
  const height = room / sum;
  if (!cols || cols.length !== n) return { height, widths: r.map((x) => x * height) };
  const cs = cols.reduce((a, b) => a + b, 0);
  return { height, widths: cols.map((c) => (c / cs) * room) };
}

/**
 * 块里第 idx 张图被别的插件换成了不是图片的嵌入（比如 Excalidraw 标注后换成画板）：
 * 单图连注释一起换成那一行（对齐、题注对画板不起作用，留着会变成露在外面的注释）；
 * 并排、拼图里的那张拆出来放在块后面，剩下的照常排。
 */
export function replaceWithEmbed(lines: string[], start: number, idx: number, text: string): string[] {
  const b = find(lines, start);
  if (b.imgs.length <= 1) return replace(lines, b, [b.imgs[0]?.bid ? `${stripBid(text)} ^${b.imgs[0].bid}` : text]);
  const imgLines = b.imgs.map((i) => i.raw);
  imgLines.splice(idx, 1);
  const meta = { ...b.meta, rows: rowsLess(b, idx) };
  if (meta.cols) meta.cols = meta.cols.filter((_c, i) => i !== idx);
  if (meta.caps) meta.caps = meta.caps.filter((_c, i) => i !== idx);
  return replace(lines, b, [...emit(imgLines, meta, blockId(b)), text]);
}
