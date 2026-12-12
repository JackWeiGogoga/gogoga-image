/** 笔记原文里找链接（补 Obsidian 索引漏掉的，比如引用块里 > 后面直接跟 Tab 的那行） */
import assert from "node:assert/strict";
import test from "node:test";
import { findLinks } from "../../src/core/relink";

const got = (t: string) => findLinks(t).map((l) => l.original);

test("各种写法都找到，位置对得上", () => {
  const t = "> [!info]\n>\t![[Pasted image 1.png]]\n> \t![[b.png|300]]\n![x](a%20b.png)\n[[笔记]] [文字](c.png) ![](d (1).png)";
  assert.deepEqual(got(t), ["![[Pasted image 1.png]]", "![[b.png|300]]", "![x](a%20b.png)", "[[笔记]]", "[文字](c.png)", "![](d (1).png)"]);
  for (const l of findLinks(t)) assert.equal(t.slice(l.start, l.end), l.original);
});

test("代码块、行内代码里的不算", () => {
  const t = "```\n![[a.png]]\n```\n`![[b.png]]` 正文 ![[c.png]]\n> ```\n> ![[d.png]]\n> ```\n~~~md\n![](e.png)\n~~~\n![[f.png]]";
  assert.deepEqual(got(t), ["![[c.png]]", "![[f.png]]"]);
});

test("没闭合的代码块：后面都不算", () => {
  assert.deepEqual(got("![[a.png]]\n```\n![[b.png]]"), ["![[a.png]]"]);
});
