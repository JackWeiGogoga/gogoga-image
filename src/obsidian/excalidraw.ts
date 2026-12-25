/**
 * 和 Excalidraw 的「在 Excalidraw 中标注图片」「裁剪图片」共存（#7）。
 *
 * 这两条命令按光标所在行找图片，完成后把那一行换成画板的嵌入。我们接管图片后：
 * - 选中图片时光标被挪到块外面（keepCursorOut），命令找不到图 → 命令执行期间让 getCursor 返回选中那张图的行；
 * - 换成画板后，图片块的注释（对齐、题注、并排）还指着它，单图会露出注释、并排会散 → 拦下那一次 setLine，
 *   连同块一起改（core/ops replaceWithEmbed），一步撤销。
 * 同一行挨着的几张图（行内并排）Excalidraw 只认这一行的第一张，换的时候会把整行改掉，这种不接手，照它原来的样子。
 */

import { type App, type Editor, MarkdownView } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { expandInline, findBlocks, parseImgLine, toExpanded, toReal, collapseEdit } from "../core/blocks";
import { replaceWithEmbed } from "../core/ops";
import type { BlockPos, Selected } from "./live-preview";

const IDS = ["obsidian-excalidraw-plugin:annotate-image", "obsidian-excalidraw-plugin:crop-image"];
/** 标注要先选模板、等画板建好，等多久都算这一次 */
const WAIT = 10 * 60 * 1000;
const WRAPPED = Symbol("ggi-excalidraw");

type Check = (checking: boolean) => boolean | void;
interface Cmd {
  id: string;
  checkCallback?: Check;
  [WRAPPED]?: Check;
}
interface Commands {
  commands: Record<string, Cmd>;
  addCommand?: (cmd: Cmd, ...rest: unknown[]) => unknown;
  addPluginCommand?: (cmd: Cmd, ...rest: unknown[]) => unknown;
}

export interface ExcalidrawOpts {
  app: App;
  enabled: () => boolean;
  selected: (view: EditorView) => Selected | null;
  blocks: (view: EditorView) => BlockPos[];
}

function cmOf(editor: Editor): EditorView | undefined {
  return (editor as unknown as { cm?: EditorView }).cm;
}

function lines(view: EditorView): string[] {
  const out: string[] = [];
  for (let i = 1; i <= view.state.doc.lines; i++) out.push(view.state.doc.line(i).text);
  return out;
}

/** 这一行（原文行号）是不是单独一张、属于某个图片块的图 */
function aloneImgLine(real: string[], line: number): boolean {
  const ex = expandInline(real);
  if (ex.map.filter((r) => r === line).length !== 1) return false;
  const k = toExpanded(ex, line);
  return findBlocks(ex.lines).some((b) => !b.list && b.imgs.some((i) => i.line === k));
}

/** 命令要处理的图在原文第几行；fake = 光标不在那一行，要替它报 */
function target(o: ExcalidrawOpts, editor: Editor): { line: number; fake: boolean } | null {
  const view = cmOf(editor);
  if (!view) return null;
  const real = lines(view);
  const sel = o.selected(view);
  if (sel) {
    const p = o.blocks(view).find((b) => b.from === sel.from);
    const img = p?.block.imgs[sel.idx];
    if (!img) return null;
    const line = toReal(expandInline(real), img.line);
    return aloneImgLine(real, line) ? { line, fake: true } : null;
  }
  const line = editor.getCursor().line;
  return aloneImgLine(real, line) ? { line, fake: false } : null;
}

