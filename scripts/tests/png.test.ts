import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { crc32, readPngText, writePngText } from "../../src/core/png-meta";

function chunk(type: string, data: Uint8Array): Buffer {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0);
  b.write(type, 4, "ascii");
  Buffer.from(data).copy(b, 8);
  b.writeUInt32BE(crc32(b, 4, 8 + data.length), 8 + data.length);
  return b;
}
function tinyPng(): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 255, 0, 0]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())]);
}

test("crc32 已知值", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("写入中文 iTXt 再读出；重复写只留一份；其他块不动", () => {
  const p = tinyPng();
  const a = writePngText(p, "gogoga-image", '{"cap":"图一"}');
  assert.equal(readPngText(a, "gogoga-image"), '{"cap":"图一"}');
  const b = writePngText(a, "gogoga-image", "二");
  assert.equal(readPngText(b, "gogoga-image"), "二");
  // 多出来的只有一个 iTXt：12 字节头尾 + 关键字 + 5 字节 + 正文
  assert.equal(b.length - p.length, 12 + "gogoga-image".length + 5 + new TextEncoder().encode("二").length);
  assert.equal(readPngText(p, "gogoga-image"), null);
  // 结尾还是 IEND
  assert.equal(Buffer.from(b.subarray(b.length - 8, b.length - 4)).toString("ascii"), "IEND");
});

test("不是 PNG：原样返回", () => {
  const j = new Uint8Array([0xff, 0xd8, 0xff, 0, 1, 2, 3, 4, 5, 6]);
  assert.equal(writePngText(j, "k", "v"), j);
  assert.equal(readPngText(j, "k"), null);
});
