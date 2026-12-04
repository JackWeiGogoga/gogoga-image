/**
 * 编辑前版本的保留规则：每张图一份；超过 maxDays 天、图已经不在库里的删掉；
 * 总量超过 maxBytes 时从最旧的删起。
 */

export interface BackupEntry {
  /** 图片在库里的路径 */
  path: string;
  /** 缓存目录里的文件名 */
  file: string;
  /** 备份时间（毫秒） */
  at: number;
  size: number;
}

export const KEEP_DAYS = 30;
export const KEEP_BYTES = 200 * 1024 * 1024;

/** 返回要删掉的备份 */
export function expired(entries: BackupEntry[], now: number, alive: (path: string) => boolean, maxDays = KEEP_DAYS, maxBytes = KEEP_BYTES): BackupEntry[] {
  const drop = new Set<BackupEntry>();
  for (const e of entries) if (now - e.at > maxDays * 86400000 || !alive(e.path)) drop.add(e);
  let total = entries.filter((e) => !drop.has(e)).reduce((s, e) => s + e.size, 0);
  for (const e of [...entries].filter((x) => !drop.has(x)).sort((a, b) => a.at - b.at)) {
    if (total <= maxBytes) break;
    drop.add(e);
    total -= e.size;
  }
  return entries.filter((e) => drop.has(e));
}
