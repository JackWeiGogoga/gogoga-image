import { test } from "node:test";
import assert from "node:assert/strict";
import { hitTest, parseAnnot, translate, type Shape } from "../../src/core/shapes";

const shapes: Shape[] = [
  { t: "rect", x: 10, y: 10, w: 100, h: 50, c: "#f00", lw: 4 },
  { t: "arrow", a: { x: 0, y: 200 }, b: { x: 100, y: 200 }, c: "#f00", lw: 4 },
  { t: "pen", pts: [{ x: 300, y: 300 }, { x: 320, y: 310 }], c: "#f00", lw: 4 },
  { t: "mosaic", x: 400, y: 0, w: 50, h: 50, cell: 8 },
];

test("点中：矩形只认边框，箭头、画笔认线，马赛克认整块", () => {
  assert.equal(hitTest(shapes, { x: 10, y: 30 }, 3), 0);
  assert.equal(hitTest(shapes, { x: 60, y: 35 }, 3), -1);
  assert.equal(hitTest(shapes, { x: 50, y: 203 }, 3), 1);
  assert.equal(hitTest(shapes, { x: 310, y: 305 }, 3), 2);
  assert.equal(hitTest(shapes, { x: 420, y: 20 }, 3), 3);
});

test("挪动", () => {
  assert.deepEqual(translate(shapes[1], 5, -5), { t: "arrow", a: { x: 5, y: 195 }, b: { x: 105, y: 195 }, c: "#f00", lw: 4 });
});

test("元数据坏了当没有", () => {
  assert.equal(parseAnnot("{"), null);
  assert.equal(parseAnnot('{"v":2}'), null);
  assert.ok(parseAnnot('{"v":1,"src":"a.png","w":1,"h":1,"shapes":[]}'));
});
