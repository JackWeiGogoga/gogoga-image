/**
 * 编辑前的版本：裁剪、旋转、翻转保存前，把原来的内容存进插件自己的缓存目录（cache/backups），
 * 每张图留最近一份，能一键换回去。30 天、200 MB、图删了 → 自动清掉（规则见 core/backup-policy）。
 * 系统回收站里那一份照旧，是长期的兜底。
 */

import { type App, normalizePath, TFile } from "obsidian";
import { type BackupEntry, expired } from "../core/backup-policy";
import { md5 } from "../core/naming";


interface State {
  app: App;
  dir: string;
  index: Record<string, BackupEntry>;
}

let S: State | null = null;

const indexPath = (): string => `${S!.dir}/index.json`;

export async function initBackups(app: App, pluginDir: string): Promise<void> {
  const dir = normalizePath(`${pluginDir}/cache/backups`);
  S = { app, dir, index: {} };
  const a = app.vault.adapter;
  try {
    if (!(await a.exists(dir))) await a.mkdir(dir);
    if (await a.exists(`${dir}/index.json`)) S.index = JSON.parse(await a.read(`${dir}/index.json`)) as Record<string, BackupEntry>;
  } catch (err) {
    console.warn("[gogoga-image] backups unavailable", err);
  }
}

export function stopBackups(): void {
  S = null;
}

async function saveIndex(): Promise<void> {
  if (S) await S.app.vault.adapter.write(indexPath(), JSON.stringify(S.index));
}

export function hasBackup(f: TFile | null): boolean {
  return !!f && !!S?.index[f.path];
}

/** 存一份（替换这张图原来的备份） */
export async function putBackup(f: TFile, bytes: ArrayBuffer): Promise<void> {
  if (!S) return;
  const s = S;
  const old = s.index[f.path];
  const file = `${md5(new TextEncoder().encode(f.path)).slice(0, 16)}-${Date.now()}.${f.extension}`;
  await s.app.vault.adapter.writeBinary(`${s.dir}/${file}`, bytes);
  s.index[f.path] = { path: f.path, file, at: Date.now(), size: bytes.byteLength };
  await saveIndex();
  if (old) await s.app.vault.adapter.remove(`${s.dir}/${old.file}`).catch(() => undefined);
}

/** 换回编辑前的版本；现在的内容变成新的备份（再点一次又换回来） */
export async function restoreBackup(f: TFile): Promise<boolean> {
  const e = S?.index[f.path];
  if (!S || !e) return false;
  const s = S;
  const prev = await s.app.vault.adapter.readBinary(`${s.dir}/${e.file}`);
  const cur = await s.app.vault.readBinary(f);
  await putBackup(f, cur);
  await s.app.vault.modifyBinary(f, prev);
  return true;
}

/** 图改名、挪位置：备份跟着走 */
export async function renameBackup(oldPath: string, f: TFile): Promise<void> {
  if (!S?.index[oldPath]) return;
  S.index[f.path] = { ...S.index[oldPath], path: f.path };
  delete S.index[oldPath];
  await saveIndex();
}

/** 按规则清理；all = 全部清空。返回删了几份 */
export async function pruneBackups(all = false): Promise<number> {
  if (!S) return 0;
  const s = S;
  const entries = Object.values(s.index);
  const drop = all ? entries : expired(entries, Date.now(), (p) => s.app.vault.getAbstractFileByPath(p) instanceof TFile);
  for (const e of drop) {
    await s.app.vault.adapter.remove(`${s.dir}/${e.file}`).catch(() => undefined);
    delete s.index[e.path];
  }
  if (drop.length) await saveIndex();
  // 索引里没有的孤儿文件（写到一半中断）也删掉
  try {
    const known = new Set(Object.values(s.index).map((e) => e.file));
    for (const p of (await s.app.vault.adapter.list(s.dir)).files) {
      const name = p.slice(p.lastIndexOf("/") + 1);
      if (name !== "index.json" && !known.has(name)) await s.app.vault.adapter.remove(p);
    }
  } catch {
    /* 目录不在就算了 */
  }
  return drop.length;
}

export function backupUsage(): { n: number; bytes: number } {
  const es = S ? Object.values(S.index) : [];
  return { n: es.length, bytes: es.reduce((s, e) => s + e.size, 0) };
}

