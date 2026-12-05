import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { md5, pickName, renderName, sanitize } from "../../src/core/naming";
import { renderFolder } from "../../src/core/naming";

const D = new Date(2026, 11, 3, 9, 5, 7);
const enc = (s: string) => new TextEncoder().encode(s);

test("md5 和 node 的结果一致（含跨块长度）", () => {
  for (const s of ["", "a", "abc", "x".repeat(55), "x".repeat(56), "x".repeat(64), "中文图片".repeat(40)]) {
    assert.equal(md5(enc(s)), createHash("md5").update(s).digest("hex"), s.slice(0, 10));
  }
});

test("模板变量：中文、英文别名", () => {
  const v = { note: "海边", date: D, orig: "image", bytes: enc("abc") };
  assert.equal(renderName("{笔记名}-{日期}-{序号}", v, 3), "海边-20261203-03");
  assert.equal(renderName("{note}_{date}{time}_{name}", v, 1), "海边_20261203090507_image");
  assert.equal(renderName("{md5:8}", v, 1), "900150983cd24fb0d6963f7d28e17f72".slice(0, 8));
  assert.equal(renderName("{不认识}-{日期}", v, 1), "{不认识}-20261203");
});

test("文件名里的非法字符换掉", () => {
  assert.equal(sanitize("a/b:c?d#e|f"), "a-b-c-d-e-f");
  assert.equal(renderName("{笔记名}", { note: "  .周报 [1]. ", date: D, orig: "" }, 1), "周报 -1-");
});

test("序号从 01 找空位；没有序号时重名加 -2", () => {
  const v = { note: "n", date: D, orig: "image" };
  const taken = new Set(["n-20261203-01", "n-20261203-02"]);
  assert.equal(pickName("{笔记名}-{日期}-{序号}", v, (b) => taken.has(b)), "n-20261203-03");
  const t2 = new Set(["n", "n-2"]);
  assert.equal(pickName("{笔记名}", v, (b) => t2.has(b)), "n-3");
});

test("保存文件夹模板：变量、相对笔记文件夹、空模板跟着 Obsidian", () => {
  const v = { note: "周报", noteFolder: "工作/2026", date: new Date(2026, 11, 6, 9, 5, 0) };
  assert.equal(renderFolder("", v), null);
  assert.equal(renderFolder("  ", v), null);
  assert.equal(renderFolder("图片", v), "图片");
  assert.equal(renderFolder("图片/{年}/{月}", v), "图片/2026/12");
  assert.equal(renderFolder("assets/{笔记名}", v), "assets/周报");
  assert.equal(renderFolder("./assets", v), "工作/2026/assets");
  assert.equal(renderFolder("./", v), "工作/2026");
  assert.equal(renderFolder("{笔记文件夹}/img", v), "工作/2026/img");
  assert.equal(renderFolder("img/{date}", v), "img/20261206");
  assert.equal(renderFolder("../上面/{note}", v), "上面/周报", "不往上走出库");
  assert.equal(renderFolder("/图片/", v), "图片", "首尾斜杠去掉");
  assert.equal(renderFolder("a/{笔记名}", { ...v, note: "a:b?" }), "a/a-b-", "文件夹名里的非法字符换掉");
  assert.equal(renderFolder("./img", { ...v, noteFolder: "" }), "img", "库根目录下的笔记");
});
