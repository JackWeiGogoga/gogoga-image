import { test } from "node:test";
import assert from "node:assert/strict";
import { uniform } from "../../src/core/uniform";

const L = (s: string) => s.split("\n");
const J = (a: string[]) => a.join("\n");

test("等宽：单张图都写成同样宽，并排的不动", () => {
  const src = L(`![[a.png|300]]
正文
![b|120x80](b.png)
![[c.png]]![[d.png]]
- ![[e.png]]`);
  const r = uniform(src, { size: { mode: "width", value: 500 }, defAlign: "left" });
  assert.equal(J(r.lines), `![[a.png|500]]
正文
![b|500](b.png)
![[c.png]]![[d.png]]
- ![[e.png|500]]`);
  assert.equal(r.changed, 3);
  assert.equal(r.total, 5);
  assert.equal(r.inRow, 2);
});

test("等高：按原比例算宽度；读不到比例的不改", () => {
  const src = L(`![[wide.png]]
![[tall.png|50]]
![[unknown.png|77]]`);
  const ratios: Record<string, number> = { "wide.png": 2, "tall.png": 0.5 };
  const r = uniform(src, { size: { mode: "height", value: 200 }, defAlign: "left" }, (i) => ratios[i.target]);
  assert.equal(J(r.lines), `![[wide.png|400]]
![[tall.png|100]]
![[unknown.png|77]]`);
  assert.equal(r.noRatio, 1);
});

test("对齐：加注释、改注释、等于默认时去掉；环绕和列表图不动", () => {
  const src = L(`![[a.png]]

![[b.png]]
<!-- gogoga-image: {"a":"right","cap":"题注"} -->

![[c.png]]
<!-- gogoga-image: {"a":"right"} -->

![[w.png]]
<!-- gogoga-image: {"wrap":"left"} -->
- ![[l.png]]`);
  const r = uniform(src, { align: "center", defAlign: "left" });
  assert.equal(J(r.lines), `![[a.png]]
<!-- gogoga-image: {"a":"center"} -->

![[b.png]]
<!-- gogoga-image: {"a":"center","cap":"题注"} -->

![[c.png]]
<!-- gogoga-image: {"a":"center"} -->

![[w.png]]
<!-- gogoga-image: {"wrap":"left"} -->
- ![[l.png]]`);
  assert.equal(r.keptAlign, 2);

  const back = uniform(r.lines, { align: "center", defAlign: "center" });
  assert.equal(J(back.lines), `![[a.png]]

![[b.png]]
<!-- gogoga-image: {"cap":"题注"} -->

![[c.png]]

![[w.png]]
<!-- gogoga-image: {"wrap":"left"} -->
- ![[l.png]]`);
});

test("对齐：一行写的并排展开写注释；Linter 插的空行保留；链接里的对齐挪进注释", () => {
  const src = L(`![[a.png]]![[b.png]]

![[c.png]]

![[d.png]]

<!-- gogoga-image: {"row":2} -->

![[e.png|right]]`);
  const r = uniform(src, { align: "center", defAlign: "left" });
  assert.equal(J(r.lines), `![[a.png]]
![[b.png]]
<!-- gogoga-image: {"a":"center","row":2} -->

![[c.png]]

![[d.png]]

<!-- gogoga-image: {"a":"center","row":2} -->

![[e.png]]
<!-- gogoga-image: {"a":"center"} -->`);
});

test("只改选中范围里的图；已经一样的不算改动", () => {
  const src = L(`![[a.png|300]]
![[b.png|100]]
![[c.png|100]]`);
  const r = uniform(src, { size: { mode: "width", value: 300 }, defAlign: "left", range: { from: 0, to: 1 } });
  assert.equal(J(r.lines), `![[a.png|300]]
![[b.png|300]]
![[c.png|100]]`);
  assert.equal(r.changed, 1);
  assert.equal(r.total, 2);
});

test("代码块里的图不动", () => {
  const src = L("```\n![[a.png]]\n```\n![[b.png]]");
  const r = uniform(src, { size: { mode: "width", value: 300 }, defAlign: "left" });
  assert.equal(J(r.lines), "```\n![[a.png]]\n```\n![[b.png|300]]");
});
