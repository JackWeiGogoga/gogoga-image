import { test } from "node:test";
import assert from "node:assert/strict";
import { collapseEdit, editMeta, expandInline, findBlocks } from "../../src/core/blocks";

// 图片 #2：Linter 的「段落间空行」在图片和注释、并排的几张图之间插空行
const L = (s: string) => s.split("\n");

test("图片和注释之间隔着空行：还是一块", () => {
  const real = L('文字\n\n![[a.png|200]]\n\n<!-- gogoga-image: {"wrap":"left"} -->\n\n环绕');
  const ex = expandInline(real);
  assert.deepEqual(ex.lines, ["文字", "", "![[a.png|200]]", '<!-- gogoga-image: {"wrap":"left"} -->', "", "环绕"]);
  assert.deepEqual(ex.map, [0, 1, 2, 4, 5, 6]);
  const bs = findBlocks(ex.lines);
  assert.equal(bs.length, 1);
  assert.equal(bs[0].meta.wrap, "left");
});

test("并排的几张图之间、和注释之间都隔着空行：按 row 认够几张", () => {
  const real = L('![[a.png]]\n\n![[b.png]]\n\n\n<!-- gogoga-image: {"row":2} -->');
  const bs = findBlocks(expandInline(real).lines);
  assert.equal(bs.length, 1);
  assert.equal(bs[0].imgs.length, 2);
  // 再往上的图不算进来（row 只要 2 张）
  const more = L('![[z.png]]\n\n![[a.png]]\n\n![[b.png]]\n\n<!-- gogoga-image: {"row":2} -->');
  const ex = expandInline(more);
  assert.deepEqual(ex.lines, ["![[z.png]]", "", "![[a.png]]", "![[b.png]]", '<!-- gogoga-image: {"row":2} -->']);
  assert.equal(findBlocks(ex.lines).length, 2);
});

test("隔着文字、列表图、代码块：不算", () => {
  for (const s of [
    '![[a.png]]\n\n文字\n\n<!-- gogoga-image: {"a":"right"} -->',
    '- ![[a.png]]\n\n<!-- gogoga-image: {"a":"right"} -->',
    '```\n![[a.png]]\n```\n\n<!-- gogoga-image: {"a":"right"} -->',
    '\n\n<!-- gogoga-image: {"a":"right"} -->',
  ]) {
    const ex = expandInline(L(s));
    assert.deepEqual(ex.lines, L(s), s);
    assert.ok(!findBlocks(ex.lines).some((b) => b.meta.a === "right"), s);
  }
});

test("改注释：只换注释那一行，Linter 排的空行留着", () => {
  const real = L('![[a.png]]\n\n<!-- gogoga-image: {"a":"center"} -->\n\n正文');
  const ex = expandInline(real);
  const b = findBlocks(ex.lines)[0];
  const e = editMeta(b, { a: "right" })!;
  const after = [...ex.lines.slice(0, e.from), ...e.lines, ...ex.lines.slice(e.to)];
  assert.deepEqual(collapseEdit(real, ex, after), L('![[a.png]]\n\n<!-- gogoga-image: {"a":"right"} -->\n\n正文'));
});
