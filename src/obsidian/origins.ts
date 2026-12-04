/**
 * 转存网络图片时记下「本地文件 → 原网址」，之后右键能恢复成网络图片（本地文件删了也行）。
 * 存在插件目录的 origins.json（不在 cache 里：清缓存不清它）；文件改名跟着改，
 * 文件没了、也没有笔记还链着它，启动时清掉。
 */

import { type App, normalizePath, TFile } from "obsidian";
import { findOrigin } from "../core/remote";

interface State {
  app: App;
  file: string;
  map: Record<string, string>;
}

let S: State | null = null;

export async function initOrigins(app: App, pluginDir: string): Promise<void> {
  const file = normalizePath(`${pluginDir}/origins.json`);
  S = { app, file, map: {} };
  try {
    if (await app.vault.adapter.exists(file)) S.map = JSON.parse(await app.vault.adapter.read(file)) as Record<string, string>;
  } catch (err) {
    console.warn("[gogoga-image] origins unavailable", err);
  }
}

export function stopOrigins(): void {
  S = null;
}

async function save(): Promise<void> {
  if (S) await S.app.vault.adapter.write(S.file, JSON.stringify(S.map));
}

/** 只记 http(s) 网址（data: 太长，也没有地方可以回去） */
export async function recordOrigin(path: string, url: string): Promise<void> {
  if (!S || !/^https?:\/\//i.test(url)) return;
  S.map[path] = url;
  await save();
}

/** 链接文字（已解码、去掉 #）、找到的文件 → 原网址 */
export function originOf(linkPath: string, file: TFile | null): string | undefined {
  return S ? findOrigin(S.map, linkPath, file?.path ?? null) : undefined;
}

export async function renameOrigin(old: string, f: TFile): Promise<void> {
  if (!S || !(old in S.map)) return;
  S.map[f.path] = S.map[old];
  delete S.map[old];
  await save();
}

/** 文件不在了、也没有笔记还链着它（找不到的链接里没有它）就清掉；返回清了几条 */
export async function pruneOrigins(): Promise<number> {
  if (!S) return 0;
  const { app, map } = S;
  const dangling = new Set<string>();
  for (const links of Object.values(app.metadataCache.unresolvedLinks)) for (const l of Object.keys(links)) dangling.add(l);
  let n = 0;
  for (const path of Object.keys(map)) {
    if (app.vault.getAbstractFileByPath(path) instanceof TFile) continue;
    const name = path.slice(path.lastIndexOf("/") + 1);
    const linked = [...dangling].some((l) => l === path || l === name || path.endsWith("/" + l));
    if (linked) continue;
    delete map[path];
    n++;
  }
  if (n) await save();
  return n;
}
