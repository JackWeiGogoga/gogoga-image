import { test } from "node:test";
import assert from "node:assert/strict";
import { joinRow, moveInRow, moveTo, removeImg, replaceWithEmbed, rowLayout, splitOut } from "../../src/core/ops";
import { findBlocks, parseImgLine, renderImg } from "../../src/core/blocks";

const L = (s: string) => s.split("\n");
const J = (a: string[] | null) => a?.join("\n");

test("并排：拖到另一张右边，两张变一行", () => {
  const src = L(`![[a.png]]

![[b.png]]
<!-- gogoga-image: {"cap":"题注"} -->
正文`);
  // 挪过去的那张的题注跟着它（caps）；原来的空行留着
  assert.equal(J(joinRow(src, 2, 0, 0, 0, "after")), `![[a.png]]
![[b.png]]
<!-- gogoga-image: {"row":2,"caps":["","题注"]} -->

正文`);
});

test("并排：挪的在前面、目标带题注，题注留在目标那张图上", () => {
  const src = L(`![[a.png]]
正文

![[b.png]]
<!-- gogoga-image: {"cap":"题注"} -->`);
  assert.equal(J(joinRow(src, 0, 0, 3, 0, "before")), `正文

![[a.png]]
![[b.png]]
<!-- gogoga-image: {"row":2,"caps":["","题注"]} -->`);
});

test("并排：已经 4 张不能再加", () => {
  const src = L(`![[a.png]]
![[b.png]]
![[c.png]]
![[d.png]]
<!-- gogoga-image: {"row":4} -->
![[e.png]]`);
  assert.equal(joinRow(src, 5, 0, 0, 3, "after"), null);
});

test("行内换位：列宽跟着图走", () => {
  const src = L(`![[a.png]]
![[b.png]]
![[c.png]]
<!-- gogoga-image: {"row":3,"cols":[1,2,3]} -->`);
  assert.equal(J(moveInRow(src, 0, 0, 2, "after")), `![[b.png]]
![[c.png]]
![[a.png]]
<!-- gogoga-image: {"row":3,"cols":[2,3,1]} -->`);
  assert.equal(moveInRow(src, 0, 0, 1, "before"), null, "没变返回 null");
});

test("拆出：剩一张时题注留给剩下那张，拆出的放后面", () => {
  const src = L(`![[a.png]]
![[b.png]]
<!-- gogoga-image: {"row":2,"cols":[1,3],"cap":"两张"} -->
正文`);
  assert.equal(J(splitOut(src, 0, 0)), `![[b.png]]
<!-- gogoga-image: {"cap":"两张"} -->
![[a.png]]
正文`);
});

test("删除：单图连注释删，前后空行并成一个；并排删一张", () => {
  assert.equal(J(removeImg(L(`上\n\n![[a.png]]\n<!-- gogoga-image: {"a":"center"} -->\n\n下`), 2, 0)), `上\n\n下`);
  assert.equal(J(removeImg(L(`![[a.png]]\n![[b.png]]\n![[c.png]]\n<!-- gogoga-image: {"row":3,"cols":[1,2,3]} -->`), 0, 1)), `![[a.png]]\n![[c.png]]\n<!-- gogoga-image: {"row":2,"cols":[1,3]} -->`);
});

test("挪到两段之间", () => {
  const src = L(`![[a.png]]
<!-- gogoga-image: {"a":"center"} -->
一
二`);
  assert.equal(J(moveTo(src, 0, 0, 4)), `一\n二\n![[a.png]]\n<!-- gogoga-image: {"a":"center"} -->`);
  const src2 = L(`一\n二\n![[a.png]]`);
  assert.equal(J(moveTo(src2, 2, 0, 1)), `一\n![[a.png]]\n二`);
});

test("并排排版：等高排满；拖过列宽按比例", () => {
  const a = rowLayout([2, 1], 310, 10);
  assert.equal(Math.round(a.height), 100);
  assert.deepEqual(a.widths.map(Math.round), [200, 100]);
  const b = rowLayout([2, 1], 310, 10, [1, 1]);
  assert.deepEqual(b.widths.map(Math.round), [150, 150]);
});

test("两张带题注的图并排：各自的题注都留着（caps），拆出来、挪走、删掉都跟着图走", () => {
  const src = L(`![[a.png]]
<!-- gogoga-image: {"cap":"甲"} -->

![[b.png]]
<!-- gogoga-image: {"cap":"乙"} -->`);
  const joined = joinRow(src, 3, 0, 0, 0, "after")!;
  assert.equal(J(joined), `![[a.png]]
![[b.png]]
<!-- gogoga-image: {"row":2,"caps":["甲","乙"]} -->`);
  // 换位：题注跟着换
  const swapped = moveInRow(joined, 0, 1, 0, "before")!;
  assert.equal(J(swapped)!.split("\n")[2], '<!-- gogoga-image: {"row":2,"caps":["乙","甲"]} -->');
  // 拆出：拆出来的带上自己的题注，剩下那张也是
  assert.equal(J(splitOut(joined, 0, 1)), `![[a.png]]
<!-- gogoga-image: {"cap":"甲"} -->
![[b.png]]
<!-- gogoga-image: {"cap":"乙"} -->`);
  // 删掉一张：剩下那张留着自己的题注
  assert.equal(J(removeImg(joined, 0, 0)), `![[b.png]]
<!-- gogoga-image: {"cap":"乙"} -->`);
  // 拖到两段之间：带着题注
  const moved = moveTo([...joined, "", "尾"], 0, 0, 4)!;
  assert.equal(J(moved), `![[b.png]]
<!-- gogoga-image: {"cap":"乙"} -->

![[a.png]]
<!-- gogoga-image: {"cap":"甲"} -->
尾`);
});

