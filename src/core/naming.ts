/**
 * 粘贴、拖入图片的文件名模板、题注模板（#17，变量一样，见 renderCaption）。
 * 变量：{笔记名} {日期} {时间} {原名} {序号} {随机数} {md5:8}（英文别名 {note} {date} {time} {name} {seq} {random} {md5:8}）。
 * {随机数} 默认 6 位小写字母和数字，{随机数:8} 指定位数（B 站反馈：用 {序号} 怕和别的改名插件打架）。
 * {笔记名:20}、{原名:20} 只取前 20 个字（B 站反馈：笔记名太长，文件名跟着太长）。
 * {日期:YYYYMMDDHHmmssSS} 按 moment 的写法自定义日期时间格式；从别的插件搬来的 {YYYYMMDDHHmmss} 这种
 * 整个都是日期记号的也认（微信群反馈）。见 formatDate。
 * {序号} 两位起，从 01 开始找没被占用的；模板里没有 {序号} 时重名在后面加 -2、-3。
 * {输入}（{prompt} {input}）粘贴时弹框让人填一段文字（#9）；没填时这个变量连同它前后多出来的一个分隔符一起去掉。
 */

import { captionText } from "./blocks";

export const DEFAULT_TEMPLATE = "{笔记名}-{日期}-{序号}";

export interface NameVars {
  note: string;
  date: Date;
  /** 原文件名（不带扩展名）；截图粘贴时一般是 image */
  orig: string;
  /** 用到 {md5:n} 时才需要 */
  bytes?: Uint8Array;
  /** {输入}：粘贴时填的文字；没填是空 */
  input?: string;
}

/** 变量连同它两边的分隔符（空格 - _ .）：值为空时整段换掉，两边都有分隔符就留一个 */
const INPUT_SPAN = /([\s\-_.]*)\{(?:输入|prompt|input)(?::\d+)?\}([\s\-_.]*)/iu;
const INPUT_SPAN_G = /([\s\-_.]*)\{(?:输入|prompt|input)(?::\d+)?\}([\s\-_.]*)/giu;
const NOTE_SPAN = /([\s\-_.]*)\{(?:笔记名|note)(?::\d+)?\}([\s\-_.]*)/iu;
const NOTE_FOLDER_SPAN = /([\s\-_.]*)\{(?:笔记文件夹|notefolder)\}([\s\-_.]*)/iu;

/** 模板里有没有 {输入}：有就粘贴时弹框问 */
export function hasInput(tpl: string): boolean {
  return /\{(?:输入|prompt|input)(?::\d+)?\}/i.test(tpl);
}

/** 值为空时把对应占位符从模板里拿掉：「{笔记名}-{日期}-{序号}」→「{日期}-{序号}」，「{日期}-{输入}-{序号}」→「{日期}-{序号}」 */
function dropEmptyVar(tpl: string, span: RegExp, val: string | undefined): string {
  if (val?.trim()) return tpl;
  let out = tpl;
  while (span.test(out)) {
    out = out.replace(span, (all, l: string, r: string, off: number, whole: string) => {
      const atEdge = off === 0 || off + all.length === whole.length;
      return l && r && !atEdge ? l : "";
    });
  }
  return out;
}

const pad = (n: number, w = 2): string => String(n).padStart(w, "0");

/** 只取前 n 个字（按字符算，emoji、汉字都算一个）；截完去掉末尾的空白和连字符。n 不给就原样 */
export function clip(s: string, n?: string): string {
  if (!n) return s;
  const max = Math.max(1, Number(n));
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, max).join("").replace(/[\s\-_.]+$/u, "");
}

/** {笔记名} 用的名字：Excalidraw 画板文件叫「xxx.excalidraw.md」，去掉末尾的 .excalidraw */
export function noteTitle(basename: string): string {
  return basename.replace(/(.)\.excalidraw$/i, "$1");
}

