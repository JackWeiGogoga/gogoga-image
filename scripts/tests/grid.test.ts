/** 多行拼图（群友反馈）：rows 记每行几张；拆、合、换位、新起一行、排成拼图、和下面的合起来 */
import assert from "node:assert/strict";
import test from "node:test";
import { chunkRows, findBlocks, parseMeta, rowsOf, writeMeta } from "../../src/core/blocks";
import { arrange, joinRow, mergeNext, mergeNextIsRow, moveInRow, newRow, nextMergeable, removeImg, splitOut } from "../../src/core/ops";

const I = (s: string) => `![[${s}.png]]`;
const M = (o: object) => `<!-- gogoga-image: ${JSON.stringify(o)} -->`;
const grid = (names: string[], meta: object) => [...names.map(I), M(meta)];
const meta = (lines: string[], start = 0) => findBlocks(lines).find((b) => b.start === start)!.meta;
const names = (lines: string[], start = 0) => findBlocks(lines).find((b) => b.start === start)!.imgs.map((i) => i.target.replace(".png", ""));

test("读写 rows：不对的丢掉；超过 4 张没写 rows 的平均分行", () => {
  assert.deepEqual(parseMeta(M({ row: 5, rows: [2, 3] })), { row: 5, rows: [2, 3] });
  assert.deepEqual(parseMeta(M({ row: 5, rows: [2, 2] })), { row: 5 }, "加起来不对");
  assert.deepEqual(parseMeta(M({ row: 6, rows: [1, 5] })), { row: 6 }, "一行超过 4 张");
  assert.deepEqual(parseMeta(M({ row: 3, rows: [3] })), { row: 3 }, "只有一行不写");
  assert.equal(writeMeta({ row: 5, rows: [2, 3], caps: ["a", "", "", "", ""] }), M({ row: 5, rows: [2, 3], caps: ["a", "", "", "", ""] }));
  assert.deepEqual(chunkRows(5), [3, 2]);
  assert.deepEqual(chunkRows(7), [4, 3]);
  assert.deepEqual(chunkRows(9), [3, 3, 3]);
  assert.deepEqual(chunkRows(5, 2), [2, 2, 1]);
  assert.deepEqual(meta(grid(["a", "b", "c", "d", "e", "f"], { row: 6 })).rows, [3, 3], "没写 rows：平均分");
  // 上面的图少了一张：rows 对不上，按剩下的重排
  const cut = ["文字", I("b"), I("c"), I("d"), I("e"), I("f"), M({ row: 6, rows: [3, 3] })];
  assert.deepEqual(meta(cut, 1).rows, [3, 2]);
  assert.deepEqual(rowsOf({ row: 3 }, 3), [3]);
});

test("删一张、拆出来：那一行少一张，空了那一行就没了", () => {
  const g = grid(["a", "b", "c", "d", "e"], { row: 5, rows: [2, 3], caps: ["1", "2", "3", "4", "5"] });
  const r = removeImg(g, 0, 0);
  assert.deepEqual(r, grid(["b", "c", "d", "e"], { row: 4, rows: [1, 3], caps: ["2", "3", "4", "5"] }));
  const two = removeImg(r, 0, 0);
  assert.deepEqual(two, grid(["c", "d", "e"], { row: 3, caps: ["3", "4", "5"] }), "剩一行：不写 rows");
  const s = splitOut(g, 0, 4);
  assert.deepEqual(s, [...grid(["a", "b", "c", "d"], { row: 4, rows: [2, 2], caps: ["1", "2", "3", "4"] }), I("e"), M({ cap: "5" })]);
});

test("拖到别的行的图左右：进那一行；那一行满了不行", () => {
  const g = grid(["a", "b", "c", "d", "e"], { row: 5, rows: [2, 3] });
  assert.deepEqual(moveInRow(g, 0, 4, 0, "after"), grid(["a", "e", "b", "c", "d"], { row: 5, rows: [3, 2] }));
  const full = grid(["a", "b", "c", "d", "e", "f"], { row: 6, rows: [4, 2] });
  assert.equal(moveInRow(full, 0, 5, 0, "before"), null, "第一行已经 4 张");
  // 同一行里换位：列宽跟着走
  const c = grid(["a", "b", "c"], { row: 3, rows: [1, 2], cols: [1, 2, 3] });
  assert.deepEqual(moveInRow(c, 0, 2, 1, "before"), grid(["a", "c", "b"], { row: 3, rows: [1, 2], cols: [1, 3, 2] }));
  // 从别的块拖进来：进 dst 那一行
  const doc = [...grid(["a", "b", "c"], { row: 3, rows: [2, 1] }), "", I("x"), M({ cap: "叉" })];
  assert.deepEqual(joinRow(doc, 5, 0, 0, 2, "after"), grid(["a", "b", "c", "x"], { row: 4, rows: [2, 2], caps: ["", "", "", "叉"] }));
  assert.equal(joinRow([...full, "", I("x")], 8, 0, 0, 1, "after"), null, "第一行满了");
});

