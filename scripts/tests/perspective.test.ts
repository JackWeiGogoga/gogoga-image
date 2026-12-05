import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultQuad, homography, mapPoint, outputSize, validQuad, warp, type Quad } from "../../src/core/perspective";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test("单应矩阵：矩形四角正好映到四个点", () => {
  const q: Quad = [{ x: 10, y: 20 }, { x: 210, y: 5 }, { x: 230, y: 190 }, { x: 0, y: 160 }];
  const H = homography(100, 80, q)!;
  const corners = [[0, 0], [100, 0], [100, 80], [0, 80]];
  corners.forEach(([x, y], i) => {
    const p = mapPoint(H, x, y);
    near(p.x, q[i].x, 1e-6);
    near(p.y, q[i].y, 1e-6);
  });
});

test("输出尺寸：上下边平均做宽、左右边平均做高", () => {
  assert.deepEqual(outputSize([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }]), { w: 100, h: 50 });
  assert.deepEqual(outputSize([{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 100, y: 50 }, { x: 20, y: 50 }]), { w: 100, h: 54 });
});

test("四个点合不合法：凹的、交叉的、太小的不行", () => {
  assert.ok(validQuad(defaultQuad(400, 300)));
  assert.ok(!validQuad([{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 0 }, { x: 0, y: 100 }]), "交叉");
  assert.ok(!validQuad([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }]), "逆时针");
  assert.ok(!validQuad([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }]), "太小");
  assert.ok(!validQuad([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 100 }]), "凹");
});

test("拉正：四个点就是整张图时原样输出；只取左上一块时拿到那块的颜色", () => {
  const sw = 4, sh = 4;
  const src = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const o = (y * sw + x) * 4;
    src[o] = x < 2 ? 255 : 0; // 左半红
    src[o + 2] = x < 2 ? 0 : 255; // 右半蓝
    src[o + 3] = 255;
  }
  const full: Quad = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
  const same = warp(src, sw, sh, full, 4, 4);
  assert.deepEqual(Array.from(same), Array.from(src));
  const left: Quad = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 4 }, { x: 0, y: 4 }];
  const out = warp(src, sw, sh, left, 2, 4);
  for (let i = 0; i < out.length; i += 4) {
    assert.equal(out[i], 255);
    assert.equal(out[i + 2], 0);
  }
});
