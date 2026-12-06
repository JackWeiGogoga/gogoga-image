import { test } from "node:test";
import assert from "node:assert/strict";
import { collapseEdit, editMeta, expandInline, findBlocks, splitInline, toExpanded, toReal } from "../../src/core/blocks";
import { removeImg, splitOut } from "../../src/core/ops";

const L = (s: string) => s.split("\n");
const ROW = (n: number) => `<!-- gogoga-image: {"row":${n}} -->`;

test("同一行几张图：认 2～4 张，中间只能是空白", () => {
  assert.deepEqual(splitInline("![[a.png]]![[b.jpg|300]]"), ["![[a.png]]", "![[b.jpg|300]]"]);
  assert.deepEqual(splitInline("![[a.png]] ![](b%20c.png) ![x](<d e.png>)"), ["![[a.png]]", "![](b%20c.png)", "![x](<d e.png>)"]);
  assert.equal(splitInline("![[a.png]]"), null);
  assert.equal(splitInline("![[a.png]] 文字 ![[b.png]]"), null);
  assert.equal(splitInline("![[a.png]]![[note]]"), null);
  assert.equal(splitInline("  ![[a.png]]![[b.png]]"), null);
  assert.equal(splitInline("![[a]]![[b.png]]".replace("[[a]]", "[[a.png]]") + "![[c.png]]![[d.png]]![[e.png]]"), null);
  assert.deepEqual(splitInline("![[a.png]]![[b.png]]![[c.png]]![[d.png]]")?.length, 4);
});

test("展开：变成并排块；代码块里的不动", () => {
  const real = L("正文\n![[a.png]]![[b.png]]\n```\n![[c.png]]![[d.png]]\n```\n尾");
  const ex = expandInline(real);
  assert.deepEqual(ex.lines, ["正文", "![[a.png]]", "![[b.png]]", ROW(2), "```", "![[c.png]]![[d.png]]", "```", "尾"]);
  assert.deepEqual(ex.map, [0, 1, 1, 1, 2, 3, 4, 5]);
  const bs = findBlocks(ex.lines);
  assert.equal(bs.length, 1);
  assert.equal(bs[0].imgs.length, 2);
  assert.equal(bs[0].meta.row, 2);
  assert.equal(toExpanded(ex, 2), 4);
  assert.equal(toExpanded(ex, 6), 8);
  assert.equal(toReal(ex, 3), 1);
  assert.equal(toReal(ex, 8), 6);
});

test("写回：没动的那一行照原样，动过的才拆开", () => {
  const real = L("![[a.png]]![[b.png]]\n\n![[c.png]]![[d.png]]\n尾");
  const ex = expandInline(real);
  const b2 = findBlocks(ex.lines)[1];
  const e = editMeta(b2, { cap: "题注" })!;
  const after = [...ex.lines.slice(0, e.from), ...e.lines, ...ex.lines.slice(e.to)];
  assert.deepEqual(collapseEdit(real, ex, after), ["![[a.png]]![[b.png]]", "", "![[c.png]]", "![[d.png]]", '<!-- gogoga-image: {"row":2,"cap":"题注"} -->', "尾"]);
  // 没改
  assert.deepEqual(collapseEdit(real, ex, ex.lines), real);
});

test("写回：改宽度、删一张、拆出来", () => {
  const real = L("头\n![[a.png]]![[b.png]]![[c.png]]\n尾");
  const ex = expandInline(real);
  const w = ex.lines.slice();
  w[2] = "![[b.png|200]]";
  assert.deepEqual(collapseEdit(real, ex, w), ["头", "![[a.png]]", "![[b.png|200]]", "![[c.png]]", ROW(3), "尾"]);
  assert.deepEqual(collapseEdit(real, ex, removeImg(ex.lines, 1, 0)), ["头", "![[b.png]]", "![[c.png]]", ROW(2), "尾"]);
  const s = splitOut(ex.lines, 1, 2)!;
  assert.deepEqual(collapseEdit(real, ex, s), ["头", "![[a.png]]", "![[b.png]]", ROW(2), "![[c.png]]", "尾"]);
});

test("写回：在展开的中间插入也算动了这一行；行界上插入不碰它", () => {
  const real = L("![[a.png]]![[b.png]]\n尾");
  const ex = expandInline(real);
  const mid = [ex.lines[0], "X", ...ex.lines.slice(1)];
  assert.deepEqual(collapseEdit(real, ex, mid), ["![[a.png]]", "X", "![[b.png]]", ROW(2), "尾"]);
  const edge = [...ex.lines.slice(0, 3), "X", ...ex.lines.slice(3)];
  assert.deepEqual(collapseEdit(real, ex, edge), ["![[a.png]]![[b.png]]", "X", "尾"]);
});
