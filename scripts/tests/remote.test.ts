import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeDataUrl, findOrigin, findRemote, localAlias, mentions, nameFromUrl, remoteLink, sniffExt } from "../../src/core/remote";

test("找网络图片：http、尖括号、标题、data:image；本地和代码里的不算", () => {
  const s = [
    "![图](https://a.com/x.png)",
    '![](<https://a.com/有 空格.jpg> "标题")',
    "![本地](assets/a.png) ![[b.png]]",
    "`![行内](https://a.com/code.png)`",
    "```\n![块](https://a.com/fence.png)\n```",
    "![d](data:image/png;base64,iVBORw0KGgo=)",
    "[![嵌套](http://b.com/n.gif)](https://link)",
  ].join("\n");
  const urls = findRemote(s).map((r) => r.url);
  assert.deepEqual(urls, ["https://a.com/x.png", "https://a.com/有 空格.jpg", "data:image/png;base64,iVBORw0KGgo=", "http://b.com/n.gif"]);
  const r = findRemote(s)[0];
  assert.equal(s.slice(r.from, r.to), "![图](https://a.com/x.png)");
  assert.equal(r.alt, "图");
});

test("地址里带括号：成对的括号算地址（SVG data URI 的 rgb(…)、url(#…)），不在第一个右括号截断", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" style="color:rgb(1,2,3)" viewBox="0 0 400 160"><rect fill="url(#g)" transform="translate(10, 20)"/></svg>';
  const url = "data:image/svg+xml," + encodeURIComponent(svg);
  assert.ok(url.includes("(") && url.includes(")"));
  const md = `前面 ![](${url}) 后面 ![b](https://a.com/x_(1).png "t") 结尾`;
  const rs = findRemote(md);
  assert.deepEqual(rs.map((r) => r.url), [url, "https://a.com/x_(1).png"]);
  assert.equal(md.slice(rs[0].from, rs[0].to), `![](${url})`);
  assert.equal(new TextDecoder().decode(decodeDataUrl(rs[0].url)!), svg);
  assert.equal(md.slice(rs[1].from, rs[1].to), '![b](https://a.com/x_(1).png "t")');
});

test("地址里转义的括号去掉反斜杠；括号不成对的不是链接", () => {
  assert.deepEqual(findRemote("![](https://a.com/a\\(b.png)").map((r) => r.url), ["https://a.com/a(b.png"]);
  assert.deepEqual(findRemote("![](https://a.com/a(b.png)").map((r) => r.url), []);
  assert.deepEqual(findRemote("![](https://a.com/1.png)(注)").map((r) => r.url), ["https://a.com/1.png"]);
  assert.deepEqual(findRemote("![](<https://a.com/a(b.png>)").map((r) => r.url), ["https://a.com/a(b.png"]);
});

test("只找范围里的", () => {
  const s = "![a](https://a/1.png)\n![b](https://a/2.png)";
  assert.deepEqual(findRemote(s, 22).map((r) => r.url), ["https://a/2.png"]);
});

test("认图片格式", () => {
  const b = (...x: number[]) => new Uint8Array([...x, ...new Array(16).fill(0)]);
  assert.equal(sniffExt(b(0x89, 0x50, 0x4e, 0x47)), "png");
  assert.equal(sniffExt(b(0xff, 0xd8, 0xff)), "jpg");
  assert.equal(sniffExt(b(0x47, 0x49, 0x46, 0x38)), "gif");
  assert.equal(sniffExt(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0])), "webp");
  assert.equal(sniffExt(new TextEncoder().encode('<?xml version="1.0"?>\n<svg xmlns="">')), "svg");
  assert.equal(sniffExt(new TextEncoder().encode("<!doctype html><html><body>404</body>")), null);
});

test("地址取名", () => {
  assert.equal(nameFromUrl("https://a.com/img/%E6%B5%B7%E8%BE%B9.png?x=1#y"), "海边");
  assert.equal(nameFromUrl("https://a.com/"), "image");
  assert.equal(nameFromUrl("data:image/png;base64,xx"), "image");
});

test("data URL 解码", () => {
  assert.deepEqual([...decodeDataUrl("data:image/png;base64,AAEC")!], [0, 1, 2]);
  assert.equal(new TextDecoder().decode(decodeDataUrl("data:image/svg+xml,%3Csvg%3E")!), "<svg>");
  assert.equal(decodeDataUrl("data:text/plain,hi"), null);
});

test("别名：替代文字和宽度带过去", () => {
  assert.equal(localAlias(""), undefined);
  assert.equal(localAlias("说明"), "说明");
  assert.equal(localAlias("300"), "300");
  assert.equal(localAlias("说明|300"), "说明|300");
  assert.equal(localAlias("|200x100"), "200x100");
  assert.equal(localAlias("版本2"), "版本2");
  assert.equal(localAlias("a [b] | c"), "a b c");
});

test("原文提到文件：文件名、编码后的、路径", () => {
  assert.ok(mentions('{"file":"assets/海边 1.png"}', "assets/海边 1.png"));
  assert.ok(mentions("<img src='海边%201.png'>", "assets/海边 1.png"));
  assert.ok(!mentions("海边 2.png", "assets/海边 1.png"));
});

test("找原网址：文件在按路径；删了按链接文字（路径或只写文件名，重名不猜）", () => {
  const o = { "assets/a.png": "https://x/a.png", "notes/img/b.jpg": "https://x/b.jpg", "p/c.png": "https://x/c1", "q/c.png": "https://x/c2" };
  assert.equal(findOrigin(o, "whatever", "assets/a.png"), "https://x/a.png");
  assert.equal(findOrigin(o, "a.png", "other/a.png"), undefined);
  assert.equal(findOrigin(o, "b.jpg", null), "https://x/b.jpg");
  assert.equal(findOrigin(o, "img/b.jpg", null), "https://x/b.jpg");
  assert.equal(findOrigin(o, "notes/img/b.jpg", null), "https://x/b.jpg");
  assert.equal(findOrigin(o, "c.png", null), undefined);
  assert.equal(findOrigin(o, "p/c.png", null), "https://x/c1");
  assert.equal(findOrigin(o, "mb.jpg", null), undefined);
});

test("换回网络链接：替代文字、宽高保留，地址有空格加尖括号", () => {
  assert.equal(remoteLink("说明", "120", "https://a.com/x.png"), "![说明|120](https://a.com/x.png)");
  assert.equal(remoteLink("", "", "https://a.com/x.png"), "![](https://a.com/x.png)");
  assert.equal(remoteLink("", "300x200", "https://a.com/有 空格.png"), "![300x200](<https://a.com/有 空格.png>)");
});
