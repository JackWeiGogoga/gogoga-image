/** 库内相对路径。保留大小写、空格和 Unicode，避免混淆不同文件。 */
function pathOf(path: string): string {
  return path.split(/[\\/]+/).filter((part) => part && part !== ".").join("/");
}

export function normalizeIgnored(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const paths = new Set<string>();
  for (const entry of list) {
    if (typeof entry !== "string") continue;
    const path = pathOf(entry);
    if (path.trim() && !path.split("/").includes("..")) paths.add(path);
  }
  return [...paths];
}

export function addIgnored(list: readonly string[], paths: readonly string[]): string[] {
  return normalizeIgnored([...list, ...paths]);
}

export function removeIgnored(list: readonly string[], paths: readonly string[]): string[] {
  const removed = new Set(normalizeIgnored(paths));
  return normalizeIgnored(list).filter((p) => !removed.has(p));
}

function matches(path: string, root: string): boolean {
  return path === root || path.startsWith(root + "/");
}

export function renameIgnored(list: readonly string[], from: string, to: string): string[] {
  const old = pathOf(from);
  const next = pathOf(to);
  const paths = normalizeIgnored(list);
  if (!old || !next) return paths;
  return normalizeIgnored(paths.map((p) => matches(p, old) ? next + p.slice(old.length) : p));
}

export function deleteIgnored(list: readonly string[], path: string): string[] {
  const root = pathOf(path);
  return normalizeIgnored(list).filter((p) => !matches(p, root));
}

export function pruneIgnored(list: readonly string[], existingPaths: ReadonlySet<string>): string[] {
  return normalizeIgnored(list).filter((p) => existingPaths.has(p));
}
