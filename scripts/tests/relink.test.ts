import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeMdPath, newTarget, parseRef, pathFor, relativePath, relinkCanvas, replaceTarget } from "../../src/core/relink";

const re = (orig: string, oldPath: string, newPath: string, folder = "") => {
  const r = parseRef(orig)!;
  return replaceTarget(orig, r, newTarget(r, oldPath, newPath, folder));
};

test("wiki 链接：只换目标，尺寸、替代文字、子路径都留着", () => {
  assert.equal(re("![[a.png]]", "a.png", "a.webp"), "![[a.webp]]");
  assert.equal(re("![[a.png|300]]", "assets/a.png", "assets/a.webp"), "![[a.webp|300]]");
  assert.equal(re("![[assets/a.png|说明|200]]", "assets/a.png", "assets/a.webp"), "![[assets/a.webp|说明|200]]");
  assert.equal(re("![[a.png#x]]", "a.png", "b.png"), "![[b.png#x]]");
  assert.equal(re("[[a.png]]", "a.png", "b.png"), "[[b.png]]", "不是嵌入的链接也改");
  assert.equal(re("![[assets/a.png]]", "assets/a.png", "图库/2026/a.png"), "![[图库/2026/a.png]]", "挪文件夹：写的是完整路径就写新完整路径");
  assert.equal(re("![[a.png]]", "assets/a.png", "图库/a.png"), "![[a.png]]", "只写了文件名，文件名没变就不动");
});

test("md 链接：按原来的写法（转义、尖括号、相对路径）", () => {
  assert.equal(re("![](assets/a%20b.png)", "assets/a b.png", "assets/a b.webp"), "![](assets/a%20b.webp)");
  assert.equal(re("![x|300](<assets/有 空格.png>)", "assets/有 空格.png", "assets/有 空格.jpg"), "![x|300](<assets/有 空格.jpg>)");
  assert.equal(re("![](../img/a.png)", "img/a.png", "img/a.webp", "notes"), "![](../img/a.webp)");
  assert.equal(re("![](./a.png)", "notes/a.png", "pics/a.png", "notes"), "![](../pics/a.png)");
  assert.equal(re('![t](a.png "标题")', "a.png", "a.webp"), '![t](a.webp "标题")');
  assert.equal(re("![](a%20(1).png)", "a (1).png", "a (1).webp"), "![](a%20%281%29.webp)");
});

test("相对路径", () => {
  assert.equal(relativePath("", "a/b.png"), "a/b.png");
  assert.equal(relativePath("a", "a/b.png"), "b.png");
  assert.equal(relativePath("a/c", "a/b.png"), "../b.png");
  assert.equal(relativePath("x/y", "a/b.png"), "../../a/b.png");
  assert.equal(pathFor("/assets/a.png", "assets/a.png", "assets/b.png", "n"), "/assets/b.png");
  assert.equal(encodeMdPath("a b#c.png"), "a%20b%23c.png");
});

test("白板：文件卡片的路径换掉，别的不动；没有就返回 null", () => {
  const c = JSON.stringify({ nodes: [{ id: "1", type: "file", file: "a.png" }, { id: "2", type: "text", text: "a.png" }], edges: [] });
  const out = JSON.parse(relinkCanvas(c, "a.png", "b.webp")!);
  assert.equal(out.nodes[0].file, "b.webp");
  assert.equal(out.nodes[1].text, "a.png");
  assert.equal(relinkCanvas(c, "x.png", "y.png"), null);
  assert.equal(relinkCanvas("坏的", "a.png", "b.png"), null);
});
