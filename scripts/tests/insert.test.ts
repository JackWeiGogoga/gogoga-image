import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInsert } from "../../src/core/insert";
import { findBlocks, parseMeta } from "../../src/core/blocks";

test("插一张：默认就是一行链接；对齐、环绕、题注跟一行注释", () => {
  assert.deepEqual(buildInsert(["![[a.png]]"], {}), ["![[a.png]]"]);
  assert.deepEqual(buildInsert(["![[a.png]]"], { a: "left" }), ["![[a.png]]"]);
  const c = buildInsert(["![[a.png]]"], { a: "center", cap: "图 1" });
  assert.equal(c.length, 2);
  assert.deepEqual(parseMeta(c[1]), { a: "center", cap: "图 1" });
  const w = buildInsert(["![[a.png]]"], { a: "center", wrap: "right" });
  assert.deepEqual(parseMeta(w[1]), { wrap: "right" }, "环绕时不写对齐");
});

test("插多张：并排，一行最多 4 张，题注在最后一行", () => {
  const two = buildInsert(["![[a.png]]", "![[b.png]]"], { cap: "两张" });
  assert.deepEqual(two.slice(0, 2), ["![[a.png]]", "![[b.png]]"]);
  assert.deepEqual(parseMeta(two[2]), { row: 2, cap: "两张" });
  const b = findBlocks(two);
  assert.equal(b.length, 1);
  assert.equal(b[0].imgs.length, 2);
  const six = buildInsert(["1", "2", "3", "4", "5", "6"].map((n) => `![[${n}.png]]`), { a: "center", cap: "六张" });
  const blocks = findBlocks(six);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].imgs.length, 4);
  assert.equal(blocks[1].imgs.length, 2);
  assert.equal(blocks[0].meta.cap, undefined);
  assert.equal(blocks[1].meta.cap, "六张");
  assert.equal(blocks[1].meta.a, "center");
  const five = findBlocks(buildInsert(["1", "2", "3", "4", "5"].map((n) => `![[${n}.png]]`), {}));
  assert.equal(five.length, 2, "第 5 张单独一块");
  assert.equal(five[1].imgs.length, 1);
});
