import { test } from "node:test";
import assert from "node:assert/strict";
import { canProcess, fitLimit, legacyQuality, legacyTarget, plan, recolorPixels, type ConvertOpts } from "../../src/core/convert";

const O = (p: Partial<ConvertOpts> = {}): ConvertOpts => ({ target: "off", quality: 85, lossy: false, limit: { mode: "off", px: 0 }, ...p });

test("尺寸上限：按长边 / 宽 / 高，只缩不放", () => {
  assert.deepEqual(fitLimit(4000, 3000, { mode: "long", px: 2000 }), { w: 2000, h: 1500 });
  assert.deepEqual(fitLimit(3000, 4000, { mode: "long", px: 2000 }), { w: 1500, h: 2000 });
  assert.deepEqual(fitLimit(4000, 3000, { mode: "width", px: 1000 }), { w: 1000, h: 750 });
  assert.deepEqual(fitLimit(4000, 3000, { mode: "height", px: 1000 }), { w: 1333, h: 1000 });
  assert.deepEqual(fitLimit(800, 600, { mode: "long", px: 2000 }), { w: 800, h: 600 }, "小图不放大");
  assert.deepEqual(fitLimit(800, 600, { mode: "off", px: 100 }), { w: 800, h: 600 });
  assert.deepEqual(fitLimit(800, 600, { mode: "long", px: 0 }), { w: 800, h: 600 }, "0 当不限");
  assert.deepEqual(fitLimit(10000, 1, { mode: "long", px: 100 }), { w: 100, h: 1 }, "至少 1 像素");
});

test("转不转：PNG、BMP 按设置；JPG、WebP 要勾上才转；GIF、SVG 不碰", () => {
  assert.deepEqual(plan("png", 10, 10, O({ target: "webp" })), { to: "webp", size: null });
  assert.deepEqual(plan("bmp", 10, 10, O({ target: "jpeg" })), { to: "jpg", size: null });
  assert.deepEqual(plan("png", 10, 10, O({ target: "png" })), { to: null, size: null }, "目标和原来一样不转");
  assert.deepEqual(plan("png", 10, 10, O()), { to: null, size: null });
  assert.deepEqual(plan("jpg", 10, 10, O({ target: "webp" })), { to: null, size: null }, "JPG 默认不再压");
  assert.deepEqual(plan("jpeg", 10, 10, O({ target: "webp", lossy: true })), { to: "webp", size: null });
  assert.deepEqual(plan("webp", 10, 10, O({ target: "jpeg", lossy: true })), { to: "jpg", size: null });
  assert.deepEqual(plan("png", 10, 10, O({ target: "png", lossy: true })), { to: null, size: null });
  assert.deepEqual(plan("gif", 4000, 4000, O({ target: "webp", limit: { mode: "long", px: 100 } })), { to: null, size: null }, "动图不碰");
  assert.deepEqual(plan("svg", 4000, 4000, O({ target: "webp" })), { to: null, size: null });
});

test("HEIC、TIFF：Obsidian 显示不了，一定转；没选目标时照片转 JPEG、TIFF 转 PNG", () => {
  assert.equal(plan("heic", 10, 10, O()).to, "jpg");
  assert.equal(plan("HEIF", 10, 10, O()).to, "jpg");
  assert.equal(plan("tif", 10, 10, O()).to, "png");
  assert.equal(plan("tiff", 10, 10, O()).to, "png");
  assert.equal(plan("heic", 10, 10, O({ target: "webp" })).to, "webp");
  assert.equal(plan("tif", 10, 10, O({ target: "jpeg" })).to, "jpg");
  assert.ok(canProcess("heic") && canProcess("tif") && canProcess("jpg") && !canProcess("gif") && !canProcess("svg"));
});

test("缩小：超过上限的图要缩，格式不变也算要处理", () => {
  assert.deepEqual(plan("jpg", 4000, 3000, O({ limit: { mode: "long", px: 2000 } })), { to: null, size: { w: 2000, h: 1500 } });
  assert.deepEqual(plan("png", 4000, 3000, O({ target: "webp", limit: { mode: "width", px: 1000 } })), { to: "webp", size: { w: 1000, h: 750 } });
  assert.deepEqual(plan("png", 400, 300, O({ limit: { mode: "width", px: 1000 } })), { to: null, size: null });
});

test("旧设置迁移：三档质量换成数值，压缩格式沿用", () => {
  assert.equal(legacyQuality("high"), 92);
  assert.equal(legacyQuality("medium"), 80);
  assert.equal(legacyQuality("low"), 60);
  assert.equal(legacyQuality(75), 75);
  assert.equal(legacyQuality(undefined), 92);
  assert.equal(legacyTarget("webp"), "webp");
  assert.equal(legacyTarget("jpeg"), "jpeg");
  assert.equal(legacyTarget("off"), "off");
  assert.equal(legacyTarget(undefined), "off");
});

test("改颜色：转灰度按亮度、反色，透明度不动（B 站 鸢鸢本本 2026-12-12）", () => {
  const px = new Uint8ClampedArray([255, 0, 0, 255, 10, 20, 30, 128, 255, 255, 255, 0]);
  recolorPixels(px, "gray");
  assert.deepEqual([...px], [76, 76, 76, 255, 18, 18, 18, 128, 255, 255, 255, 0]);
  const iv = new Uint8ClampedArray([0, 0, 0, 255, 200, 100, 50, 7]);
  recolorPixels(iv, "invert");
  assert.deepEqual([...iv], [255, 255, 255, 255, 55, 155, 205, 7]);
  const off = new Uint8ClampedArray([1, 2, 3, 4]);
  recolorPixels(off, "off");
  assert.deepEqual([...off], [1, 2, 3, 4]);
});
