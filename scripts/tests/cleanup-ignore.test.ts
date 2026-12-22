import { test } from "node:test";
import assert from "node:assert/strict";
import { addIgnored, deleteIgnored, normalizeIgnored, pruneIgnored, removeIgnored, renameIgnored } from "../../src/core/cleanup-ignore";

const paths = ["图/a.png", "图/子/b.pdf", "图2/c.png"];

test("忽略列表规范化、去重，跳过损坏数据", () => {
  assert.deepEqual(normalizeIgnored(null), []);
  assert.deepEqual(normalizeIgnored([null, 1, "", "/", " ", "../a", "./图//a.png", "/图\\a.png", "A.png", "a.png"]), ["图/a.png", "A.png", "a.png"]);
});

test("批量添加和取消只匹配选中的路径，保留原列表", () => {
  const added = addIgnored(paths, ["图/a.png", "d.mp3", "d.mp3"]);
  assert.deepEqual(added, [...paths, "d.mp3"]);
  assert.deepEqual(removeIgnored(added, ["图", "d.mp3", "没找到"]), paths);
  assert.equal(paths.length, 3);
});

test("单文件改名、移动、目标重复", () => {
  assert.deepEqual(renameIgnored(paths, paths[0], "图/new.png"), ["图/new.png", ...paths.slice(1)]);
  assert.deepEqual(renameIgnored(paths, paths[0], "a.png"), ["a.png", ...paths.slice(1)]);
  assert.deepEqual(renameIgnored(paths, paths[0], paths[2]), [paths[2], paths[1]]);
});

test("文件夹改名和删除只匹配完整路径段", () => {
  assert.deepEqual(renameIgnored(paths, "图/", "新/图"), ["新/图/a.png", "新/图/子/b.pdf", paths[2]]);
  assert.deepEqual(deleteIgnored(paths, "图"), [paths[2]]);
  assert.deepEqual(deleteIgnored(paths, paths[0]), paths.slice(1));
  assert.deepEqual(deleteIgnored(paths, ""), paths);
});

test("清理失效路径保留仍存在的文件", () => {
  assert.deepEqual(pruneIgnored(paths, new Set([paths[1], "new"])), [paths[1]]);
  assert.deepEqual(pruneIgnored(paths, new Set()), []);
});
