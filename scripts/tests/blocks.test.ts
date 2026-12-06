import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEdits, editMeta, findBlocks, parseImgLine, parseMeta, retargetImg, setImgWidth, writeMeta } from "../../src/core/blocks";

const L = (s: string) => s.split("\n");

test("认图片行：wiki、markdown、尺寸、对齐、替代文字", () => {
  assert.deepEqual(parseImgLine("![[a.png|300]]")?.width, 300);
  assert.equal(parseImgLine("![[a.png|300x200]]")?.height, 200);
  assert.equal(parseImgLine("![[图 1.jpeg|说明|right|150]]")?.align, "right");
  assert.equal(parseImgLine("![[图 1.jpeg|说明|right|150]]")?.alt, "说明");
  assert.equal(parseImgLine("![[笔记]]"), null, "笔记嵌入不是图片");
  assert.equal(parseImgLine("  ![[a.png]]"), null, "缩进的不管");
  assert.equal(parseImgLine("![[a.png]] 后面有字"), null);
  assert.equal(parseImgLine("![](assets/a.png)")?.kind, "md");
  assert.equal(parseImgLine("![x|240](<assets/有 空格.png>)")?.target, "assets/有 空格.png");
  assert.equal(parseImgLine("![x|240](<assets/有 空格.png>)")?.width, 240);
  assert.equal(parseImgLine("![](https://cdn.x.com/img?id=3)")?.target, "https://cdn.x.com/img?id=3");
  assert.equal(parseImgLine("![](notes/a.md)"), null);
  assert.equal(parseImgLine("![[a.png]]   ")?.target, "a.png", "行尾空格不影响");
});

test("注释：读、写、转义、坏了当没有", () => {
  assert.deepEqual(parseMeta('<!-- gogoga-image: {"a":"center","cap":"图 1"} -->'), { a: "center", cap: "图 1" });
  assert.equal(parseMeta("<!-- gogoga-image: {坏的} -->"), null);
  assert.equal(parseMeta("<!-- 别的注释 -->"), null);
  assert.deepEqual(parseMeta('<!-- gogoga-image: {"a":"up","row":99,"cols":[1],"x":1} -->'), {}, "不合法的值丢掉");
  const w = writeMeta({ cap: "a --> b" })!;
  assert.ok(!w.slice(0, -3).includes("-->"), w);
  assert.deepEqual(parseMeta(w), { cap: "a --> b" });
  assert.equal(writeMeta({}), null, "没东西不写");
  // 明确选的左对齐也写（主题把默认对齐改成居中时要记住）；跟着默认走的是 a: undefined
  assert.equal(writeMeta({ a: "left" }), '<!-- gogoga-image: {"a":"left"} -->');
  assert.equal(writeMeta({ row: 2, cols: [1, 2, 3] }), '<!-- gogoga-image: {"row":2} -->', "列数对不上不写 cols");
});

test("分块：注释管上面几张，其余各自一块", () => {
  const src = L(`# t
![[a.png]]
![[b.png]]
![[c.png]]
<!-- gogoga-image: {"row":2,"cap":"两张"} -->
文字
![[d.png]]

![[e.png]]
<!-- gogoga-image: {"a":"center"} -->`);
  const bs = findBlocks(src);
  assert.deepEqual(bs.map((b) => [b.start, b.end, b.metaLine]), [[1, 2, null], [2, 4, 4], [6, 7, null], [8, 9, 9]]);
  assert.equal(bs[1].meta.row, 2);
  assert.equal(bs[3].meta.a, "center");
});

test("分块：row 比上面的图多就按实际张数；只剩一张就不算并排", () => {
  const bs = findBlocks(L(`x\n![[a.png]]\n<!-- gogoga-image: {"row":3,"cols":[1,1,1]} -->`));
  assert.equal(bs.length, 1);
  assert.equal(bs[0].meta.row, undefined);
  assert.equal(bs[0].meta.cols, undefined);
});

test("分块：代码块、公式、文件头里的不算；上面没图的注释不算", () => {
  const bs = findBlocks(L(`---
cover: x
---
\`\`\`
![[a.png]]
<!-- gogoga-image: {"a":"center"} -->
\`\`\`
$$
![[b.png]]
$$
<!-- gogoga-image: {"a":"center"} -->
![[c.png]]`));
  assert.deepEqual(bs.map((b) => b.start), [11]);
});

test("改注释：加、改、删注释行；并排不环绕；环绕不对齐", () => {
  const src = L("![[a.png]]\n正文");
  const [b] = findBlocks(src);
  const e1 = editMeta(b, { a: "center" })!;
  const s1 = applyEdits(src, [e1]);
  assert.deepEqual(s1, ["![[a.png]]", '<!-- gogoga-image: {"a":"center"} -->', "正文"]);
  const [b1] = findBlocks(s1);
  const s2 = applyEdits(s1, [editMeta(b1, { a: undefined })!]);
  assert.deepEqual(s2, ["![[a.png]]", "正文"], "改回默认就删掉注释行");
  const [b2] = findBlocks(s1);
  const s3 = applyEdits(s1, [editMeta(b2, { wrap: "right", n: 2 })!]);
  assert.deepEqual(parseMeta(s3[1]), { wrap: "right", n: 2 }, "环绕时去掉对齐");
  assert.equal(editMeta(findBlocks(L("![[a.png]]"))[0], { a: undefined }), null, "没变化返回 null");
});

