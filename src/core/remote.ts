/**
 * 网络图片转存、清理未引用图片用到的纯逻辑：找 Markdown 里的网络图片、认图片格式、从地址取名字。
 */

export interface RemoteImg {
  /** 整个 ![...](...) 在文本里的位置 */
  from: number;
  to: number;
  alt: string;
  url: string;
}

/** ![alt](url "title") 或 ![alt](<url>)；url 是 http(s) 或 data:image */
const MD_IMG = /!\[((?:\\.|[^\]\\\n])*)\]\(\s*(<[^>\n]+>|[^\s)]+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/g;

/** 代码块、行内代码的范围：里面的链接不动 */
function codeRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  const fence = /^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1?\2[ \t]*$|$(?![\s\S]))/gm;
  for (let m: RegExpExecArray | null; (m = fence.exec(text)); ) out.push([m.index, m.index + m[0].length]);
  const inline = /(`+)[^`\n][\s\S]*?\1/g;
  for (let m: RegExpExecArray | null; (m = inline.exec(text)); ) {
    const at = m.index;
    if (!out.some(([a, b]) => at >= a && at < b)) out.push([at, at + m[0].length]);
  }
  return out;
}

export function isRemote(url: string): boolean {
  return /^https?:\/\//i.test(url) || /^data:image\//i.test(url);
}

/** 文本 [from, to) 里的网络图片（不含代码里的） */
export function findRemote(text: string, from = 0, to = text.length): RemoteImg[] {
  const code = codeRanges(text);
  const out: RemoteImg[] = [];
  MD_IMG.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = MD_IMG.exec(text)); ) {
    const a = m.index;
    const b = a + m[0].length;
    if (a < from || b > to) continue;
    if (code.some(([x, y]) => a >= x && a < y)) continue;
    let url = m[2];
    if (url.startsWith("<")) url = url.slice(1, -1);
    if (!isRemote(url)) continue;
    out.push({ from: a, to: b, alt: m[1].replace(/\\(.)/g, "$1"), url });
  }
  return out;
}

/** 看文件头认格式；不是图片返回 null */
export function sniffExt(b: Uint8Array): string | null {
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  if (b.length < 12) return null;
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  if (at(0, 0x42, 0x4d)) return "bmp";
  if (at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return "avif";
  const head = new TextDecoder().decode(b.subarray(0, Math.min(b.length, 1024))).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "svg";
  return null;
}

/** 地址里的文件名（不带扩展名），当 {原名} 用 */
export function nameFromUrl(url: string): string {
  if (/^data:/i.test(url)) return "image";
  let p = url.replace(/[?#].*$/, "");
  p = p.slice(p.lastIndexOf("/") + 1);
  try {
    p = decodeURIComponent(p);
  } catch {
    /* 不成对的 % 原样用 */
  }
  p = p.replace(/\.[a-z0-9]{2,5}$/i, "");
  return p || "image";
}

/** data:image/...;base64,... 解成字节 */
export function decodeDataUrl(url: string): Uint8Array | null {
  const m = /^data:image\/[a-z0-9.+-]+(;[^,]*)?,(.*)$/is.exec(url);
  if (!m) return null;
  try {
    if (m[1]?.includes("base64")) {
      const s = atob(m[2].replace(/\s+/g, ""));
      const out = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    }
    return new TextEncoder().encode(decodeURIComponent(m[2]));
  } catch {
    return null;
  }
}

/** 文本里有没有提到这个文件（文件名或 URL 编码后的文件名、路径）：清理时宁可多留 */
export function mentions(text: string, path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const cands = new Set([name, encodeURI(name), name.replace(/ /g, "%20"), path, encodeURI(path)]);
  for (const c of cands) if (c && text.includes(c)) return true;
  return false;
}

/**
 * 换成本地链接时的别名：保留替代文字和宽度（数字是宽度，Obsidian 两种链接都认）。
 * 「说明|300」→「说明|300」，「300」→「300」，「说明」→「说明」；链接里放不下的 [ ] | 换成空格。
 */
export function localAlias(alt: string): string | undefined {
  const m = /^(.*?)\|?\s*(\d+(?:x\d+)?)\s*$/.exec(alt);
  const width = m && (m[1] === "" || /\|\s*\d+(?:x\d+)?\s*$/.test(alt)) ? m[2] : null;
  const rest = (width ? m![1] : alt).replace(/[[\]|]/g, " ").replace(/\s+/g, " ").trim();
  if (rest && width) return `${rest}|${width}`;
  return width ?? (rest || undefined);
}

/**
 * 转存过的图找回原网址：origins 记着「本地文件路径 → 原网址」。
 * 文件还在就按它的路径找；文件删了（链接找不到文件）就按链接文字找：路径相同，或者链接只写了文件名、路径以它结尾。
 */
export function findOrigin(origins: Readonly<Record<string, string>>, linkPath: string, filePath: string | null): string | undefined {
  if (filePath) return origins[filePath];
  const want = linkPath.replace(/^\/+/, "");
  if (!want) return undefined;
  if (origins[want]) return origins[want];
  const hits = Object.keys(origins).filter((p) => p.endsWith("/" + want));
  return hits.length === 1 ? origins[hits[0]] : undefined;
}

/** 本地图片换回网络图片时的 Markdown 链接：替代文字、宽高保留 */
export function remoteLink(alt: string, size: string, url: string): string {
  const text = [alt.replace(/[[\]]/g, " ").trim(), size].filter((x) => x).join("|");
  const u = /[\s()<>]/.test(url) ? `<${url}>` : url;
  return `![${text}](${u})`;
}
