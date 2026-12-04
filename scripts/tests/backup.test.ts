import { test } from "node:test";
import assert from "node:assert/strict";
import { expired } from "../../src/core/backup-policy";

const D = 86400000;
const e = (path: string, daysAgo: number, mb: number) => ({ path, file: path + ".bak", at: 100 * D - daysAgo * D, size: mb * 1024 * 1024 });

test("超过 30 天的删掉，30 天内的留着", () => {
  const es = [e("a.png", 31, 1), e("b.png", 29, 1)];
  assert.deepEqual(expired(es, 100 * D, () => true).map((x) => x.path), ["a.png"]);
});

test("图已经不在库里：备份删掉", () => {
  const es = [e("a.png", 1, 1), e("gone.png", 1, 1)];
  assert.deepEqual(expired(es, 100 * D, (p) => p !== "gone.png").map((x) => x.path), ["gone.png"]);
});

test("超过总量：从最旧的删起，删到不超为止", () => {
  const es = [e("new.png", 1, 100), e("old.png", 10, 100), e("mid.png", 5, 50)];
  assert.deepEqual(expired(es, 100 * D, () => true).map((x) => x.path), ["old.png"]);
});

test("没超就一个都不删", () => {
  assert.deepEqual(expired([e("a.png", 0, 10)], 100 * D, () => true), []);
});
