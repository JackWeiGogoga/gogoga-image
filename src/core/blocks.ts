/**
 * 笔记里的图片块：认图片行、认后面那一行注释、写回。纯 TS，不碰 Obsidian。
 *
 * 文件格式（见方案「存储格式」）：
 *   ![[a.png|300]]                                  ← 图片行：顶格、一行只有一张图
 *   <!-- gogoga-image: {"a":"center","cap":"…"} --> ← 注释：紧跟在图片行下面
 *
 * 一条注释管它上面紧挨着的几张图：row 写几张就管几张（并排，2～4 张），不写就只管一张。
 * 多行拼图：rows 写每行几张（每行 1～4 张，加起来等于 row），如 {"row":5,"rows":[2,3]}；cols、caps 还是每张图一个，按顺序。
 * 没被注释管到的图片行各自是一块（原样显示）。注释坏了、上面没有图片，就当它不存在。
 *
 * 列表项里只有一张图（`- ![[a.png|300]]`、`  1. ![](a.png)`）也认，算「列表图」：只能改宽度、裁剪标注这些，
 * 不管注释（对齐、环绕、题注、并排要在图片下面写一行注释，写进列表会打断列表，脑图笔记里列表就是节点）。
 */

export type Align = "left" | "center" | "right";
export type Wrap = "left" | "right";

export interface Meta {
  /** 对齐 */
  a?: Align;
  /** 文字环绕：图片浮到哪一边 */
  wrap?: Wrap;
  /** 环绕时只绕后面几段；不写就绕到下一个标题或分隔线 */
  n?: number;
  /** 并排：管上面几张图（一行 2～4；多行拼图最多 MAX_GRID 张） */
  row?: number;
  /** 多行拼图：每行几张（每行 1～4，至少两行，加起来等于 row）；一行的并排不写 */
  rows?: number[];
  /** 并排时各列宽度的比例；不写就按图片原比例等高排满 */
  cols?: number[];
  /** 并排、拼图整组的宽度（像素，拖整组的四个角，B 站 HoはLeroi）；不写就排满（每张最大到原图大小） */
  w?: number;
  /** 题注（并排时是整行的题注） */
  cap?: string;
  /** 并排时每张图各自的题注（和 row 一样长，没有的是空字符串） */
  caps?: string[];
  /** 深色主题下反色（黑字白底的截图、图表在深色下不刺眼） */
  inv?: boolean;
}

export interface Img {
  /** 在第几行（从 0 数） */
  line: number;
  /** 这一行原文 */
  raw: string;
  kind: "wiki" | "md";
  /** 链接目标：wiki 是 [[ ]] 里竖线前面的部分，md 是括号里的地址（去掉尖括号） */
  target: string;
  /** 替代文字（wiki 是竖线后面不是尺寸、不是对齐的那一段） */
  alt: string;
  width?: number;
  height?: number;
  /** 链接里写的对齐（兼容 Image Captions 的 |left / |right / |center） */
  align?: Align;
  /** 列表图：行首的列表记号连同缩进（如「  - 」「1. 」）；顶格的图没有 */
  prefix?: string;
  /** 行尾的块 id（` ^id`）：Obsidian 只认段落最后一行的，整块共用一个，始终放在块的最后一张图上（见 placeBid） */
  bid?: string;
}

export interface Block {
  /** 第一张图在第几行 */
  start: number;
  /** 最后一张图的下一行（不含注释） */
  end: number;
  /** 注释在第几行；没有是 null */
  metaLine: number | null;
  imgs: Img[];
  meta: Meta;
  /** 列表图（列表项里只有这一张图）：没有注释、不能并排 */
  list?: boolean;
}

export const META_PREFIX = "<!-- gogoga-image:";
/** 一行最多几张 */
export const ROW_MAX = 4;
/** 一块拼图最多几张 */
export const MAX_GRID = 40;

/** rows 对不对：至少两行、每行 1～ROW_MAX 张、加起来是 n */
export function validRows(rows: unknown, n: number): rows is number[] {
  return Array.isArray(rows) && rows.length >= 2 && rows.every((r) => Number.isInteger(r) && r >= 1 && r <= ROW_MAX) && rows.reduce((a: number, b: number) => a + b, 0) === n;
}