test("拖到某一行的上面、下面：自己单独成一行", () => {
  const row = grid(["a", "b", "c"], { row: 3 });
  assert.deepEqual(newRow(row, 0, 2, 0, 0, "below"), grid(["a", "b", "c"], { row: 3, rows: [2, 1] }), "并排变成两行");
  assert.deepEqual(newRow(row, 0, 0, 0, 0, "above"), grid(["a", "b", "c"], { row: 3, rows: [1, 2] }));
  const g = grid(["a", "b", "c"], { row: 3, rows: [2, 1] });
  assert.equal(newRow(g, 0, 2, 0, 1, "above"), null, "单独一行放回原处");
  assert.deepEqual(newRow(g, 0, 2, 0, 0, "above"), grid(["c", "a", "b"], { row: 3, rows: [1, 2] }), "整行挪到最上面");
  const doc = [...row, "", I("x"), M({ cap: "叉" }), "", "尾"];
  assert.deepEqual(newRow(doc, 5, 0, 0, 0, "below"), [...grid(["a", "b", "c", "x"], { row: 4, rows: [3, 1], caps: ["", "", "", "叉"] }), "", "尾"], "别的块的图进来成新的一行");
  const above = [I("x"), "", ...row];
  assert.deepEqual(newRow(above, 0, 0, 2, 0, "above"), ["", ...grid(["x", "a", "b", "c"], { row: 4, rows: [1, 3] })], "笔记开头的图挪走：和删掉一样留一个空行");
});

test("排成拼图：每行几张；不小于张数就是一行", () => {
  const six = grid(["a", "b", "c", "d", "e", "f"], { row: 6, rows: [4, 2], cols: [1, 1, 1, 1, 1, 1], cap: "整" });
  assert.deepEqual(arrange(six, 0, 2), grid(["a", "b", "c", "d", "e", "f"], { row: 6, rows: [2, 2, 2], cap: "整" }));
  assert.deepEqual(arrange(six, 0, 3), grid(["a", "b", "c", "d", "e", "f"], { row: 6, rows: [3, 3], cap: "整" }));
  const four = grid(["a", "b", "c", "d"], { row: 4, rows: [2, 2] });
  assert.deepEqual(arrange(four, 0, 4), grid(["a", "b", "c", "d"], { row: 4 }));
  assert.equal(arrange(four, 0, 2), null, "已经是这样");
});

test("和下面的图片合成：两块都只有一行、合起来放得下时并排成一行，不然上下拼成多行；中间只隔空行才行", () => {
  // 群友 12-07：两张单图合成后只是上下间隙变小，以为是并排
  assert.deepEqual(mergeNext([I("a"), "", I("b"), "", "尾"], 0), [...grid(["a", "b"], { row: 2 }), "", "尾"]);
  assert.equal(mergeNextIsRow([I("a"), "", I("b")], 0), true);
  const doc = [...grid(["a", "b"], { row: 2, cap: "上" }), "", I("x"), M({ cap: "叉" }), "", ...grid(["c", "d", "e"], { row: 3 }), "", "尾"];
  assert.equal(mergeNextIsRow(doc, 0), true);
  const once = mergeNext(doc, 0)!;
  assert.deepEqual(once, [...grid(["a", "b", "x"], { row: 3, caps: ["", "", "叉"], cap: "上" }), "", ...grid(["c", "d", "e"], { row: 3 }), "", "尾"]);
  // 3 + 3 放不进一行（最多 4 张）：上下拼
  assert.equal(mergeNextIsRow(once, 0), false);
  const twice = mergeNext(once, 0)!;
  assert.deepEqual(twice.slice(0, 7), grid(["a", "b", "x", "c", "d", "e"], { row: 6, rows: [3, 3], caps: ["", "", "叉", "", "", ""], cap: "上" }));
  // 本来就是多行拼图：各自的行照旧
  const g = [...grid(["a", "b", "c"], { row: 3, rows: [2, 1] }), "", I("x")];
  assert.equal(mergeNextIsRow(g, 0), false);
  assert.deepEqual(mergeNext(g, 0), grid(["a", "b", "c", "x"], { row: 4, rows: [2, 1, 1] }));
  assert.equal(nextMergeable([I("a"), "文字", I("b")], 0), null, "中间有文字");
  assert.equal(nextMergeable([I("a"), "", I("b"), M({ wrap: "left" })], 0), null, "环绕的不合");
  assert.deepEqual(names(twice), ["a", "b", "x", "c", "d", "e"]);
});
