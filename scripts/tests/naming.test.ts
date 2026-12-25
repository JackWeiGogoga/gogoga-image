import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { findSame, hasInput, md5, noteTitle, pickName, renderName, sanitize } from "../../src/core/naming";
import { matchesTemplate, renderFolder, resolveAttachmentFolder } from "../../src/core/naming";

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

test("批量改名：名字已经按模板起的算符合（跳过），别的不算", () => {
  const T = "{笔记名}-{日期}-{序号}";
  assert.equal(matchesTemplate(T, "周报-20261203-01", "周报"), true);
  assert.equal(matchesTemplate(T, "周报-20261203-123", "周报"), true);
  assert.equal(matchesTemplate(T, "Pasted image 20261203090507", "周报"), false);
  assert.equal(matchesTemplate(T, "月报-20261203-01", "周报"), false, "笔记名不对（别的笔记粘的）");
  assert.equal(matchesTemplate(T, "周报-2026123-01", "周报"), false);
  assert.equal(matchesTemplate("", "周报-20261203-01", "周报"), true, "空模板用默认的");
  // 笔记名里有正则符号、非法字符
  assert.equal(matchesTemplate(T, "a+b (1)-20261203-01", "a+b (1)"), true);
  assert.equal(matchesTemplate(T, "a-b-20261203-01", "a:b"), true);
  assert.equal(matchesTemplate(T, "x-20261203-01", "a.b"), false);
  // 没有序号的模板：重名加的 -2 也算
  assert.equal(matchesTemplate("{笔记名}", "周报", "周报"), true);
  assert.equal(matchesTemplate("{笔记名}", "周报-3", "周报"), true);
  assert.equal(matchesTemplate("{笔记名}", "周报x", "周报"), false);
  assert.equal(matchesTemplate("{note}_{time}_{md5:8}", "n_090507_0a1b2c3d", "n"), true);
  assert.equal(matchesTemplate("{note}_{time}_{md5:8}", "n_090507_0a1b2c3", "n"), false);
  assert.equal(matchesTemplate("图-{原名}", "图-随便什么", "n"), true);
  // 和 renderName 一致：按模板起出来的名字一定符合
  for (const tpl of [T, "{笔记名}", "{date}_{seq}", "  .{笔记名}--{序号}. ", "{note}#{seq}"]) {
    for (const note of ["周报", "a:b", "a--b", "x.y"]) {
      const n = renderName(tpl, { note, date: D, orig: "image" }, 7);
      assert.equal(matchesTemplate(tpl, n, note), true, `${tpl} / ${note} → ${n}`);
    }
  }
});

test("{随机数}：默认 6 位小写字母数字，可指定位数，每次不同；批量改名认得出", () => {
  const v = { note: "海边", date: D, orig: "image" };
  const a = renderName("{笔记名}-{随机数}", v, 1);
  assert.match(a, /^海边-[0-9a-z]{6}$/);
  assert.match(renderName("{random:10}", v, 1), /^[0-9a-z]{10}$/);
  assert.match(renderName("{随机:4}", v, 1), /^[0-9a-z]{4}$/);
  const many = new Set(Array.from({ length: 50 }, () => renderName("{随机数}", v, 1)));
  assert.ok(many.size >= 49);
  assert.ok(matchesTemplate("{笔记名}-{随机数}", a, "海边"));
  assert.ok(!matchesTemplate("{笔记名}-{随机数}", "海边-abc", "海边"));
  assert.ok(matchesTemplate("{random:10}", renderName("{random:10}", v, 1), "x"));
  // 没有 {序号}：重名先试原样，随机数重名的机会很小
  assert.match(pickName("{随机数}", v, () => false), /^[0-9a-z]{6}$/);
});

test("{笔记名:20}、{原名:n} 只取前几个字（B 站反馈：笔记名太长）", () => {
  const note = "一篇标题特别特别长的读书笔记：关于图片插件的使用体验和一些想法";
  const v = { note, date: D, orig: "Screenshot 2026-12-09 at 10.48.33" };
  const n = renderName("{笔记名:20}-{日期}-{序号}", v, 1);
  assert.equal(n, "一篇标题特别特别长的读书笔记：关于图片插-20261203-01");
  assert.equal(Array.from(n.split("-")[0]).length, 20);
  // 短的不动；英文别名一样
  assert.equal(renderName("{note:20}", { ...v, note: "短" }, 1), "短");
  // 截断处是空白、连字符就去掉
  assert.equal(renderName("{原名:11}", v, 1), "Screenshot");
  // emoji 算一个字
  assert.equal(renderName("{笔记名:3}", { ...v, note: "🍎🍌🍇🍉" }, 1), "🍎🍌🍇");
  // 批量改名认得出截过的名字
  assert.ok(matchesTemplate("{笔记名:20}-{日期}-{序号}", n, note));
  assert.ok(!matchesTemplate("{笔记名:20}-{日期}-{序号}", `${note}-20261209-01`, note));
  assert.ok(matchesTemplate("{原名:5}-{序号}", "Scree-01", "x"));
  // 保存文件夹模板里也能用
  assert.equal(renderFolder("assets/{笔记名:4}", { note, noteFolder: "", date: D }), "assets/一篇标题");
});

