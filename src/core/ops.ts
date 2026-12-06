/**
 * 图片块的结构改动：并排、拆出、换位、删除。都返回改完的整篇行，适配层再算出最小改动写进编辑器。
 * 行号都按改之前的笔记算；块用 findBlocks 重新找，调用方传的是同一份行。
 */

import { type Block, findBlocks, lastLine, type Meta, writeMeta } from "./blocks";

export const MAX_ROW = 4;

/** 块的全部源码行（图片行 + 注释行） */
function blockLines(lines: string[], b: Block): string[] {
  return lines.slice(b.start, lastLine(b) + 1);
}

/** 按图片行和注释写出一块；注释没东西就不写。meta.caps 要和 imgLines 对齐（调用方维护） */
function emit(imgLines: string[], meta: Meta): string[] {
  const m: Meta = { ...meta };
  if (imgLines.length >= 2) {
    m.row = imgLines.length;
    if (m.cols && m.cols.length !== imgLines.length) delete m.cols;
    if (m.caps && (m.caps.length !== imgLines.length || !m.caps.some((c) => c.trim()))) delete m.caps;
    delete m.wrap;
    delete m.n;
  } else {
    // 只剩一张：它自己的题注变成这一块的题注（整行题注也留着，接在后面）
    const own = m.caps?.[0]?.trim();
    if (own) m.cap = m.cap?.trim() ? `${own} · ${m.cap.trim()}` : own;
    delete m.row;
    delete m.cols;
    delete m.caps;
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
  const meta = { ...b.meta };
  if (meta.cols) meta.cols = meta.cols.filter((_c, i) => i !== idx);
  if (meta.caps) meta.caps = meta.caps.filter((_c, i) => i !== idx);
  return replace(lines, b, emit(imgLines, meta));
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
  const moving = src.imgs[srcIdx].raw;
  if (src === dst || src.start === dst.start) return moveInRow(lines, srcStart, srcIdx, dstIdx, side);
  if (dst.imgs.length >= MAX_ROW) return null;
  const imgLines = dst.imgs.map((i) => i.raw);
  const at = side === "before" ? dstIdx : dstIdx + 1;
  imgLines.splice(at, 0, moving);
  const caps = capsOf(dst);
  caps.splice(at, 0, capsOf(src)[srcIdx] ?? "");
  const meta: Meta = { ...dst.meta, caps };
  // 单图的题注是这张图自己的，进了 caps；不再当整行题注
  if (dst.imgs.length === 1) delete meta.cap;
  delete meta.cols;
  const dstNext = emit(imgLines, meta);
  // 先改后面的块，前面的行号不受影响
  if (src.start > dst.start) {
    const afterSrc = removeImg(lines, src.start, srcIdx);
    return replace(afterSrc, dst, dstNext);
  }
  const replaced = replace(lines, dst, dstNext);
  return removeImg(replaced, src.start, srcIdx);
}

/** 同一行里换位：第 from 张挪到第 to 张的前面或后面；列宽跟着图走 */
export function moveInRow(lines: string[], start: number, from: number, to: number, side: Side): string[] | null {
  const b = find(lines, start);
  const order = b.imgs.map((_i, k) => k);
  const [moved] = order.splice(from, 1);
  let at = order.indexOf(to);
  if (at < 0) at = order.length;
  order.splice(side === "before" ? at : at + 1, 0, moved);
  if (order.every((v, k) => v === k)) return null;
  const meta: Meta = { ...b.meta };
  if (meta.cols) meta.cols = order.map((k) => b.meta.cols![k]);
  if (meta.caps) meta.caps = order.map((k) => b.meta.caps![k] ?? "");
  return replace(lines, b, emit(order.map((k) => b.imgs[k].raw), meta));
}

/** 把并排里第 idx 张拆出来，单独放在这一块后面（不带注释） */
export function splitOut(lines: string[], start: number, idx: number): string[] | null {
  const b = find(lines, start);
  if (b.imgs.length < 2) return null;
  const moving = b.imgs[idx].raw;
  const imgLines = b.imgs.map((i) => i.raw);
  imgLines.splice(idx, 1);
  const meta = { ...b.meta };
  if (meta.cols) meta.cols = meta.cols.filter((_c, i) => i !== idx);
  const own = capsOf(b)[idx];
  if (meta.caps) meta.caps = meta.caps.filter((_c, i) => i !== idx);
  const next = emit(imgLines, meta);
  // 拆剩一张时，整行题注、对齐留给剩下那张；拆出来的带上它自己的题注
  return replace(lines, b, [...next, ...single(moving, own)]);
}

/** 把块挪到第 line 行前面（拖到两段之间）；src 是并排里的一张时只挪那一张 */
export function moveTo(lines: string[], srcStart: number, srcIdx: number, line: number): string[] | null {
  const src = find(lines, srcStart);
  const whole = src.imgs.length === 1;
  if (line >= src.start && line <= lastLine(src) + 1) return null;
  const moving = whole ? blockLines(lines, src) : single(src.imgs[srcIdx].raw, capsOf(src)[srcIdx]);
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