test("并排有整行题注时，拖进来的图的题注进 caps，整行题注不动", () => {
  const src = L(`![[a.png]]
![[b.png]]
<!-- gogoga-image: {"row":2,"cap":"整行"} -->

![[c.png]]
<!-- gogoga-image: {"cap":"丙"} -->`);
  const out = joinRow(src, 4, 0, 0, 1, "after")!;
  assert.equal(J(out)!.split("\n")[3], '<!-- gogoga-image: {"row":3,"caps":["","","丙"],"cap":"整行"} -->');
});

test("图片换成画板嵌入：单图去掉注释，并排里的拆出来", () => {
  const one = ['前', "![[a.png|300]]", '<!-- gogoga-image: {"a":"center"} -->', "后"];
  assert.deepEqual(replaceWithEmbed(one, 1, 0, "![[a.excalidraw|300]]"), ["前", "![[a.excalidraw|300]]", "后"]);
  const row = ["![[a.png]]", "![[b.png]]", "![[c.png]]", '<!-- gogoga-image: {"row":3} -->', "后"];
  assert.deepEqual(replaceWithEmbed(row, 0, 1, "![[b.excalidraw]]"), ["![[a.png]]", "![[c.png]]", '<!-- gogoga-image: {"row":2} -->', "![[b.excalidraw]]", "后"]);
  const two = ["![[a.png]]", "![[b.png]]", '<!-- gogoga-image: {"row":2} -->'];
  assert.deepEqual(replaceWithEmbed(two, 0, 0, "![[a.excalidraw]]"), ["![[b.png]]", "![[a.excalidraw]]"]);
});

test("块 id（^id）：认、写回、挪动后放在最后一行、拆出去的不带走", () => {
  const row = ["![[a.png]]", "![[b.png]] ^g1", '<!-- gogoga-image: {"row":2} -->'];
  const b = findBlocks(row)[0];
  assert.equal(b.imgs.length, 2, "带 ^id 的行还是图片");
  assert.equal(b.imgs[1].bid, "g1");
  assert.equal(renderImg({ ...b.imgs[1], width: 300 }), "![[b.png|300]] ^g1");
  assert.deepEqual(moveInRow(row, 0, 1, 0, "before"), ["![[b.png]]", "![[a.png]] ^g1", '<!-- gogoga-image: {"row":2} -->']);
  assert.deepEqual(splitOut(row, 0, 1), ["![[a.png]] ^g1", "![[b.png]]"]);
  const three = ["![[a.png]]", "![[b.png]]", "![[c.png]] ^g1", '<!-- gogoga-image: {"row":3} -->', "", "后"];
  assert.deepEqual(removeImg(three, 0, 2), ["![[a.png]]", "![[b.png]] ^g1", '<!-- gogoga-image: {"row":2} -->', "", "后"]);
  assert.deepEqual(replaceWithEmbed(["![[a.png]] ^g1", '<!-- gogoga-image: {"a":"center"} -->'], 0, 0, "![[a.excalidraw]]"), ["![[a.excalidraw]] ^g1"]);
  assert.equal(parseImgLine("![](a.png) ^x-1")?.bid, "x-1");
  assert.equal(parseImgLine("![](a.png) ^x-1")?.target, "a.png");
  assert.equal(parseImgLine("- ![[a.png]] ^x"), null, "列表图不认块 id（列表项自己有）");
});

test("并排整组宽度 w：读写、只在并排里有、拆成单张时去掉", () => {
  const row = ["![[a.png]]", "![[b.png]]", '<!-- gogoga-image: {"row":2,"w":420} -->'];
  const b = findBlocks(row)[0];
  assert.equal(b.meta.w, 420);
  assert.equal(findBlocks(["![[a.png]]", '<!-- gogoga-image: {"a":"center","w":420} -->'])[0].meta.w, undefined, "单张不认 w（单张用 |宽度）");
  assert.deepEqual(removeImg(row, 0, 1), ["![[a.png]]"], "拆剩一张：w 去掉");
  const three = ["![[a.png]]", "![[b.png]]", "![[c.png]]", '<!-- gogoga-image: {"row":3,"w":500} -->'];
  assert.deepEqual(removeImg(three, 0, 2), ["![[a.png]]", "![[b.png]]", '<!-- gogoga-image: {"row":2,"w":500} -->']);
});

test("标题里的图（脑图模式粘进标题节点）：当成行首记号，不写注释、不并排", () => {
  const lines = ["## 乙", "", "### ![[图.png]]", "### ![[图2.png|200]]", "#不是标题![[x.png]]"];
  const bs = findBlocks(lines);
  assert.equal(bs.length, 2);
  assert.ok(bs.every((b) => b.list && b.imgs.length === 1));
  assert.equal(bs[0].imgs[0].prefix, "### ");
  assert.equal(bs[1].imgs[0].width, 200);
  assert.equal(renderImg({ ...bs[1].imgs[0], width: 300 }), "### ![[图2.png|300]]");
});