/** n 张图按每行最多 per 张从前往后排（最后一行可能少）；per 不给时尽量平均（5 张 3+2、7 张 4+3） */
export function chunkRows(n: number, per?: number): number[] {
  if (per) {
    const out: number[] = [];
    for (let left = n; left > 0; left -= per) out.push(Math.min(per, left));
    return out;
  }
  const k = Math.ceil(n / ROW_MAX);
  const base = Math.floor(n / k);
  return Array.from({ length: k }, (_v, i) => base + (i < n % k ? 1 : 0));
}

/** 块里每行几张（一行的并排、单图都是一行） */
export function rowsOf(meta: Meta, n: number): number[] {
  if (validRows(meta.rows, n)) return [...meta.rows];
  return n > ROW_MAX ? chunkRows(n) : [n];
}

/** 第 i 张在第几行、这一行从第几张开始 */
export function rowOfImg(rows: number[], i: number): { r: number; first: number } {
  let first = 0;
  for (let r = 0; r < rows.length; r++) {
    if (i < first + rows[r]) return { r, first };
    first += rows[r];
  }
  return { r: rows.length - 1, first: first - rows[rows.length - 1] };
}
const META_RE = /^<!-- gogoga-image:\s*(\{.*\})\s*-->\s*$/;
const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|tiff?)$/i;
const SIZE_RE = /^\s*(\d{1,5})(?:\s*x\s*(\d{1,5}))?\s*$/;
const ALIGNS: Align[] = ["left", "center", "right"];

/** 链接竖线后面的几段：尺寸、对齐、其余算替代文字 */
function readParams(parts: string[]): Pick<Img, "alt" | "width" | "height" | "align"> {
  const out: Pick<Img, "alt" | "width" | "height" | "align"> = { alt: "" };
  const alt: string[] = [];
  for (const p of parts) {
    const s = SIZE_RE.exec(p);
    if (s && out.width === undefined) {
      out.width = Number(s[1]);
      if (s[2]) out.height = Number(s[2]);
      continue;
    }
    const a = p.trim().toLowerCase() as Align;
    if (ALIGNS.includes(a) && out.align === undefined) {
      out.align = a;
      continue;
    }
    alt.push(p);
  }
  out.alt = alt.join("|");
  return out;
}

/**
 * 题注写进替代文字（#11，「把替代文字当题注」开着时）：方括号、竖线会把链接拆坏，换掉；
 * 整段像尺寸（800、800x600）或对齐（left）时会被读成别的东西，返回 null，调用方改存进注释
 */
export function altCaption(text: string): string | null {
  const v = text.replace(/[[\]]/g, "").replace(/\|/g, "/").replace(/\s+/g, " ").trim();
  if (SIZE_RE.test(v) || ALIGNS.includes(v.toLowerCase() as Align)) return null;
  return v;
}

const WIKI_RE = /^!\[\[([^\]|]+)((?:\|[^\]]*)?)\]\]$/;
const MD_RE = /^!\[([^\]]*)\]\((<[^>]+>|[^\s)]+)(\s+"[^"]*")?\)$/;
/**
 * 行首记号：列表（缩进 + -、*、+ 或 1. 1) + 空白），或标题（# ～ ######  + 空白）。
 * 标题里的图（B 站 侧耳倾听Wind：脑图模式下给标题节点粘图，写成 `### ![[图.png]]`）和列表图一样只换记号后面的链接，不写注释、不并排
 */
