/**
 * 统一图片尺寸和对齐（#6）：把一篇笔记（或选中的几行）里的图一起改成同样宽、同样高，或同样的对齐。纯 TS，不碰 Obsidian。
 *
 * - 等宽：每张图写成 `|宽度`。
 * - 等高：按每张图的原始宽高比算出宽度，还是写 `|宽度`（不写 `|宽x高`，那样会拉变形，没装插件也一样好看）。
 * - 并排、拼图里的图本来就一行等高、铺满，不改宽度，只改整块的对齐。
 * - 文字环绕的图不改对齐（改对齐会取消环绕）；列表图没有注释，不改对齐。
 * - 对齐等于默认那种（一般是左，gogoga 主题「图片居中」时是居中）就不写，和工具条一样。
 *
 * 只改动过的那几行，别的原文一个字不动（同一行挨着写的并排、Linter 插的空行都保留）。
 */

import { type Align, expandInline, findBlocks, type Img, lastLine, type LineEdit, applyEdits, renderImg, writeMeta } from "./blocks";

export type SizeMode = "width" | "height";

export interface UniformOpts {
  /** 不给就不改尺寸 */
  size?: { mode: SizeMode; value: number };
  /** 不给就不改对齐 */
  align?: Align;
  /** 没设对齐时按什么显示（工具条同样的规则：等于默认就不写） */
  defAlign: Align;
  /** 只改这几行里的图（原文行号，含两头）；不给是整篇 */
  range?: { from: number; to: number };
}

export interface UniformResult {
  lines: string[];
  /** 改动了的行（原文行号，改之前的） */
  edits: LineEdit[];
  /** 改了的图（张） */
  changed: number;
  /** 范围里的图（张） */
  total: number;
  /** 等高时读不到原始尺寸、没改宽度的 */
  noRatio: number;
  /** 并排、拼图里没改宽度的 */
  inRow: number;
  /** 文字环绕、列表图没改对齐的 */
  keptAlign: number;
}

/** 宽度最小 16、最大 9999 */
function clampWidth(w: number): number {
  return Math.min(9999, Math.max(16, Math.round(w)));
}

/**
 * ratio：一张图的原始宽 / 高（等高时用；读不到返回 undefined，这张不改宽度）
 */
export function uniform(real: string[], o: UniformOpts, ratio: (img: Img) => number | undefined = () => undefined): UniformResult {
  const ex = expandInline(real);
  const res: UniformResult = { lines: real, edits: [], changed: 0, total: 0, noRatio: 0, inRow: 0, keptAlign: 0 };
  for (const b of findBlocks(ex.lines)) {
    const rs = ex.map[b.start];
    const re = ex.map[lastLine(b)];
    if (o.range && (re < o.range.from || rs > o.range.to)) continue;
    res.total += b.imgs.length;
    /** 同一行挨着写的并排（展开出来的）：整行一起写回 */
    const inline = b.imgs.length > 1 && ex.map[b.imgs[0].line] === ex.map[b.imgs[b.imgs.length - 1].line];
    const row = b.imgs.length > 1;
    const touched = new Set<number>();

    // 尺寸：单张图（含列表图）
    const imgs: Img[] = b.imgs.map((i) => ({ ...i }));
    if (o.size) {
      if (row) res.inRow += b.imgs.length;
      else {
        const img = imgs[0];
        let w: number | undefined;
        if (o.size.mode === "width") w = clampWidth(o.size.value);
        else {
          const r = ratio(img);
          if (r && Number.isFinite(r) && r > 0) w = clampWidth(o.size.value * r);
          else res.noRatio++;
        }
        if (w !== undefined && (img.width !== w || img.height !== undefined)) {
          img.width = w;
          img.height = undefined;
          touched.add(0);
        }
      }
    }

    // 对齐：写在注释里；链接里写的对齐（|right）挪进注释
    let metaText: string | null | undefined;
    if (o.align) {
      if (b.list || b.meta.wrap) res.keptAlign += b.imgs.length;
      else {
        const cur = b.meta.a ?? imgs.find((i) => i.align)?.align ?? o.defAlign;
        const linkAlign = imgs.some((i) => i.align);
        if (cur !== o.align || linkAlign || (b.meta.a !== undefined && o.align === o.defAlign)) {
          const meta = { ...b.meta };
          if (o.align === o.defAlign) delete meta.a;
          else meta.a = o.align;
          const text = writeMeta(meta);
          const old = b.metaLine === null ? null : ex.lines[b.metaLine];
          if (text !== old || linkAlign) {
            metaText = text;
            imgs.forEach((i, k) => {
              if (i.align) {
                i.align = undefined;
                touched.add(k);
              }
            });
          }
        }
      }
    }

    if (touched.size === 0 && metaText === undefined) continue;
    res.changed += b.imgs.length === 1 || metaText !== undefined ? b.imgs.length : touched.size;
    const metaOut = metaText !== undefined ? metaText : b.metaLine === null ? null : ex.lines[b.metaLine];
    if (inline) {
      // 一行写的并排：换成展开的写法（图片各一行 + 注释），和工具条改对齐一样
      const out = imgs.map((i, k) => (touched.has(k) ? renderImg(i) : i.raw));
      if (metaOut !== null) out.push(metaOut);
      res.edits.push({ from: rs, to: rs + 1, lines: out });
      continue;
    }
    for (const k of touched) {
      const line = ex.map[imgs[k].line];
      res.edits.push({ from: line, to: line + 1, lines: [renderImg(imgs[k])] });
    }
    if (metaText !== undefined) {
      if (b.metaLine !== null) {
        const line = ex.map[b.metaLine];
        res.edits.push({ from: line, to: line + 1, lines: metaText === null ? [] : [metaText] });
      } else if (metaText !== null) {
        const after = ex.map[b.end - 1] + 1;
        res.edits.push({ from: after, to: after, lines: [metaText] });
      }
    }
  }
  res.lines = res.edits.length ? applyEdits(real, res.edits) : real;
  return res;
}