/** 等那一次 setLine：换成不是图片的嵌入时连块一起改 */
function intercept(editor: Editor, line: number): () => void {
  const own = Object.prototype.hasOwnProperty.call(editor, "setLine");
  const prev = (editor as unknown as { setLine: Editor["setLine"] }).setLine;
  let timer = 0;
  const restore = () => {
    window.clearTimeout(timer);
    if (editor.setLine !== mine) return;
    if (own) editor.setLine = prev;
    else delete (editor as unknown as { setLine?: unknown }).setLine;
  };
  const mine: Editor["setLine"] = function (this: Editor, n: number, text: string) {
    restore();
    const view = cmOf(editor);
    if (n !== line || !view || parseImgLine(text)) return prev.call(editor, n, text);
    const real = lines(view);
    const ex = expandInline(real);
    const k = toExpanded(ex, n);
    const b = findBlocks(ex.lines).find((x) => !x.list && x.imgs.some((i) => i.line === k));
    if (!b || ex.map.filter((r) => r === n).length !== 1) return prev.call(editor, n, text);
    const after = collapseEdit(real, ex, replaceWithEmbed(ex.lines, b.start, b.imgs.findIndex((i) => i.line === k), text));
    const a = real.join("\n");
    const z = after.join("\n");
    let i = 0;
    while (i < a.length && i < z.length && a[i] === z[i]) i++;
    let j = 0;
    while (j < a.length - i && j < z.length - i && a[a.length - 1 - j] === z[z.length - 1 - j]) j++;
    view.dispatch({ changes: { from: i, to: a.length - j, insert: z.slice(i, z.length - j) }, userEvent: "input.excalidraw" });
  };
  editor.setLine = mine;
  timer = window.setTimeout(restore, WAIT);
  return restore;
}

export function hookExcalidraw(o: ExcalidrawOpts): () => void {
  const cmds = (o.app as unknown as { commands?: Commands }).commands;
  if (!cmds?.commands) return () => {};
  const pending = new Set<() => void>();

  const wrap = (cmd: Cmd | undefined) => {
    if (!cmd || !IDS.includes(cmd.id) || cmd[WRAPPED] || typeof cmd.checkCallback !== "function") return;
    const orig = cmd.checkCallback;
    cmd[WRAPPED] = orig;
    cmd.checkCallback = function (this: unknown, checking: boolean) {
      const mv = o.enabled() ? o.app.workspace.getActiveViewOfType(MarkdownView) : null;
      const t = mv && mv.getMode() === "source" ? target(o, mv.editor) : null;
      if (!mv || !t) return orig.call(this, checking);
      const ed = mv.editor;
      const own = Object.prototype.hasOwnProperty.call(ed, "getCursor");
      const prev = (ed as unknown as { getCursor: Editor["getCursor"] }).getCursor;
      if (t.fake) ed.getCursor = () => ({ line: t.line, ch: 0 });
      try {
        const r = orig.call(this, checking);
        if (!checking && r !== false) {
          const stop = intercept(ed, t.line);
          pending.add(stop);
        }
        return r;
      } finally {
        if (t.fake) {
          if (own) ed.getCursor = prev;
          else delete (ed as unknown as { getCursor?: unknown }).getCursor;
        }
      }
    };
  };

  for (const id of IDS) wrap(cmds.commands[id]);
  // Excalidraw 比我们晚启用（或停用后再启用）时，命令是后来加的；Obsidian 1.16+ 的 Plugin.addCommand 直接调 addPluginCommand
  let live = true;
  const unhooks: (() => void)[] = [];
  const hookAdd = (key: "addCommand" | "addPluginCommand"): void => {
    const orig = cmds[key];
    if (typeof orig !== "function") return;
    const own = Object.prototype.hasOwnProperty.call(cmds, key);
    const add = function (this: unknown, cmd: Cmd, ...rest: unknown[]) {
      const r = orig.call(this, cmd, ...rest);
      if (live && cmd?.id) wrap(cmds.commands[cmd.id]);
      return r;
    };
    cmds[key] = add;
    unhooks.push(() => {
      if (cmds[key] !== add) return;
      if (own) cmds[key] = orig;
      else delete cmds[key];
    });
  };
  hookAdd("addCommand");
  hookAdd("addPluginCommand");

  return () => {
    live = false;
    unhooks.forEach((f) => f());
    for (const id of IDS) {
      const c = cmds.commands[id];
      if (c?.[WRAPPED]) {
        c.checkCallback = c[WRAPPED];
        delete c[WRAPPED];
      }
    }
    pending.forEach((f) => f());
  };
}