test("日期自定义格式：{日期:格式}、{date:格式}、整个就是格式（微信群反馈）", () => {
  const t = new Date(2026, 11, 3, 21, 5, 7, 486);
  const v = { note: "海边", date: t, orig: "image" };
  assert.equal(renderName("image-{YYYYMMDDHHmmssSS}", v, 1), "image-2026120321050748");
  assert.equal(renderName("image-{日期:YYYYMMDDHHmmssSSS}", v, 1), "image-20261203210507486");
  assert.equal(renderName("{date:YY-M-D_h.mm A}", v, 1), "26-12-3_9.05 PM");
  // [文字] 原样；冒号这类文件名不能有的字符换成 -
  assert.equal(renderName("{日期:YYYY[年]MM[月]}-{日期:HH:mm}", v, 1), "2026年12月-21-05");
  // 原来的写法不变；数字参数照旧不算格式
  assert.equal(renderName("{日期}{时间}", v, 1), "20261203210507");
  assert.equal(renderName("{日期:8}", v, 1), "20261203");
  // 全是单字母记号、或者根本不是记号的，照旧原样留下
  assert.equal(renderName("{Hash}-{序号}", v, 2), "{Hash}-02");
  assert.equal(renderName("{笔记名:abc}", v, 1), "{笔记名-abc}");
  // 批量改名认得出
  assert.ok(matchesTemplate("image-{YYYYMMDDHHmmssSS}", "image-2026120321050748", "x"));
  assert.ok(matchesTemplate("image-{YYYYMMDDHHmmssSS}", "image-2026120321050748-2", "x"));
  assert.ok(!matchesTemplate("image-{YYYYMMDDHHmmssSS}", "image-20261203210507", "x"));
  assert.ok(matchesTemplate("{日期:YYYY[年]MM[月]}-{日期:HH:mm}", "2026年12月-21-05", "x"));
  assert.ok(matchesTemplate("{date:h A}", "9 PM", "x"));
  // 保存文件夹模板里也能用
  assert.equal(renderFolder("assets/{日期:YYYY-MM}/{DD}", { note: "n", noteFolder: "", date: t }), "assets/2026-12/03");
  assert.equal(renderFolder("assets/{YYYY}/{MM}", { note: "n", noteFolder: "", date: t }), "assets/2026/12");
});

test("{输入}：填了就放进去，没填连同多出来的分隔符去掉（#9）", () => {
  const v = (input?: string) => ({ note: "n", date: D, orig: "image", input });
  assert.equal(renderName("{YYYY-MM-DD HH_mm }{prompt}", v("海边日落"), 1), "2026-12-03 09_05 海边日落");
  assert.equal(renderName("{YYYY-MM-DD HH_mm }{prompt}", v(""), 1), "2026-12-03 09_05");
  assert.equal(renderName("{日期}-{输入}-{序号}", v("a"), 2), "20261203-a-02");
  assert.equal(renderName("{日期}-{输入}-{序号}", v(""), 2), "20261203-02");
  assert.equal(renderName("{输入}-{日期}", v(undefined), 1), "20261203");
  assert.equal(renderName("{日期} {input}", v("  x y  "), 1), "20261203 x y");
  assert.equal(renderName("{输入:3}", v("一二三四五"), 1), "一二三");
  assert.equal(renderName("{输入}", v("a/b"), 1), "a-b");
  assert.equal(renderName("{输入}", v(""), 1), "image");
  assert.equal(hasInput("{日期}{prompt}"), true);
  assert.equal(hasInput("{输入:10}"), true);
  assert.equal(hasInput("{笔记名}-{日期}"), false);
});

test("{输入}：批量改名认名字时填没填都算符合", () => {
  assert.equal(matchesTemplate("{日期}-{输入}-{序号}", "20261203-海边-02", "n"), true);
  assert.equal(matchesTemplate("{日期}-{输入}-{序号}", "20261203-02", "n"), true);
  assert.equal(matchesTemplate("{日期} {prompt}", "20261203", "n"), true);
  assert.equal(matchesTemplate("{日期} {prompt}", "20261203 日落", "n"), true);
  assert.equal(matchesTemplate("{日期}-{输入}-{序号}", "image", "n"), false);
});

import { folderForNote, renameForNote } from "../../src/core/naming";

