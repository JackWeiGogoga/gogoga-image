import { test } from "node:test";
import assert from "node:assert/strict";
import { joinPasted } from "../../src/core/insert";

// 接着粘贴的图片并进上面那块（四叶草 12-06）
const L = (s: string) => s.split("\n");
const M = (o: object) => `<!-- gogoga-image: ${JSON.stringify(o)} -->`;
const apply = (real: string[], j: { from: number; to: number; lines: string[] } | null) => (j ? [...real.slice(0, j.from), ...j.lines, ...real.slice(j.to + 1)] : null);

test("刚粘完一张、光标在图片行末尾：再粘的并成一行", () => {
  const real = L("文字\n![[a.png]]\n尾");
  assert.deepEqual(apply(real, joinPasted(real, 1, 10, ["![[b.png]]"])), ["文字", "![[a.png]]", "![[b.png]]", M({ row: 2 }), "尾"]);
});

test("光标在注释行末尾、或紧挨着下面的空行：接着并", () => {
  const real = L(`![[a.png]]\n![[b.png]]\n${M({ row: 2 })}\n\n正文`);
  const want = ["![[a.png]]", "![[b.png]]", "![[c.png]]", M({ row: 3 }), "", "正文"];
  assert.deepEqual(apply(real, joinPasted(real, 2, real[2].length, ["![[c.png]]"])), want);
  assert.deepEqual(apply(real, joinPasted(real, 3, 0, ["![[c.png]]"])), want);
});

test("空了一行、隔着文字、光标在行中间：不并", () => {
  const real = L(`![[a.png]]\n\n\n文字\n![[b.png]]`);
  assert.equal(joinPasted(real, 2, 0, ["![[c.png]]"]), null);
  assert.equal(joinPasted(real, 3, 2, ["![[c.png]]"]), null);
  assert.equal(joinPasted(real, 4, 3, ["![[c.png]]"]), null);
});

test("一行满 4 张：另起一行成拼图；一次粘几张也接着排", () => {
  const real = L(`![[a.png]]\n![[b.png]]\n![[c.png]]\n![[d.png]]\n${M({ row: 4 })}`);
  const one = apply(real, joinPasted(real, 4, real[4].length, ["![[e.png]]"]))!;
  assert.equal(one[5], M({ row: 5, rows: [4, 1] }));
  const real2 = L(`![[a.png]]\n![[b.png]]\n![[c.png]]\n${M({ row: 3, rows: [2, 1] })}`);
  const three = apply(real2, joinPasted(real2, 3, real2[3].length, ["![[x.png]]", "![[y.png]]", "![[z.png]]", "![[w.png]]"]))!;
  assert.equal(three[7], M({ row: 7, rows: [2, 4, 1] }));
});

test("单张图的对齐留着，题注挪到这张图自己下面", () => {
  const real = L(`![[a.png|300]]\n${M({ a: "center", cap: "甲" })}`);
  const out = apply(real, joinPasted(real, 1, real[1].length, ["![[b.png]]"]))!;
  assert.deepEqual(out, ["![[a.png|300]]", "![[b.png]]", M({ a: "center", row: 2, caps: ["甲", ""] })]);
});

test("环绕的、列表图、同一行写的几张：不并", () => {
  for (const s of [`![[a.png]]\n${M({ wrap: "left" })}`, "- ![[a.png]]", "![[a.png]]![[b.png]]"]) {
    const real = L(s);
    const last = real.length - 1;
    assert.equal(joinPasted(real, last, real[last].length, ["![[c.png]]"]), null, s);
  }
});

test("超过 40 张不并", () => {
  const imgs = Array.from({ length: 40 }, (_, i) => `![[${i}.png]]`);
  const real = [...imgs, M({ row: 40, rows: Array(10).fill(4) })];
  assert.equal(joinPasted(real, 40, real[40].length, ["![[x.png]]"]), null);
});
