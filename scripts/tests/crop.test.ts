import { test } from "node:test";
import assert from "node:assert/strict";
import { fitRatio, flipRectH, moveRect, resizeRect, rotateRectCCW, rotateRectCW } from "../../src/core/crop";

test("顺时针转再逆时针转回原样", () => {
  const r = { x: 10, y: 20, w: 30, h: 40 };
  const cw = rotateRectCW(r, 200, 100);
  assert.deepEqual(cw, { x: 40, y: 10, w: 40, h: 30 });
  assert.deepEqual(rotateRectCCW(cw, 100, 200), r);
});

test("水平翻转", () => {
  assert.deepEqual(flipRectH({ x: 10, y: 0, w: 30, h: 5 }, 100), { x: 60, y: 0, w: 30, h: 5 });
});

test("按比例取最大居中框", () => {
  assert.deepEqual(fitRatio(800, 500, 1), { x: 150, y: 0, w: 500, h: 500 });
  assert.deepEqual(fitRatio(800, 500, 16 / 9), { x: 0, y: 25, w: 800, h: 450 });
});

test("拖角锁比例；不出图", () => {
  const r = { x: 100, y: 100, w: 200, h: 200 };
  const a = resizeRect(r, "se", 50, 10, 800, 500, 1);
  assert.equal(a.w, a.h);
  assert.equal(a.w, 250);
  const b = resizeRect(r, "se", 900, 900, 800, 500, 1);
  assert.ok(b.x + b.w <= 800 && b.y + b.h <= 500 && Math.abs(b.w - b.h) < 1e-9, JSON.stringify(b));
  const c = resizeRect(r, "e", 40, 0, 800, 500, null);
  assert.deepEqual(c, { x: 100, y: 100, w: 240, h: 200 });
  assert.deepEqual(moveRect(r, 1000, -1000, 800, 500), { x: 600, y: 0, w: 200, h: 200 });
});