test("笔记改名：按模板起的图片名只换笔记名那段", () => {
  const T = "{笔记名}-{日期}-{序号}";
  assert.equal(renameForNote(T, "周报-20261203-01", "周报", "月报"), "月报-20261203-01");
  assert.equal(renameForNote(T, "周报-20261203-12", "周报", "第 3 周 周报"), "第 3 周 周报-20261203-12");
  // 对不上（手动起的名字、别的笔记的、不同模板）不改
  assert.equal(renameForNote(T, "截图", "周报", "月报"), null);
  assert.equal(renameForNote(T, "日报-20261203-01", "周报", "月报"), null);
  assert.equal(renameForNote(T, "周报-封面", "周报", "月报"), null);
  // 没有 {笔记名} 的模板、名字没变：不改
  assert.equal(renameForNote("{日期}-{序号}", "20261203-01", "周报", "月报"), null);
  assert.equal(renameForNote(T, "周报-20261203-01", "周报", "周报"), null);
  // 没有 {序号} 时重名加的 -2 也认
  assert.equal(renameForNote("{笔记名}-{原名}", "周报-image-2", "周报", "月报"), "月报-image-2");
  // 截断的笔记名、笔记名里有文件名不能用的字符
  assert.equal(renameForNote("{笔记名:4}-{日期}", "一二三四-20261203", "一二三四五六", "甲乙丙丁戊"), "甲乙丙丁-20261203");
  assert.equal(renameForNote(T, "A-B-20261203-01", "A:B", "C"), "C-20261203-01");
  // 笔记名出现两次
  assert.equal(renameForNote("{笔记名}/{笔记名}-{序号}".replace("/", "_"), "周报_周报-01", "周报", "月报"), "月报_月报-01");
  // 自定义日期格式、输入
  assert.equal(renameForNote("{笔记名} {YYYY-MM-DD HH_mm}", "周报 2026-12-03 09_05", "周报", "月报"), "月报 2026-12-03 09_05");
  assert.equal(renameForNote("{笔记名}-{输入}-{序号}", "周报-封面图-01", "周报", "月报"), "月报-封面图-01");
  assert.equal(renameForNote("{笔记名}-{输入}-{序号}", "周报-01", "周报", "月报"), "月报-01");
});

test("笔记改名、挪动：附件文件夹跟着走", () => {
  const o = { note: "周报", noteFolder: "工作/2026" };
  // 相对笔记文件夹、带笔记名
  assert.equal(folderForNote("./assets/{笔记名}", "工作/2026/assets/周报", o, { note: "月报", noteFolder: "工作/2026" }), "工作/2026/assets/月报");
  assert.equal(folderForNote("./assets/{笔记名}", "工作/2026/assets/周报", o, { note: "周报", noteFolder: "归档" }), "归档/assets/周报");
  // ./assets 只跟着挪文件夹；只改名不动
  assert.equal(folderForNote("./assets", "工作/2026/assets", o, { note: "月报", noteFolder: "工作/2026" }), null);
  assert.equal(folderForNote("./assets", "工作/2026/assets", o, { note: "周报", noteFolder: "归档" }), "归档/assets");
  assert.equal(folderForNote("./", "工作/2026", o, { note: "周报", noteFolder: "" }), "");
  // 固定文件夹：不动
  assert.equal(folderForNote("附件/{日期}", "附件/20261203", o, { note: "月报", noteFolder: "x" }), null);
  // 固定文件夹 + 笔记名，日期按原来的留着
  assert.equal(folderForNote("附件/{年}/{笔记名}", "附件/2025/周报", o, { note: "月报", noteFolder: "x" }), "附件/2025/月报");
  // {笔记文件夹} 整段、拍平成一段
  assert.equal(folderForNote("附件/{笔记文件夹}/{笔记名}", "附件/工作/2026/周报", o, { note: "周报", noteFolder: "归档" }), "附件/归档/周报");
  assert.equal(folderForNote("附件/{笔记文件夹}-图", "附件/工作-2026-图", o, { note: "周报", noteFolder: "生活" }), "附件/生活-图");
  // 根目录的笔记
  assert.equal(folderForNote("./assets/{笔记名}", "assets/周报", { note: "周报", noteFolder: "" }, { note: "周报", noteFolder: "甲" }), "甲/assets/周报");
  // 不在对应位置（别的笔记的文件夹、手动挪过的）：不动
  assert.equal(folderForNote("./assets/{笔记名}", "工作/2026/assets/日报", o, { note: "月报", noteFolder: "工作/2026" }), null);
  assert.equal(folderForNote("./assets/{笔记名}", "别处", o, { note: "月报", noteFolder: "工作/2026" }), null);
  assert.equal(folderForNote("", "工作/2026", o, { note: "月报", noteFolder: "x" }), null);
});