test("改注释：链接里的 |right 挪进注释", () => {
  const src = L("![[a.png|说明|right|150]]");
  const [b] = findBlocks(src);
  assert.equal(b.meta.a, "right");
  const out = applyEdits(src, [editMeta(b, { cap: "题注" })!]);
  assert.deepEqual(out, ["![[a.png|说明|150]]", '<!-- gogoga-image: {"a":"right","cap":"题注"} -->']);
});

test("改宽度：wiki、markdown，保留替代文字和标题", () => {
  const a = parseImgLine("![[a.png|说明|300x200]]")!;
  assert.equal(setImgWidth(a, 420), "![[a.png|说明|420]]");
  assert.equal(setImgWidth(a, null), "![[a.png|说明]]");
  const m = parseImgLine('![图|100](<assets/a b.png> "标题")')!;
  assert.equal(setImgWidth(m, 250), '![图|250](<assets/a b.png> "标题")');
});

test("标注另存后改链接：只换文件名，宽度、alt 不动", () => {
  const p = (s: string) => parseImgLine(s)!;
  assert.equal(retargetImg(p("![[assets/海边.jpg|标题|300]]"), "海边-标注.png"), "![[assets/海边-标注.png|标题|300]]");
  assert.equal(retargetImg(p("![[海边.png]]"), "海边-标注.png"), "![[海边-标注.png]]");
  assert.equal(retargetImg(p("![图|300](assets/my%20pic.png)"), "my pic-标注.png"), "![图|300](assets/my%20pic-%E6%A0%87%E6%B3%A8.png)");
  assert.equal(retargetImg(p("![](<assets/my pic.png> \"t\")"), "my pic-annotated.png"), "![](<assets/my pic-annotated.png> \"t\")");
  assert.equal(retargetImg(p("![](a/b.png)"), "b-x.png"), "![](a/b-x.png)");
});

test("列表图：列表项里只有一张图也认，记下列表记号", () => {
  assert.equal(parseImgLine("- ![[Desk.jpg|1000]]")?.width, 1000);
  assert.equal(parseImgLine("- ![[Desk.jpg|1000]]")?.prefix, "- ");
  assert.equal(parseImgLine("  * ![](a.png)")?.prefix, "  * ");
  assert.equal(parseImgLine("12. ![[a.png]]")?.prefix, "12. ");
  assert.equal(parseImgLine("1) ![[a.png]]")?.prefix, "1) ");
  assert.equal(parseImgLine("![[a.png]]")?.prefix, undefined, "顶格的没有列表记号");
  assert.equal(parseImgLine("- 文字 ![[a.png]]"), null, "列表项里还有别的字不管");
  assert.equal(parseImgLine("- [ ] ![[a.png]]"), null, "任务不管");
  assert.equal(parseImgLine("-![[a.png]]"), null, "记号后面没空格不是列表");
  assert.equal(parseImgLine("    ![[a.png]]"), null, "缩进的（不是列表）还是不管");
});

test("列表图：自成一块、没有注释，下面的注释不管它", () => {
  const b = findBlocks(L('- ![[a.png|300]]\n<!-- gogoga-image: {"a":"center"} -->\n- ![[b.png]]\n![[c.png]]'));
  assert.equal(b.length, 3);
  assert.deepEqual([b[0].list, b[0].meta, b[0].metaLine], [true, {}, null]);
  assert.equal(b[1].list, true);
  assert.equal(b[2].list, undefined);
  const row = findBlocks(L('- ![[a.png]]\n![[b.png]]\n<!-- gogoga-image: {"row":2} -->'));
  assert.equal(row.find((x) => x.start === 1)?.imgs.length, 1, "列表图不并进下面的并排");
  assert.equal(row.find((x) => x.start === 0)?.list, true);
});

test("列表图：改宽度、换链接都保留列表记号", () => {
  const w = parseImgLine("  - ![[a.png|300]]")!;
  assert.equal(setImgWidth(w, 420), "  - ![[a.png|420]]");
  assert.equal(setImgWidth(w, null), "  - ![[a.png]]");
  const m = parseImgLine('3. ![说明|200](assets/a.png "标题")')!;
  assert.equal(setImgWidth(m, 250), '3. ![说明|250](assets/a.png "标题")');
  assert.equal(retargetImg(w, "b.png"), "  - ![[b.png|300]]");
  assert.equal(retargetImg(m, "b.png"), '3. ![说明|200](assets/b.png "标题")');
});

test("深色反色 inv：读写、和别的字段并存", () => {
  assert.deepEqual(parseMeta('<!-- gogoga-image: {"inv":1} -->'), { inv: true });
  assert.deepEqual(parseMeta('<!-- gogoga-image: {"inv":true,"a":"center"} -->'), { a: "center", inv: true });
  assert.deepEqual(parseMeta('<!-- gogoga-image: {"inv":0} -->'), {});
  assert.equal(writeMeta({ inv: true }), '<!-- gogoga-image: {"inv":1} -->');
  assert.equal(writeMeta({ a: "center", inv: true, cap: "x" }), '<!-- gogoga-image: {"a":"center","cap":"x","inv":1} -->');
  assert.equal(writeMeta({ inv: false }), null);
  const lines = ["![[a.png]]", '<!-- gogoga-image: {"inv":1} -->'];
  const b = findBlocks(lines)[0];
  assert.equal(b.meta.inv, true);
  assert.deepEqual(applyEdits(lines, [editMeta(b, { inv: undefined })!]), ["![[a.png]]"]);
});