/** 文件名里不能有的字符换成 -，首尾的点和空白去掉 */
export function sanitize(name: string): string {
  return name
    .replace(/[\\/:*?"<>|#^[\]\n\r\t]/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[\s.]+|[\s.]+$/g, "");
}

export function hasSeq(tpl: string): boolean {
  return /\{(序号|seq)\}/i.test(tpl);
}

/** 按模板拼出文件名（不带扩展名） */
export function renderName(tpl: string, v: NameVars, seq: number): string {
  return sanitize(fill(tpl.trim() || DEFAULT_TEMPLATE, v, seq, dateFormatOf)) || sanitize(v.orig) || "image";
}

/** 按模板拼出题注：变量和文件名一样，字符原样保留（冒号、斜杠不换）；空的就是不写题注 */
export function renderCaption(tpl: string, v: NameVars, seq: number): string {
  return captionText(fill(tpl.trim(), v, seq, captionDateFormat));
}

/** 题注里能写冒号、斜杠，{YYYY-MM-DD HH:mm}、{YYYY/MM/DD} 也认成日期格式（文件名模板里这两种照旧不认） */
function captionDateFormat(key: string, arg?: string): string | null {
  const fmt = dateFormatOf(key, arg);
  if (fmt !== null) return fmt;
  const whole = arg === undefined ? key : `${key}:${arg}`;
  return dateFormatOf(whole.replace(/[:/]/g, "-")) === null ? null : whole;
}

/** 把模板里的变量换成内容；formatOf 认日期格式 */
function fill(tpl: string, v: NameVars, seq: number, formatOf: typeof dateFormatOf): string {
  const d = v.date;
  let hash: string | null = null;
  return dropEmptyVar(dropEmptyVar(tpl, NOTE_SPAN, v.note), INPUT_SPAN, v.input).replace(VAR, (all, key: string, arg?: string) => {
    const fmt = formatOf(key, arg);
    if (fmt !== null) return formatDate(fmt, d);
    if (arg !== undefined && !/^\d+$/.test(arg)) return all;
    switch (key.toLowerCase()) {
      case "笔记名":
      case "note":
        return clip(v.note, arg);
      case "日期":
      case "date":
        return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
      case "时间":
      case "time":
        return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      case "原名":
      case "name":
        return clip(v.orig, arg);
      case "序号":
      case "seq":
        return pad(seq);
      case "随机数":
      case "随机":
      case "random":
        return randomId(arg ? Math.max(1, Math.min(32, Number(arg))) : 6);
      case "md5": {
        hash ??= md5(v.bytes ?? new Uint8Array());
        const n = arg ? Math.max(1, Math.min(32, Number(arg))) : 32;
        return hash.slice(0, n);
      }
      case "输入":
      case "prompt":
      case "input":
        return clip((v.input ?? "").trim(), arg);
      default:
        return all;
    }
  });
}

/** 起好的名字里 {序号} 是几；模板里没有 {序号} 就不填 */
export interface GotSeq {
  seq?: number;
}

/**
 * 模板里有 {md5} 时，按模板会起成的名字（含重名加的 -2、-3，或各个序号）里，找一张内容完全相同的已有图片（#4）：
 * 找到就复用它，不再存一份。fileAt(name) 给出文件夹里叫这个名字的文件（没有为 null），same(f) 比内容。
 * 名字一个个往后试，碰到第一个空位就停。got 给了就记下找到的那张用的 {序号}
 */
export async function findSame<T>(tpl: string, v: NameVars, fileAt: (base: string) => T | null, same: (f: T) => Promise<boolean>, got?: GotSeq): Promise<T | null> {
  if (!/\{md5/i.test(tpl)) return null;
  const seq = hasSeq(tpl);
  const base = renderName(tpl, v, 1);
  for (let i = 1; i < 10000; i++) {
    const name = seq ? renderName(tpl, v, i) : i === 1 ? base : `${base}-${i}`;
    const f = fileAt(name);
    if (f === null) {
      if (seq || i > 1) return null;
      continue; // 原名空着，-2、-3 上可能还有（原来那张被删、改名过）
    }
    if (await same(f)) {
      if (got && seq) got.seq = i;
      return f;
    }
  }
  return null;
}

/**
 * 找一个没被占用的名字：exists(name) 判断「文件夹里已有 name.ext」。
 * 有 {序号} 就从 01 往上数；没有就先试原样，再加 -2、-3……got 给了就记下用的 {序号}
 */
export function pickName(tpl: string, v: NameVars, exists: (base: string) => boolean, got?: GotSeq): string {
  if (hasSeq(tpl)) {
    for (let i = 1; i < 10000; i++) {
      const n = renderName(tpl, v, i);
      if (exists(n)) continue;
      if (got) got.seq = i;
      return n;
    }
  }
  const base = renderName(tpl, v, 1);
  if (!exists(base)) return base;
  for (let i = 2; i < 10000; i++) if (!exists(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now()}`;
}

/**
 * 名字是不是已经按模板起的（批量改名时跳过这些，免得序号被重排）。
 * {笔记名} 要等于 note；{日期} 8 位数字、{时间} 6 位、{序号} 两位以上、{原名} 任意、{md5:n} n 位十六进制；
 * 模板里没有 {序号} 时重名会加 -2、-3，也算符合
 */
export function matchesTemplate(tpl: string, base: string, note: string): boolean {
  return nameMatcher(tpl, note).re.test(base);
}

/** 文件名里不能有的字符换成 -（和 sanitize 一样，不去首尾）：{笔记名} 在名字里的样子 */
function noteInName(note: string, arg?: string): string {
  return clip(note.replace(/[\\/:*?"<>|#^[\]\n\r\t]/g, "-").replace(/-{2,}/g, "-"), arg);
}

/**
 * 按模板认名字的正则：每个变量一个命名分组 g0、g1…，{笔记名} 的分组记在 notes 里（和参数一起，改名时按新笔记名重写）。
 * 带 d 标志，exec 能拿到每段的位置
 */
function nameMatcher(tpl: string, note: string): { re: RegExp; notes: { g: string; arg?: string }[] } {
  const src = tpl.trim() || DEFAULT_TEMPLATE;
  const frags: string[] = [];
  const notes: { g: string; arg?: string }[] = [];
  // {输入} 可能填了也可能没填：连同两边的分隔符整段当一个可有可无的片段
  const withInput = src.replace(INPUT_SPAN_G, (all, l: string, r: string, off: number, whole: string) => {
    const atEdge = off === 0 || off + all.length === whole.length;
    const lit = (x: string) => escapeRe(x);
    frags.push(`(?:${lit(l)}.+?${lit(r)}|${l && r && !atEdge ? lit(l) : ""})`);
    return `\uE000${frags.length - 1}\uE000`;
  });
  // 先把变量换成占位符，和 renderName 一样整体清洗一遍，再换成正则片段
  const marked = withInput.replace(VAR, (all, key: string, arg?: string) => {
    let f: string | null;
    const fmt = dateFormatOf(key, arg);
    if (fmt !== null) {
      frags.push(dateFormatRe(fmt));
      return `\uE000${frags.length - 1}\uE000`;
    }
    if (arg !== undefined && !/^\d+$/.test(arg)) return all;
    switch (key.toLowerCase()) {
      case "笔记名":
      case "note":
        f = escapeRe(noteInName(note, arg));
        notes.push({ g: `g${frags.length}`, arg });
        break;
      case "日期":
      case "date":
        f = "\\d{8}";
        break;
      case "时间":
      case "time":
        f = "\\d{6}";
        break;
      case "原名":
      case "name":
        f = arg ? `.{1,${Math.max(1, Number(arg))}}` : ".+";
        break;
      case "序号":
      case "seq":
        f = "\\d{2,}";
        break;
      case "随机数":
      case "随机":
      case "random":
        f = `[0-9a-z]{${arg ? Math.max(1, Math.min(32, Number(arg))) : 6}}`;
        break;
      case "md5":
        f = `[0-9a-f]{${arg ? Math.max(1, Math.min(32, Number(arg))) : 32}}`;
        break;
      default:
        f = null;
    }
    if (f === null) return all;
    frags.push(f);
    return `\uE000${frags.length - 1}\uE000`;
  });
  const clean = sanitize(marked);
  const re = escapeRe(clean).replace(/\uE000(\d+)\uE000/g, (_a, i: string) => `(?<g${i}>${frags[Number(i)]})`);
  const dup = hasSeq(src) ? "" : "(?:-\\d+)?";
  return { re: new RegExp(`^${re}${dup}$`, "du"), notes };
}

/**
 * 笔记改名后，按模板起的图片名跟着改（B 站：附件跟着笔记走）：名字能对上「用旧笔记名套模板」才改，
 * 只换 {笔记名} 那几段，日期、序号这些原样留着。对不上、模板里没有 {笔记名}、改完一样都返回 null
 */
export function renameForNote(tpl: string, base: string, oldNote: string, newNote: string): string | null {
  if (oldNote === newNote) return null;
  const { re, notes } = nameMatcher(tpl, oldNote);
  if (!notes.length) return null;
  const m = re.exec(base);
  // d 标志的分段位置
  const idx: Record<string, [number, number] | undefined> | undefined = (m as unknown as { indices?: { groups?: Record<string, [number, number] | undefined> } } | null)?.indices?.groups;
  if (!m || !idx) return null;
  const spans = notes
    .map((n) => ({ at: idx[n.g], text: noteInName(newNote, n.arg) }))
    .filter((x): x is { at: [number, number]; text: string } => !!x.at)
    .sort((a, b) => b.at[0] - a.at[0]);
  let out = base;
  for (const s of spans) out = out.slice(0, s.at[0]) + s.text + out.slice(s.at[1]);
  out = sanitize(out);
  return out && out !== base ? out : null;
}

type FolderPiece = { lit: string } | { kind: "note" | "flat" | "keep"; re: string; arg?: string };

/**
 * 笔记改名、挪动后，附件文件夹跟着走：folder 能对上「用旧笔记名、旧笔记文件夹套保存位置模板」才算，
 * 返回用新笔记名、新文件夹套出来的位置（{日期} 这些按原来文件夹里的留着）。
 * 模板里没有 {笔记名}、{笔记文件夹}、也不是 ./ 开头的，或者对不上、算出来一样，都返回 null
 */
export function folderForNote(tpl: string, folder: string, old: { note: string; noteFolder: string }, now: { note: string; noteFolder: string }): string | null {
  const raw = tpl.trim();
  if (!raw) return null;
  const rel = raw.startsWith("./") || raw === ".";
  const body = raw.replace(/^\.\/?/, "");
  const split = (f: string) => f.split("/").filter((x) => x && x !== "." && x !== "..");
  // 每段：整段是 {笔记文件夹} 的单独记（它自己是几段路径）；别的段拆成文字和变量
  const segs: ({ whole: true } | FolderPiece[])[] = [];
  for (const seg of body.split("/")) {
    const t = seg.trim();
    if (!t || t === "." || t === "..") continue;
    if (/^\{(笔记文件夹|notefolder)\}$/i.test(t)) {
      segs.push({ whole: true });
      continue;
    }
    const pieces: FolderPiece[] = [];
    let last = 0;
    for (const m of seg.matchAll(VAR)) {
      const [all, key, arg] = m as unknown as [string, string, string | undefined];
      if (m.index > last) pieces.push({ lit: seg.slice(last, m.index) });
      last = m.index + all.length;
      const fmt = dateFormatOf(key, arg);
      if (fmt !== null) {
        pieces.push({ kind: "keep", re: dateFormatRe(fmt) });
        continue;
      }
      if (arg !== undefined && !/^\d+$/.test(arg)) {
        pieces.push({ lit: all });
        continue;
      }
      switch (key.toLowerCase()) {
        case "笔记名":
        case "note":
          pieces.push({ kind: "note", re: "", arg });
          break;
        case "笔记文件夹":
        case "notefolder":
          pieces.push({ kind: "flat", re: "" });
          break;
        case "日期":
        case "date":
          pieces.push({ kind: "keep", re: "\\d{8}" });
          break;
        case "年":
        case "year":
          pieces.push({ kind: "keep", re: "\\d{4}" });
          break;
        case "月":
        case "month":
        case "日":
        case "day":
          pieces.push({ kind: "keep", re: "\\d{2}" });
          break;
        default:
          pieces.push({ lit: all });
      }
    }
    if (last < seg.length) pieces.push({ lit: seg.slice(last) });
    segs.push(pieces);
  }
  const depends = rel || segs.some((s) => !Array.isArray(s) || s.some((p) => "kind" in p && p.kind !== "keep"));
  if (!depends) return null;
  // 旧位置的正则：变量都换成分组；一段清洗后是空的就没有这一段（和 renderFolder 一样）
  let g = 0;
  const groups: string[][] = [];
  const reParts: string[] = rel ? split(old.noteFolder).map(escapeRe) : [];
  for (const s of segs) {
    if (!Array.isArray(s)) {
      reParts.push(...split(old.noteFolder).map(escapeRe));
      groups.push([]);
      continue;
    }
    const names: string[] = [];
    let marked = "";
    const frags: string[] = [];
    for (const p of s) {
      if ("lit" in p) {
        marked += p.lit;
        continue;
      }
      const f = p.kind === "note" ? escapeRe(noteInName(old.note, p.arg)) : p.kind === "flat" ? escapeRe(old.noteFolder.replace(/\//g, "-")) : p.re;
      const name = `f${g++}`;
      names.push(name);
      frags.push(`(?<${name}>${f})`);
      marked += `\uE000${frags.length - 1}\uE000`;
    }
    groups.push(names);
    const clean = sanitize(marked);
    if (!clean) continue;
    reParts.push(escapeRe(clean).replace(/\uE000(\d+)\uE000/g, (_a, i: string) => frags[Number(i)]));
  }
  const m = new RegExp(`^${reParts.join("/")}$`, "u").exec(folder);
  if (!m) return null;
  // 按新笔记名、新文件夹重拼；{日期} 这些用旧位置里对上的那段
  const out: string[] = rel ? split(now.noteFolder) : [];
  segs.forEach((s, i) => {
    if (!Array.isArray(s)) {
      out.push(...split(now.noteFolder));
      return;
    }
    let k = 0;
    let text = "";
    for (const p of s) {
      if ("lit" in p) {
        text += p.lit;
        continue;
      }
      const name = groups[i][k++];
      text += p.kind === "note" ? noteInName(now.note, p.arg) : p.kind === "flat" ? now.noteFolder.replace(/\//g, "-") : (m.groups?.[name] ?? "");
    }
    const clean = sanitize(text);
    if (clean) out.push(clean);
  });
  const next = out.join("/");
  return next !== folder ? next : null;
}

/* ---------- 日期自定义格式（moment 的常用记号，自己实现：core 不依赖 Obsidian） ---------- */

/** {名字} 或 {名字:参数}；参数可以是数字（截断、位数）或日期格式 */
const VAR = /\{([^{}:]+)(?::([^{}]+))?\}/g;

/** 长的在前，按顺序最长匹配；[文字] 原样输出 */
const DATE_TOKEN = /\[[^\]]*\]|YYYY|YY|MM|M|DD|D|HH|H|hh|h|mm|m|ss|s|SSS|SS|S|A|a/g;

/** 整个都是日期记号和分隔符，并且有两个字母的记号（YY MM DD HH mm ss…）：当成日期格式（{YYYYMMDDHHmmss}）。{Hash} 这种碰巧全是单字母记号的不算 */
const BARE_DATE = /^(?:\[[^\]]*\]|YYYY|YY|MM|M|DD|D|HH|H|hh|h|mm|m|ss|s|SSS|SS|S|A|a|[-_. ])+$/;

/** 这个变量是日期格式就返回格式，否则 null。{日期:格式}、{date:格式}，或者整个就是格式 */
export function dateFormatOf(key: string, arg?: string): string | null {
  const k = key.trim();
  if (arg !== undefined && (k === "日期" || k.toLowerCase() === "date") && !/^\d+$/.test(arg)) return arg;
  // 花括号里的空格也算格式的一部分（#9：{YYYY-MM-DD HH_mm }{prompt} 想要日期和输入之间隔一个空格）
  if (arg === undefined && BARE_DATE.test(key) && /YY|MM|DD|HH|hh|mm|ss/.test(k.replace(/\[[^\]]*\]/g, ""))) return key;
  return null;
}

/** 按 moment 的写法格式化：YYYY YY MM M DD D HH H hh h mm m ss s SSS SS S A a，[文字] 原样 */
export function formatDate(fmt: string, d: Date): string {
  const h12 = d.getHours() % 12 || 12;
  const ms = d.getMilliseconds();
  return fmt.replace(DATE_TOKEN, (t) => {
    if (t.startsWith("[")) return t.slice(1, -1);
    switch (t) {
      case "YYYY": return String(d.getFullYear()).padStart(4, "0");
      case "YY": return pad(d.getFullYear() % 100);
      case "MM": return pad(d.getMonth() + 1);
      case "M": return String(d.getMonth() + 1);
      case "DD": return pad(d.getDate());
      case "D": return String(d.getDate());
      case "HH": return pad(d.getHours());
      case "H": return String(d.getHours());
      case "hh": return pad(h12);
      case "h": return String(h12);
      case "mm": return pad(d.getMinutes());
      case "m": return String(d.getMinutes());
      case "ss": return pad(d.getSeconds());
      case "s": return String(d.getSeconds());
      case "SSS": return pad(ms, 3);
      case "SS": return pad(Math.floor(ms / 10));
      case "S": return String(Math.floor(ms / 100));
      case "A": return d.getHours() < 12 ? "AM" : "PM";
      default: return d.getHours() < 12 ? "am" : "pm";
    }
  });
}

/** 批量改名认名字用：日期格式 → 正则片段。文字部分按文件名清洗（: 之类换成 -） */
function dateFormatRe(fmt: string): string {
  const re: Record<string, string> = {
    YYYY: "\\d{4}", YY: "\\d{2}", MM: "\\d{2}", M: "\\d{1,2}", DD: "\\d{2}", D: "\\d{1,2}",
    HH: "\\d{2}", H: "\\d{1,2}", hh: "\\d{2}", h: "\\d{1,2}", mm: "\\d{2}", m: "\\d{1,2}",
    ss: "\\d{2}", s: "\\d{1,2}", SSS: "\\d{3}", SS: "\\d{2}", S: "\\d", A: "(?:AM|PM)", a: "(?:am|pm)",
  };
  const lit = (x: string) => escapeRe(x.replace(/[\\/:*?"<>|#^[\]\n\r\t]/g, "-"));
  let out = "";
  let last = 0;
  for (const m of fmt.matchAll(DATE_TOKEN)) {
    out += lit(fmt.slice(last, m.index));
    out += m[0].startsWith("[") ? lit(m[0].slice(1, -1)) : re[m[0]];
    last = m.index + m[0].length;
  }
  return out + lit(fmt.slice(last));
}

/** n 位小写字母和数字 */
export function randomId(n: number): string {
  const abc = "0123456789abcdefghijklmnopqrstuvwxyz";
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => abc[x % 36]).join("");
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface FolderVars {
  /** 笔记名（不带扩展名） */
  note: string;
  /** 笔记所在文件夹（库根目录是空字符串） */
  noteFolder: string;
  date: Date;
}

/**
 * 保存文件夹模板 → 库里的路径（不带首尾斜杠）。空模板返回 null（跟着 Obsidian 的附件设置）。
 * 变量：{笔记名} {笔记文件夹} {日期} {年} {月} {日}（英文 {note} {notefolder} {date} {year} {month} {day}）。
 * 以 ./ 开头的是相对笔记所在文件夹；.. 不认（不往上走出库）
 */
export function renderFolder(tpl: string, v: FolderVars): string | null {
  const raw = tpl.trim();
  if (!raw) return null;
  const d = v.date;
  const rel = raw.startsWith("./") || raw === ".";
  const body = raw.replace(/^\.\/?/, "");
  const parts: string[] = [];
  for (const seg of body.split("/")) {
    if (!seg.trim() || seg.trim() === "." || seg.trim() === "..") continue;
    // {笔记文件夹} 自己就是多段路径：整段换进来，不清洗斜杠
    if (/^\{(笔记文件夹|notefolder)\}$/i.test(seg.trim())) {
      parts.push(...v.noteFolder.split("/").filter((x) => x && x !== "." && x !== ".."));
      continue;
    }
    const cleanedSeg = dropEmptyVar(dropEmptyVar(seg, NOTE_SPAN, v.note), NOTE_FOLDER_SPAN, v.noteFolder);
    const out = cleanedSeg.replace(VAR, (all, key: string, arg?: string) => {
      const fmt = dateFormatOf(key, arg);
      if (fmt !== null) return formatDate(fmt, d);
      if (arg !== undefined && !/^\d+$/.test(arg)) return all;
      switch (key.toLowerCase()) {
        case "笔记名":
        case "note":
          return clip(v.note, arg);
        case "笔记文件夹":
        case "notefolder":
          return v.noteFolder.replace(/\//g, "-");
        case "日期":
        case "date":
          return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
        case "年":
        case "year":
          return String(d.getFullYear());
        case "月":
        case "month":
          return pad(d.getMonth() + 1);
        case "日":
        case "day":
          return pad(d.getDate());
        default:
          return all;
      }
    });
    const clean = sanitize(out);
    if (clean) parts.push(clean);
  }
  if (rel) parts.unshift(...v.noteFolder.split("/").filter((x) => x && x !== "." && x !== ".."));
  return parts.join("/");
}

/**
 * 无目标笔记时，把 Obsidian 的 attachmentFolderPath（""、"/"、"."、"./"、"./assets"、"assets/img"）
 * 规范成库内文件夹路径（库根目录返回 ""），不产生多余斜杠或 ".."
 */
export function resolveAttachmentFolder(cfg: unknown): string {
  if (typeof cfg !== "string") return "";
  const raw = cfg.trim().replace(/\\/g, "/");
  if (!raw || raw === "/" || raw === "." || raw === "./") return "";
  return raw
    .replace(/^\.\/+/, "")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s && s !== "." && s !== "..")
    .join("/");
}

/** 图片 MIME → 扩展名 */
export function extOfMime(mime: string): string | null {
  const m: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "image/bmp": "bmp",
    "image/avif": "avif",
    "image/heic": "heic",
    "image/heif": "heic",
    "image/tiff": "tif",
  };
  return m[mime.toLowerCase()] ?? null;
}

/* ---------- md5（文件名里的 {md5:8}；手机上没有 node 的 crypto，自己算） ---------- */

const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

export function md5(data: Uint8Array): string {
  const len = data.length;
  const total = (((len + 8) >>> 6) + 1) << 6;
  const buf = new Uint8Array(total);
  buf.set(data);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, (len << 3) >>> 0, true);
  dv.setUint32(total - 4, Math.floor(len / 0x20000000), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const tmp = d;
      d = c;
      c = b;
      const x = (a + f + K[i] + M[g]) >>> 0;
      b = (b + ((x << S[i]) | (x >>> (32 - S[i])))) >>> 0;
      a = tmp;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((v, i) => out.setUint32(i * 4, v, true));
  return Array.from(new Uint8Array(out.buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}
