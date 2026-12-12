/**
 * 图片改名、换格式、挪文件夹后，把笔记里指向它的链接改过来（纯逻辑，单测覆盖）。
 * 只换链接目标那一段，尺寸、替代文字、#子路径、尖括号写法都原样留着。
 */

export interface RefTarget {
  kind: "wiki" | "md";
  /** 目标在原文里的起止（[from, to)） */
  from: number;
  to: number;
  /** 原文里写的目标（md 是去掉尖括号、没解码的） */
  raw: string;
  /** md 链接是不是写成 <...> */
  angle: boolean;
}

/** 认一处链接原文（![[...]]、[[...]]、![..](...)、[..](...)）里的目标 */
export function parseRef(original: string): RefTarget | null {
  const w = /^!?\[\[([^\]|#^]*)/.exec(original);
  if (w && original.startsWith("[[", original.startsWith("!") ? 1 : 0)) {
    const from = original.indexOf("[[") + 2;
    return { kind: "wiki", from, to: from + w[1].length, raw: w[1], angle: false };
  }
  // ![alt](target "title")：alt 里可能有 ]，从 ]( 找
  const open = original.indexOf("](");
  if (open < 0 || !/^!?\[/.test(original)) return null;
  let i = open + 2;
  while (original[i] === " ") i++;
  if (original[i] === "<") {
    const end = original.indexOf(">", i + 1);
    if (end < 0) return null;
    return { kind: "md", from: i + 1, to: end, raw: original.slice(i + 1, end), angle: true };
  }
  let j = i;
  let depth = 0;
  while (j < original.length) {
    const c = original[j];
    if (c === "(") depth++;
    else if (c === ")") {
      if (depth === 0) break;
      depth--;
    } else if (c === " " && depth === 0) break;
    j++;
  }
  return { kind: "md", from: i, to: j, raw: original.slice(i, j), angle: false };
}

/** md 链接目标里要转义的字符（Obsidian 自己生成链接时把空格写成 %20） */
export function encodeMdPath(path: string): string {
  return path.replace(/%/g, "%25").replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/#/g, "%23").replace(/\^/g, "%5E");
}

export function decodeMdPath(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** 换掉目标：wiki 直接换；md 按原来写法（尖括号原样、否则转义） */
export function replaceTarget(original: string, ref: RefTarget, target: string): string {
  const next = ref.kind === "wiki" || ref.angle ? target : encodeMdPath(target);
  return original.slice(0, ref.from) + next + original.slice(ref.to);
}

/** 从文件夹 from 到库里路径 to 的相对路径（都不带首尾斜杠） */
export function relativePath(fromFolder: string, to: string): string {
  const a = fromFolder ? fromFolder.split("/") : [];
  const b = to.split("/");
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
}

/**
 * 链接原来怎么写的就怎么写新路径（written 是解码后的目标）：原来是相对笔记文件夹的（含 ./ ../ 或能从笔记文件夹拼出原路径）就写相对路径，
 * 原来只写文件名就只写文件名（能找到的前提下由调用方决定），否则写库里的完整路径
 */
export function pathFor(written: string, oldPath: string, newPath: string, noteFolder: string): string {
  const old = written.replace(/^\.\//, "");
  if (old === oldPath || old === "/" + oldPath) return (old.startsWith("/") ? "/" : "") + newPath;
  const rel = relativePath(noteFolder, oldPath);
  if (old === rel) return relativePath(noteFolder, newPath);
  // 只写了文件名（或文件名前面带一截文件夹）：同样的尾巴
  const oldName = oldPath.split("/").pop() ?? oldPath;
  const newName = newPath.split("/").pop() ?? newPath;
  if (old === oldName) return newName;
  if (oldPath.endsWith("/" + old)) {
    const drop = oldPath.length - old.length;
    const head = oldPath.slice(0, drop);
    if (newPath.startsWith(head)) return newPath.slice(drop);
  }
  return newPath;
}

/** 原来写的目标（wiki 原样、md 先解码）→ 新目标 */
export function newTarget(ref: RefTarget, oldPath: string, newPath: string, noteFolder: string): string {
  return pathFor(ref.kind === "md" ? decodeMdPath(ref.raw) : ref.raw, oldPath, newPath, noteFolder);
}

/** 白板（.canvas）里文件卡片的路径 */
export function relinkCanvas(json: string, oldPath: string, newPath: string): string | null {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  const nodes = (data as { nodes?: { type?: string; file?: string }[] })?.nodes;
  if (!Array.isArray(nodes)) return null;
  let n = 0;
  for (const node of nodes) {
    if (node?.type === "file" && node.file === oldPath) {
      node.file = newPath;
      n++;
    }
  }
  if (n === 0) return null;
  // Obsidian 自己写白板用制表符缩进
  return JSON.stringify(data, null, "\t");
}

export interface FoundLink {
  start: number;
  end: number;
  original: string;
}

/**
 * 在笔记原文里找链接（![[...]]、[[...]]、![..](...)、[..](...)），``` 代码块和行内代码里的不算。
 * 补 Obsidian 索引漏掉的：比如引用块里 `>` 后面直接跟 Tab 的那行，实时预览照样显示成图，索引里却没有（B 站 你要相信光哑同期的反馈）
 */
export function findLinks(text: string): FoundLink[] {
  const out: FoundLink[] = [];
  // 先把代码块、行内代码挖掉（同样长度的空格，位置不变）
  let masked = text.replace(/^([ \t>]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t>]*\2[^\n]*(?=\n|$)|$)/gm, (m) => m.replace(/[^\n]/g, " "));
  masked = masked.replace(/(`+)(?!`)[^\n]*?[^`]\1(?!`)|``/g, (m) => " ".repeat(m.length));
  const re = /!?\[\[[^\]\n]+\]\]|!?\[[^\]\n]*\]\((?:[^()\n]|\([^()\n]*\))*\)/g;
  for (let m = re.exec(masked); m; m = re.exec(masked)) out.push({ start: m.index, end: m.index + m[0].length, original: text.slice(m.index, m.index + m[0].length) });
  return out;
}
