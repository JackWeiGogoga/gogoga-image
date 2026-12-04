// 把构建装进测试库：node scripts/install.mjs [库目录 …]（不给参数装进 e2e/vaults/image-src）
import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
const targets = process.argv.slice(2);
if (targets.length === 0) targets.push("/Users/jackwei/data/obsidian-projects/gogoga/e2e/vaults/image-src");
for (const vault of targets) {
  const dir = path.join(vault, ".obsidian/plugins/gogoga-image");
  mkdirSync(dir, { recursive: true });
  cpSync("dist/main.js", path.join(dir, "main.js"));
  cpSync("manifest.json", path.join(dir, "manifest.json"));
  cpSync("styles.css", path.join(dir, "styles.css"));
  const cp = path.join(vault, ".obsidian/community-plugins.json");
  const list = existsSync(cp) ? JSON.parse(readFileSync(cp, "utf8")) : [];
  if (!list.includes("gogoga-image")) writeFileSync(cp, JSON.stringify([...list, "gogoga-image"], null, 2));
  console.log("installed →", dir);
}