test("画板的 {笔记名}：去掉末尾的 .excalidraw", () => {
  assert.equal(noteTitle("流程图.excalidraw"), "流程图");
  assert.equal(noteTitle("流程图.v2.Excalidraw"), "流程图.v2");
  assert.equal(noteTitle("流程图"), "流程图");
  assert.equal(noteTitle("excalidraw"), "excalidraw");
  assert.equal(noteTitle(".excalidraw"), ".excalidraw");
  assert.equal(noteTitle("a.excalidraw 说明"), "a.excalidraw 说明");
});

test("无笔记时命名：空 {笔记名} 连同多余分隔符去掉，整体为空时回退原名或 image", async () => {
  const v = (orig = "image", input?: string) => ({ note: "", date: D, orig, input });
  assert.equal(renderName("{笔记名}-{日期}-{序号}", v(), 1), "20261203-01");
  assert.equal(renderName("{日期}-{note}-{序号}", v(), 2), "20261203-02");
  assert.equal(renderName("{日期}-{笔记名}", v(), 1), "20261203");
  assert.equal(renderName("{笔记名:20}_{日期}_{序号}", v(), 3), "20261203_03");
  assert.equal(renderName("{笔记名}-{笔记名}", v("photo"), 1), "photo");
  assert.equal(renderName("{笔记名}-{笔记名}", v(""), 1), "image");
  assert.equal(renderName("图-{笔记名}-{笔记名}", v("photo"), 1), "图");
  assert.equal(renderName("{笔记名}-{输入}-{序号}", v("photo", ""), 4), "04");
  assert.equal(renderName("{笔记名}-{输入}-{序号}", v("photo", "海边"), 4), "海边-04");
  assert.equal(renderName("{输入}-{笔记名}-{序号}", v("photo", ""), 5), "05");
  assert.equal(renderName("{笔记名}", v("我的/照片:1"), 1), "我的-照片-1");
  assert.equal(renderName("{笔记名}", v(""), 1), "image");
  assert.equal(renderName("{笔记名}", v("image"), 1), "image");
  assert.equal(renderName("{笔记名} {日期}", { note: "   ", date: D, orig: "photo" }, 1), "20261203");
  // pickName / findSame 配合空 note
  const taken = new Set(["20261203-01"]);
  assert.equal(pickName("{笔记名}-{日期}-{序号}", v(), (b) => taken.has(b)), "20261203-02");
  const bytes = enc("same-bytes");
  const hash8 = md5(bytes).slice(0, 8);
  const existing = `20261203-${hash8}`;
  const found = await findSame("{笔记名}-{日期}-{md5:8}", { note: "", date: D, orig: "image", bytes }, (b) => (b === existing ? b : null), async () => true);
  assert.equal(found, existing);
});

test("无笔记时保存文件夹：空 {笔记名} / {笔记文件夹} 不留多余斜杠和分隔符", () => {
  const empty = { note: "", noteFolder: "", date: D };
  assert.equal(renderFolder("assets/{笔记名}", empty), "assets");
  assert.equal(renderFolder("assets/{笔记名}-{年}", empty), "assets/2026");
  assert.equal(renderFolder("assets/{年}-{笔记名}-{月}", empty), "assets/2026-12");
  assert.equal(renderFolder("assets/{笔记文件夹}-图", empty), "assets/图");
  assert.equal(renderFolder("./assets/{笔记名}", empty), "assets");
  assert.equal(renderFolder("./", empty), "");
  assert.equal(renderFolder("{笔记名}", empty), "");
  assert.equal(renderFolder("../{笔记名}/img", empty), "img");
  assert.equal(renderFolder("{笔记文件夹}/img/{年}/{月}", empty), "img/2026/12");
});

test("resolveAttachmentFolder：规范化 Obsidian attachmentFolderPath", () => {
  assert.equal(resolveAttachmentFolder(""), "");
  assert.equal(resolveAttachmentFolder("/"), "");
  assert.equal(resolveAttachmentFolder("."), "");
  assert.equal(resolveAttachmentFolder("./"), "");
  assert.equal(resolveAttachmentFolder("./assets"), "assets");
  assert.equal(resolveAttachmentFolder("./assets/img/"), "assets/img");
  assert.equal(resolveAttachmentFolder("attachments"), "attachments");
  assert.equal(resolveAttachmentFolder("/attachments/sub/"), "attachments/sub");
  assert.equal(resolveAttachmentFolder("../outside/img"), "outside/img");
  assert.equal(resolveAttachmentFolder("a\\b"), "a/b");
  assert.equal(resolveAttachmentFolder(undefined), "");
  assert.equal(resolveAttachmentFolder(null), "");
});