const LIST_RE = /^([ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+|#{1,6}[ \t]+)/;

/** 这一行是不是一张独占一行的图片（顶格，或者列表项里只有它；前后空白不算） */
export function parseImgLine(text: string, line = 0): Img | null {
  const li = LIST_RE.exec(text);
  if (!li && /^\s/.test(text)) return null;
  const prefix = li ? li[1] : "";
  let t = text.slice(prefix.length).trimEnd();
  const id = prefix ? null : BID_RE.exec(t);
  if (id) t = t.slice(0, id.index);
  const img = parseLink(t, text, line);
  if (img && prefix) img.prefix = prefix;
  if (img && id) img.bid = id[1];
  return img;
}

/** 行尾的块 id（B 站 groveree：在别处引用整个拼图 ![[笔记#^id]]） */
const BID_RE = /\s+\^([A-Za-z0-9-]+)$/;

export function stripBid(raw: string): string {
  return raw.replace(BID_RE, "");
}

/** 块的 id（在哪张图上都算） */
export function blockId(b: Block): string | undefined {
  return b.imgs.find((i) => i.bid)?.bid;
}

/** 整块的图片行：块 id 只留一个，放在最后一行（Obsidian 只认段落最后一行的）；bid 不给就用这几行里的第一个 */
export function placeBid(imgLines: string[], bid?: string): string[] {
  const id = bid ?? imgLines.map((l) => BID_RE.exec(l)?.[1]).find((x) => x);
  const out = imgLines.map(stripBid);
  if (id && out.length) out[out.length - 1] += ` ^${id}`;
  return out;
}

function parseLink(t: string, text: string, line: number): Img | null {
  const w = WIKI_RE.exec(t);
  if (w) {
    const target = w[1].trim();
    const path = target.split("#")[0];
    if (!IMG_EXT.test(path)) return null;
    const parts = w[2] ? w[2].slice(1).split("|") : [];
    return { line, raw: text, kind: "wiki", target, ...readParams(parts) };
  }
  const m = MD_RE.exec(t);
  if (m) {
    let url = m[2];
    if (url.startsWith("<")) url = url.slice(1, -1);
    const bare = url.split(/[?#]/)[0];
    // 本地图片要看扩展名；网络图片很多没扩展名（带参数的 CDN 地址），一律算
    if (!/^https?:\/\//i.test(url) && !IMG_EXT.test(decodeSafe(bare))) return null;
    const [first, ...rest] = m[1].split("|");
    const p = readParams(rest);
    return { line, raw: text, kind: "md", target: url, ...p, alt: [first, p.alt].filter((x) => x).join("|") };
  }
  return null;
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function num(v: unknown, lo: number, hi: number): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined;
}

/** 读注释；不是我们的注释、JSON 坏了返回 null。不认识的字段、不合法的值丢掉 */
export function parseMeta(text: string): Meta | null {
  const m = META_RE.exec(text);
  if (!m) return null;
  let o: unknown;
  try {
    o = JSON.parse(m[1]);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const r = o as Record<string, unknown>;
  const out: Meta = {};
  if (ALIGNS.includes(r.a as Align)) out.a = r.a as Align;
  if (r.wrap === "left" || r.wrap === "right") out.wrap = r.wrap;
  const n = num(r.n, 1, 99);
  if (n !== undefined) out.n = Math.round(n);
  const row = num(r.row, 2, MAX_GRID);
  if (row !== undefined) out.row = Math.round(row);
  if (out.row && validRows(r.rows, out.row)) out.rows = r.rows;
  const w = num(r.w, 16, 9999);
  if (out.row && w !== undefined) out.w = Math.round(w);
  if (Array.isArray(r.cols) && r.cols.length >= 2 && r.cols.every((c) => num(c, 0.01, 1000) !== undefined)) out.cols = r.cols as number[];
  if (typeof r.cap === "string" && r.cap.trim()) out.cap = r.cap;
  if (Array.isArray(r.caps) && r.caps.length >= 2 && r.caps.every((c) => typeof c === "string") && r.caps.some((c) => c.trim())) out.caps = r.caps;
  if (r.inv === true || r.inv === 1) out.inv = true;
  return out;
}

/** 写注释：只写非默认的字段，顺序固定；没东西可写返回 null（注释行该删掉） */
export function writeMeta(meta: Meta): string | null {
  const o: Record<string, unknown> = {};
  // 左对齐也写：主题把默认对齐改成居中时（--ggi-default-align），明确选了左对齐的要记住。跟着默认走的 a 是 undefined
  if (meta.a) o.a = meta.a;
  if (meta.wrap) o.wrap = meta.wrap;
  if (meta.wrap && meta.n) o.n = meta.n;
  if (meta.row && meta.row >= 2) {
    o.row = meta.row;
    if (validRows(meta.rows, meta.row)) o.rows = meta.rows;
    if (meta.cols && meta.cols.length === meta.row) o.cols = meta.cols.map((c) => Math.round(c * 100) / 100);
    if (meta.w) o.w = Math.round(meta.w);
    if (meta.caps && meta.caps.length === meta.row && meta.caps.some((c) => c.trim())) o.caps = meta.caps.map((c) => c.trim());
  }
  if (meta.cap?.trim()) o.cap = meta.cap.trim();
  if (meta.inv) o.inv = 1;
  if (Object.keys(o).length === 0) return null;
  // 题注里的 -- 会提前结束 HTML 注释：写成 JSON 转义（读回来还是原文）
  const json = JSON.stringify(o).replace(/--/g, "-\\u002d").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `${META_PREFIX} ${json} -->`;
}

/** 哪些行在代码块、公式块、文件头属性里（这些地方的「图片」不是图片） */
function skipMask(lines: string[]): boolean[] {
  const skip = new Array<boolean>(lines.length).fill(false);
  let i = 0;
  if (lines[0]?.trim() === "---") {
    for (let j = 1; j < lines.length; j++) {
      if (lines[j].trim() === "---" || lines[j].trim() === "...") {
        for (let k = 0; k <= j; k++) skip[k] = true;
        i = j + 1;
        break;
      }
    }
  }
  let fence: string | null = null;
  let math = false;
  for (; i < lines.length; i++) {
    const t = lines[i];
    if (fence) {
      skip[i] = true;
      if (new RegExp(`^\\s{0,3}${fence[0]}{${fence.length},}\\s*$`).test(t)) fence = null;
      continue;
    }
    if (math) {
      skip[i] = true;
      if (t.trim().endsWith("$$")) math = false;
      continue;
    }
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(t);
    if (f) {
      fence = f[1];
      skip[i] = true;
      continue;
    }
    if (t.trim().startsWith("$$")) {
      skip[i] = true;
      const rest = t.trim().slice(2);
      if (!rest.trim().endsWith("$$")) math = true;
      continue;
    }
  }
  return skip;
}

/** 找出笔记里所有图片块（按行号排好） */
export function findBlocks(lines: string[]): Block[] {
  const skip = skipMask(lines);
  const imgs: (Img | null)[] = lines.map((t, i) => (skip[i] ? null : parseImgLine(t, i)));
  const owned = new Array<boolean>(lines.length).fill(false);
  const blocks: Block[] = [];
  // 先认注释：每条管它上面紧挨着的几张图
  for (let i = 0; i < lines.length; i++) {
    if (skip[i] || !lines[i].startsWith(META_PREFIX)) continue;
    const meta = parseMeta(lines[i]);
    if (!meta) continue;
    const want = meta.row ?? 1;
    let s = i;
    while (s > 0 && i - s < want && imgs[s - 1] && !imgs[s - 1]!.prefix && !owned[s - 1]) s--;
    if (s === i) continue;
    const got = i - s;
    if (got < 2) {
      delete meta.row;
      delete meta.rows;
      delete meta.cols;
      delete meta.caps;
    } else {
      meta.row = got;
      if (meta.cols && meta.cols.length !== got) delete meta.cols;
      if (meta.caps && meta.caps.length !== got) delete meta.caps;
      // 每行几张对不上（上面的图少了）：超过一行能放的按平均分行，否则排成一行
      if (!validRows(meta.rows, got)) {
        delete meta.rows;
        if (got > ROW_MAX) meta.rows = chunkRows(got);
      }
    }
    // 并排的不环绕
    if (meta.row) {
      delete meta.wrap;
      delete meta.n;
    }
    for (let k = s; k < i; k++) owned[k] = true;
    blocks.push({ start: s, end: i, metaLine: i, imgs: imgs.slice(s, i) as Img[], meta });
  }
  // 剩下的图片行各自一块
  for (let i = 0; i < lines.length; i++) {
    const img = imgs[i];
    if (!img || owned[i]) continue;
    if (img.prefix) {
      blocks.push({ start: i, end: i + 1, metaLine: null, imgs: [img], meta: {}, list: true });
      continue;
    }
    blocks.push({ start: i, end: i + 1, metaLine: null, imgs: [img], meta: img.align ? { a: img.align } : {} });
  }
  return blocks.sort((a, b) => a.start - b.start);
}

/**
 * 同一行挨着写的几张图（`![[a.png]]![[b.png]]`，中间只有空白）当成并排：
 * 读的时候把这一行展开成「每张一行 + 一行 row 注释」（虚的，map 记每一行来自原文第几行），
 * 块、改动都按展开后的行算；写回时只有动过的那一行换成展开的写法，没动的照原样（见 collapseEdit）。
 */
export interface Expanded {
  lines: string[];
  /** 展开后第 k 行来自原文第几行 */
  map: number[];
}

const WIKI_TOKEN = /^!\[\[[^\]\n]+\]\]/;
const MD_TOKEN = /^!\[[^\]\n]*\]\((?:<[^>\n]+>|[^\s)]+)(?:\s+"[^"\n]*")?\)/;

/** 一行里只有 2～4 张图（中间只有空白）：返回每张图的原文；否则 null */
export function splitInline(text: string): string[] | null {
  if (/^\s/.test(text)) return null;
  const out: string[] = [];
  let s = text.trimEnd();
  while (s) {
    const m = WIKI_TOKEN.exec(s) ?? MD_TOKEN.exec(s);
    if (!m || !parseLink(m[0], m[0], 0)) return null;
    out.push(m[0]);
    s = s.slice(m[0].length).replace(/^[ \t]+/, "");
    if (out.length > 4) return null;
  }
  return out.length >= 2 ? out : null;
}

/**
 * 格式化工具（Linter 的「段落间空行」）会在每行之间插空行，图片和下面的注释、并排的几张图就分开了（图片 #2）。
 * 注释往上数它要管的几张图，中间只隔着空行的：这些空行在展开后的行里去掉，读起来和紧挨着一样。
 * 隔着文字、列表图、别的注释就不算；注释上面没有图也不算。
 */
function looseBlanks(lines: string[], skip: boolean[]): Set<number> {
  const drop = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    if (skip[i] || !lines[i].startsWith(META_PREFIX)) continue;
    const meta = parseMeta(lines[i]);
    if (!meta) continue;
    const want = meta.row ?? 1;
    const blanks: number[] = [];
    let got = 0;
    let keep = 0;
    for (let j = i - 1; j >= 0 && got < want; j--) {
      if (skip[j]) break;
      if (lines[j].trim() === "") {
        blanks.push(j);
        continue;
      }
      const img = parseImgLine(lines[j], j);
      if (!img || img.prefix) break;
      got++;
      keep = blanks.length;
    }
    for (const b of blanks.slice(0, keep)) drop.add(b);
  }
  return drop;
}

export function expandInline(lines: string[]): Expanded {
  const skip = skipMask(lines);
  const drop = looseBlanks(lines, skip);
  const out: string[] = [];
  const map: number[] = [];
  lines.forEach((t, i) => {
    if (drop.has(i)) return;
    const parts = skip[i] ? null : splitInline(t);
    if (!parts) {
      out.push(t);
      map.push(i);
      return;
    }
    for (const p of [...parts, writeMeta({ row: parts.length })!]) {
      out.push(p);
      map.push(i);
    }
  });
  return { lines: out, map };
}

/** 原文第 real 行在展开后从第几行开始（超出末尾按多出的行数往后算） */
export function toExpanded(ex: Expanded, real: number): number {
  const k = ex.map.findIndex((r) => r >= real);
  if (k >= 0) return k;
  const last = ex.map.length ? ex.map[ex.map.length - 1] : -1;
  return ex.lines.length + (real - last - 1);
}

/** 展开后第 k 行在原文第几行 */
export function toReal(ex: Expanded, k: number): number {
  if (k < ex.map.length) return ex.map[k];
  const last = ex.map.length ? ex.map[ex.map.length - 1] : -1;
  return last + 1 + (k - ex.map.length);
}

/**
 * 展开后的行从 ex.lines 改成了 after：换算回原文。改动碰到的那几行原文（同一行展开的几行算一行）
 * 换成 after 里对应的部分，其余原文不动。
 */
export function collapseEdit(real: string[], ex: Expanded, after: string[]): string[] {
  const B = ex.lines;
  const n = B.length;
  const m = after.length;
  let a = 0;
  while (a < n && a < m && B[a] === after[a]) a++;
  if (a === n && a === m) return real.slice();
  let b = 0;
  while (b < n - a && b < m - a && B[n - 1 - b] === after[m - 1 - b]) b++;
  let ca = a;
  let ce = n - b;
  if (ca < n) while (ca > 0 && ex.map[ca - 1] === ex.map[ca]) ca--;
  else ca = n;
  if (ce < ca) ce = ca;
  while (ce > ca && ce < n && ex.map[ce] === ex.map[ce - 1]) ce++;
  const rs = ca < n ? ex.map[ca] : real.length;
  const re = ce > ca ? ex.map[ce - 1] + 1 : rs;
  return [...real.slice(0, rs), ...after.slice(ca, m - (n - ce)), ...real.slice(re)];
}

/** 块占的最后一行（含注释） */
export function lastLine(b: Block): number {
  return b.metaLine ?? b.end - 1;
}

/** 某一行在不在某块里（图片行或注释行） */
export function blockAtLine(blocks: Block[], line: number): Block | undefined {
  return blocks.find((b) => line >= b.start && line <= lastLine(b));
}

/** 按字段写回一张图（链接里的对齐不写：对齐都放注释里） */
export function renderImg(img: Img): string {
  const pre = img.prefix ?? "";
  const size = img.width !== undefined ? String(img.width) + (img.height !== undefined ? "x" + img.height : "") : "";
  if (img.kind === "wiki") {
    const parts = [img.alt, size].filter((x) => x);
    return `${pre}![[${img.target}${parts.map((p) => "|" + p).join("")}]]${bidOf(img)}`;
  }
  const m = MD_RE.exec(linkPart(img));
  const url = m ? m[2] : /[\s()]/.test(img.target) ? `<${img.target}>` : img.target;
  const title = m?.[3] ?? "";
  // 没有替代文字时宽度也要写在竖线后面（`![|300](a.png)`）：只写 `![300]` 会被当成替代文字
  return `${pre}![${img.alt}${size ? "|" + size : ""}](${url}${title})${bidOf(img)}`;
}

function bidOf(img: Img): string {
  return img.bid ? ` ^${img.bid}` : "";
}

/** 这一行里链接那一段（列表图去掉前面的列表记号） */
function linkPart(img: Img): string {
  const raw = img.prefix && img.raw.startsWith(img.prefix) ? img.raw.slice(img.prefix.length) : img.raw;
  return stripBid(raw.trimEnd());
}

/** 改一张图的宽度（null 去掉宽度；高度跟着去掉，按原比例），返回新的这一行 */
export function setImgWidth(img: Img, width: number | null): string {
  return renderImg({ ...img, width: width === null ? undefined : Math.max(16, Math.round(width)), height: undefined });
}

/** 文本改动：把 [from, to) 这几行换成 lines（行号是改之前的） */
export interface LineEdit {
  from: number;
  to: number;
  lines: string[];
}

/** 改块的注释：patch 里 undefined 的字段删掉。返回一处改动（可能是加、改、删注释行）；没变返回 null */
export function editMeta(b: Block, patch: Partial<Record<keyof Meta, unknown>>): LineEdit | null {
  const next: Meta = { ...b.meta };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === null) delete (next as Record<string, unknown>)[k];
    else (next as Record<string, unknown>)[k] = v;
  }
  if (next.row && next.rows && !validRows(next.rows, next.row)) delete next.rows;
  if (next.row) {
    delete next.wrap;
    delete next.n;
  }
  if (next.wrap) delete next.a;
  if (!next.wrap) delete next.n;
  const text = writeMeta(next);
  // 链接里写的对齐（Image Captions 的 |right）：改过之后统一挪进注释，链接里去掉
  const relink = b.imgs.filter((i) => i.align).map((i) => ({ line: i.line, text: renderImg(i) }));
  if (b.metaLine === null) {
    if (text === null && relink.length === 0) return null;
    const lines = b.imgs.map((i) => relink.find((r) => r.line === i.line)?.text ?? i.raw);
    if (text !== null) lines.push(text);
    return { from: b.start, to: b.end, lines };
  }
  const lines = b.imgs.map((i) => relink.find((r) => r.line === i.line)?.text ?? i.raw);
  if (text !== null) lines.push(text);
  return { from: b.start, to: b.metaLine + 1, lines };
}

/** 应用一组改动（行号都是改之前的；不能重叠），返回新行 */
export function applyEdits(lines: string[], edits: LineEdit[]): string[] {
  const sorted = [...edits].sort((a, b) => b.from - a.from);
  const out = [...lines];
  for (const e of sorted) out.splice(e.from, e.to - e.from, ...e.lines);
  return out;
}

/**
 * 环绕从哪一行之后结束：n 段之后，或者下一个标题、分隔线（返回那一段开头的行号；到笔记末尾返回 -1）。
 * tail：n 段已经满了、笔记末尾隔着空行还有一个空行（点图片下面加出来的，见 belowWrap），那一行也算结束（实时预览里光标停在图片下面）
 */
export function wrapEnd(lines: string[], b: Block, tail = false): number {
  let i = lastLine(b) + 1;
  let paras = 0;
  let inPara = false;
  for (; i < lines.length; i++) {
    const t = lines[i];
    if (/^\s{0,3}#{1,6}(\s|$)/.test(t) || /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(t)) return i;
    if (t.trim() === "") {
      inPara = false;
      continue;
    }
    if (!inPara) {
      if (b.meta.n && paras >= b.meta.n) return i;
      paras++;
      inPara = true;
    }
  }
  const k = lines.length - 1;
  if (tail && b.meta.n && paras >= b.meta.n && k > lastLine(b) + 1 && lines[k].trim() === "" && lines[k - 1].trim() === "") return k;
  return -1;
}

/**
 * 点环绕图片下面（笔记到这里就完了、旁边的字比图片短）：注释里环绕段数设成现有的段数，末尾隔一个空行加一行，
 * 返回改好的行和新那一行的行号；这一行在实时预览里排到图片下面（wrapEnd tail）。环绕已经在别处结束、旁边没有字时不管
 */
export function belowWrap(lines: string[], b: Block): { lines: string[]; line: number } | null {
  if (!b.meta.wrap || wrapEnd(lines, b) >= 0) return null;
  let paras = 0;
  let inPara = false;
  for (let i = lastLine(b) + 1; i < lines.length; i++) {
    if (lines[i].trim() === "") inPara = false;
    else if (!inPara) {
      paras++;
      inPara = true;
    }
  }
  if (paras === 0) return null;
  const edit = editMeta(b, { n: paras });
  const out = edit ? applyEdits(lines, [edit]) : [...lines];
  while (out.length > 0 && out[out.length - 1].trim() === "") out.pop();
  out.push("", "");
  return { lines: out, line: out.length - 1 };
}

/**
 * 把图片链接指到同一文件夹里的另一个文件（标注后另存的新图）：只换路径最后一段，宽度、替代文字、标题不动。
 * Markdown 链接按原来的写法编码（原来有 %xx 或新名字带空格就编码）。
 */
export function retargetImg(img: Img, newName: string): string {
  if (img.kind === "wiki") {
    const [path, sub] = img.target.split("#");
    const i = path.lastIndexOf("/");
    const target = (i < 0 ? "" : path.slice(0, i + 1)) + newName + (sub !== undefined ? "#" + sub : "");
    return renderImg({ ...img, target });
  }
  const m = MD_RE.exec(linkPart(img));
  if (!m) return img.raw;
  const angle = m[2].startsWith("<");
  const url = angle ? m[2].slice(1, -1) : m[2];
  const cut = url.search(/[?#]/);
  const bare = cut < 0 ? url : url.slice(0, cut);
  const tail = cut < 0 ? "" : url.slice(cut);
  const i = bare.lastIndexOf("/");
  const encode = !angle && (/%[0-9a-f]{2}/i.test(bare) || /[\s()<>]/.test(newName));
  const seg = encode ? encodeURIComponent(newName).replace(/%2F/gi, "/") : newName;
  const nu = bare.slice(0, i + 1) + seg + tail;
  const start = img.raw.indexOf("(" + m[2]) + 1;
  return img.raw.slice(0, start) + (angle ? `<${nu}>` : nu) + img.raw.slice(start + m[2].length);
}
