/**
 * 实时预览：每个图片块（顶格的图片行 + 后面的注释）换成一个块级部件，整块像飞书里的一张图：
 * - 光标进不去：方向键、点击、撤销把光标放进块里时，按移动方向挪到块前面或后面一行；
 * - 点图片选中（块选中状态），出工具条；选中时 Backspace / Delete 删图，回车在后面新起一行，打字在后面新起一段，
 *   复制、剪切的是这块的源码；
 * - 在块后面一行的开头按 Backspace、块前面一行的末尾按 Delete：先选中图片，不把行并进图片行；
 * - 改动都是一次事务（单独一步撤销）。
 * 列表图（`- ![[a.png]]`）不换整行：只把列表记号后面的链接换成行内部件，列表记号照常由 Obsidian 画；
 * 光标能停在它前后（行内部件本身光标进不去），选中后回车新起一个列表项。
 */

import { EditorSelection, EditorState, type Extension, Prec, RangeSetBuilder, StateEffect, StateField, type Text, Transaction } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { editorInfoField, editorLivePreviewField } from "obsidian";
import { belowWrap, type Block, collapseEdit, type Expanded, expandInline, findBlocks, lastLine, toReal, wrapEnd } from "../core/blocks";
import { removeImg } from "../core/ops";
import { nextListPrefix } from "../core/insert";
import { imageEpoch, renderBlock } from "./render";
import type { WidgetHost } from "./widget";

export interface BlockPos {
  block: Block;
  /** 文档里的起止位置（第一张图行首 ～ 最后一行行尾，含注释；列表图从列表记号后面算起） */
  from: number;
  to: number;
}

export interface Selected {
  /** 选中的块从哪开始 */
  from: number;
  /** 并排时是第几张 */
  idx: number;
}

export const selectEffect = StateEffect.define<Selected | null>();
/** 这次更新里的选区变化是我们放的（停在块旁边），别把选中清掉 */
const keepSelected = StateEffect.define<null>();

export function realLines(doc: Text): string[] {
  const out: string[] = [];
  for (let i = 1; i <= doc.lines; i++) out.push(doc.line(i).text);
  return out;
}

/** 按块算的行：同一行挨着的几张图展开成并排（见 expandInline）。块、改动的行号都是这里的 */
export function expanded(doc: Text): Expanded {
  return expandInline(realLines(doc));
}

function docLines(doc: Text): string[] {
  return expanded(doc).lines;
}

/** 展开后第 k 行对应文档里哪一行 */
export function docLine(doc: Text, k: number) {
  return doc.line(Math.min(doc.lines, toReal(expanded(doc), k) + 1));
}

function positions(doc: Text): BlockPos[] {
  const ex = expanded(doc);
  return findBlocks(ex.lines).map((block) => ({ block, from: doc.line(ex.map[block.start] + 1).from + (block.imgs[0].prefix?.length ?? 0), to: doc.line(ex.map[lastLine(block)] + 1).to }));
}

/** 文件里所有图片块的位置；不在实时预览、关了接管时为空 */
export function makeBlocksField(enabled: () => boolean) {
  const compute = (state: EditorState): BlockPos[] => (enabled() && state.field(editorLivePreviewField, false) ? positions(state.doc) : []);
  return StateField.define<BlockPos[]>({
    create: compute,
    update(v, tr) {
      const lp = tr.startState.field(editorLivePreviewField, false) !== tr.state.field(editorLivePreviewField, false);
      if (tr.docChanged || lp || tr.effects.some((e) => e.is(refreshEffect))) return compute(tr.state);
      return v;
    },
  });
}

/** 设置改了（开关接管）时重算 */
export const refreshEffect = StateEffect.define<null>();

export type BlocksField = ReturnType<typeof makeBlocksField>;

/** 块选中时编辑器光标停在哪：块下面一行的开头；块在最后就停在上面一行末尾 */
export function park(doc: Text, p: { from: number; to: number }): number {
  if (p.to < doc.length) return p.to + 1;
  if (p.from > 0) return p.from - 1;
  return p.to;
}

/**
 * 别的插件把停着的光标挪进了列表内容里：Outliner 默认不让光标停在「- 」前面，选中图片后光标停在列表行的行首，
 * 它下一拍就挪到「- 」后面，我们以为用户移走了光标、取消了选中（#14）。用户自己点、按方向键带 select 标记，不算
 */
function nudged(tr: Transaction, at: number): boolean {
  if (tr.docChanged || tr.isUserEvent("select") || tr.startState.selection.main.head !== at) return false;
  const line = tr.state.doc.lineAt(at);
  const head = tr.state.selection.main.head;
  const lead = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/.exec(line.text)?.[0].length ?? 0;
  return at === line.from && head > at && head <= line.from + lead;
}

export function blockAt(blocks: BlockPos[], pos: number): BlockPos | undefined {
  return blocks.find((b) => pos >= b.from && pos <= b.to);
}

class BlockWidget extends WidgetType {
  constructor(
    readonly block: Block,
    readonly source: string,
    readonly path: string,
    readonly host: WidgetHost,
    private readonly lastHeight: number,
    readonly epoch = imageEpoch(),
    readonly list = false,
  ) {
    super();
  }

  eq(o: BlockWidget): boolean {
    return o.source === this.source && o.path === this.path && o.epoch === this.epoch;
  }

  toDOM(view: EditorView): HTMLElement {
    const root = createDiv();
    root.className = this.list ? "ggi-lp ggi-lp-list" : "ggi-lp";
    renderBlock(root, this.block, { app: this.host.app, sourcePath: this.path, thumbs: true });
    // 上沿一条细缝：上面紧挨着另一块图片、或者在笔记开头时（样式里才显示），点一下在这里插入一个空行（像飞书）
    if (!this.list) root.createDiv({ cls: "ggi-insert" });
    this.host.attach(view, root, this);
    return root;
  }

  ignoreEvent(): boolean {
    return true;
  }

  get estimatedHeight(): number {
    return this.lastHeight > 0 ? this.lastHeight : this.block.meta.wrap ? 0 : 200;
  }
}

/** 把浮动图底下的空白作为独立块交给 CM 计入高度。标题等行可能被浮动图推开，行自身的高度不含这段空白。 */
class WrapSpacer extends WidgetType {
  constructor(readonly height: number) {
    super();
  }

  eq(other: WrapSpacer): boolean {
    return this.height === other.height;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = view.dom.ownerDocument.createElement("div");
    el.className = "ggi-wrap-spacer";
    el.style.height = `${this.height}px`;
    el.setAttribute("aria-hidden", "true");
    return el;
  }

  get estimatedHeight(): number {
    return this.height;
  }
}

function buildDeco(state: EditorState, blocks: BlockPos[], host: WidgetHost, pads: Map<number, number>, prev?: DecorationSet, lis?: Map<number, number>): DecorationSet {
  if (blocks.length === 0) return Decoration.none;
  const path = state.field(editorInfoField, false)?.file?.path ?? "";
  const doc = state.doc;
  const lines = docLines(doc);
  const items: { from: number; to: number; deco: Decoration }[] = [];
  const wrapEnds = new Set<number>();
  for (const b of blocks) {
    let lastHeight = -1;
    prev?.between(b.from, b.to, (_f, _t, d) => {
      const w = (d.spec as { widget?: unknown }).widget;
      if (w instanceof BlockWidget) {
        lastHeight = host.heightOf(w);
        return false;
      }
      return undefined;
    });
    if (b.block.list) {
      // 列表图：行内部件，只换列表记号后面的链接
      items.push({ from: b.from, to: b.to, deco: Decoration.replace({ widget: new BlockWidget(b.block, state.sliceDoc(b.from, b.to), path, host, lastHeight, imageEpoch(), true) }) });
      continue;
    }
    items.push({ from: b.from, to: b.to, deco: Decoration.replace({ block: true, widget: new BlockWidget(b.block, state.sliceDoc(b.from, b.to), path, host, lastHeight) }) });
    if (b.block.meta.wrap) {
      const end = wrapEnd(lines, b.block, true);
      if (end >= 0) wrapEnds.add(docLine(doc, end).from);
      // 环绕范围里的列表行单独成块（样式里 display: flow-root）：整行排到图旁边，Obsidian 从行首量列表记号算悬挂缩进才对，
      // 子项的缩进也在（普通的行里浮动的图会吃掉左内边距和制表符，缩进全没了）
      const stop = end >= 0 ? docLine(doc, end).number - 1 : doc.lines;
      for (let n = doc.lineAt(b.to).number + 1, k = 0; n <= stop && k < 300; n++, k++) {
        const l = doc.line(n);
        if (/^\s*([-*+]|\d{1,9}[.)])\s/.test(l.text)) items.push({ from: l.from, to: l.from, deco: Decoration.line({ class: "ggi-wrap-li" }) });
      }
      // Linter 在注释下面插的空行（图片 #2 第二轮）：占一行高，旁边第一行字就比图片低一行（阅读视图里本来就齐）。
      // 收起来（样式里，光标进到这一行时照常显示），不改笔记
      const next: number[] = [];
      for (let n = doc.lineAt(b.to).number + 1; n <= doc.lines; n++) {
        const l = doc.line(n);
        if (l.text.trim() !== "") {
          for (const from of next) items.push({ from, to: from, deco: Decoration.line({ class: "ggi-wrap-gap" }) });
          break;
        }
        next.push(l.from);
      }
    }
  }
  for (const from of wrapEnds) {
    items.push({ from, to: from, deco: Decoration.widget({ block: true, side: -1, widget: new WrapSpacer(pads.get(from) ?? 0) }) });
  }
  // 图片后面的列表行：Obsidian 按列表记号的位置算悬挂缩进，旁边有浮动的图时把图的宽度也算进去了（第一行钻到图下面、
  // 后面几行缩得很远）；取消环绕后它也不重算。量出来对不上的行按记号本身的宽度改（样式里 !important 盖过它写在行上的）
  for (const [from, px] of lis ?? []) {
    if (from > state.doc.length) continue;
    const line = state.doc.lineAt(from);
    if (line.from !== from) continue;
    items.push({ from, to: from, deco: Decoration.line({ class: "ggi-li-fix", attributes: { style: `--ggi-li:${px}px` } }) });
  }
  items.sort((a, b) => a.from - b.from || (a.deco.startSide ?? 0) - (b.deco.startSide ?? 0));
  const builder = new RangeSetBuilder<Decoration>();
  for (const it of items) builder.add(it.from, it.to, it.deco);
  return builder.finish();
}

/** 环绕结束前的空白高度（行首位置 → 像素） */
const padEffect = StateEffect.define<Map<number, number>>();
/** 图片后面缩进算错了的列表行（行首位置 → 列表记号的宽度） */
const liEffect = StateEffect.define<Map<number, number>>();

export function livePreviewImages(host: WidgetHost, blocksField: BlocksField): Extension {
  const padsField = StateField.define<Map<number, number>>({
    create: () => new Map(),
    update(v, tr) {
      for (const e of tr.effects) if (e.is(padEffect)) return e.value;
      if (!tr.docChanged) return v;
      const m = new Map<number, number>();
      for (const [k, px] of v) m.set(tr.changes.mapPos(k), px);
      return m;
    },
  });

  const lisField = StateField.define<Map<number, number>>({
    create: () => new Map(),
    update(v, tr) {
      for (const e of tr.effects) if (e.is(liEffect)) return e.value;
      if (!tr.docChanged) return v;
      const m = new Map<number, number>();
      for (const [k, px] of v) m.set(tr.changes.mapPos(k), px);
      return m;
    },
  });

  const decoField = StateField.define<DecorationSet>({
    create: (state) => buildDeco(state, state.field(blocksField), host, state.field(padsField), undefined, state.field(lisField)),
    update(deco, tr) {
      const blocks = tr.state.field(blocksField);
      if (blocks !== tr.startState.field(blocksField, false) || tr.effects.some((e) => e.is(padEffect) || e.is(liEffect))) {
        return buildDeco(tr.state, blocks, host, tr.state.field(padsField), tr.docChanged ? deco.map(tr.changes) : deco, tr.state.field(lisField));
      }
      return deco;
    },
    provide: (f) => Prec.highest(EditorView.decorations.from(f)),
  });

  const selField = StateField.define<Selected | null>({
    create: () => null,
    update(sel, tr) {
      for (const e of tr.effects) if (e.is(selectEffect)) return e.value;
      if (sel && tr.docChanged) {
        const from = tr.changes.mapPos(sel.from, 1);
        const b = tr.state.field(blocksField).find((x) => x.from === from);
        sel = b ? { from, idx: Math.min(sel.idx, b.block.imgs.length - 1) } : null;
      }
      if (sel && tr.selection && !tr.effects.some((e) => e.is(keepSelected))) {
        // 光标还停在选中时放的位置（点击后编辑器同步一次选区、获得焦点）：选中不变
        const p = tr.state.field(blocksField).find((x) => x.from === sel.from);
        const m = tr.state.selection;
        if (!(p && m.ranges.length === 1 && m.main.empty && (m.main.head === park(tr.state.doc, p) || nudged(tr, park(tr.state.doc, p))))) return null;
      }
      return sel;
    },
  });

  /** 光标不能停在块里：按移动方向挪到块前面一行末尾或后面一行开头 */
  const keepCursorOut = Prec.highest(
    EditorState.transactionFilter.of((tr) => {
      if (!tr.selection && !tr.docChanged) return tr;
      // 列表图是行内部件：光标本来就进不去，前后能停，不用挪
      const blocks = tr.state.field(blocksField, false)?.filter((b) => !b.block.list);
      if (!blocks || blocks.length === 0) return tr;
      const doc = tr.state.doc;
      const prev = tr.startState.selection;
      let moved = false;
      let append = false;
      const pointer = tr.isUserEvent("select.pointer");
      // other：选区另一头。选区把整块包在里面、这一头正好落在块的边上（⌘A 全选时块在第一行、最后一行）就不挪，
      // 不然全选选不到第一行的图，全选删除后图还在（群友 12-07）
      const out = (pos: number, was: number, other?: number): number => {
        let res = pos;
        for (let guard = 0; guard < 8; guard++) {
          const b = blockAt(blocks, res);
          if (!b) break;
          if (other !== undefined && ((res === b.from && other >= b.to) || (res === b.to && other <= b.from))) break;
          moved = true;
          const up = was > b.to || (was >= b.from && was <= b.to && pos < was);
          if (up && b.from > 0) res = b.from - 1;
          else if (b.to < doc.length) res = b.to + 1;
          else if (b.from > 0 && !pointer) res = b.from - 1;
          else {
            append = true;
            return doc.length + 1;
          }
        }
        return res;
      };
      const ranges = tr.state.selection.ranges.map((r, i) => {
        const p = prev.ranges[Math.min(i, prev.ranges.length - 1)];
        const wasHead = tr.docChanged ? tr.changes.mapPos(p.head) : p.head;
        const head = out(r.head, wasHead, r.empty ? undefined : r.anchor);
        const anchor = r.empty ? head : out(r.anchor, tr.docChanged ? tr.changes.mapPos(p.anchor) : p.anchor, head);
        return EditorSelection.range(anchor, head);
      });
      if (!moved) return tr;
      const selection = EditorSelection.create(ranges, tr.state.selection.mainIndex);
      // 原来的事务照常生效（撤销、重做的标记都留着），后面紧跟一步把光标挪出去
      if (append && !tr.docChanged) return [tr, { changes: { from: doc.length, insert: "\n" }, selection, sequential: true, userEvent: "input.image" }];
      if (append) return [tr, { selection: { anchor: Math.max(0, blocks[blocks.length - 1].from - 1) }, sequential: true }];
      return [tr, { selection, sequential: true }];
    }),
  );

  const select = (view: EditorView, p: BlockPos, idx: number): void => {
    view.dispatch({ selection: { anchor: park(view.state.doc, p) }, effects: [selectEffect.of({ from: p.from, idx }), keepSelected.of(null)], scrollIntoView: false });
  };

  /** 删掉选中的图（并排里只删那一张） */
  const deleteSelected = (view: EditorView): boolean => {
    const sel = view.state.field(selField);
    if (!sel) return false;
    const p = view.state.field(blocksField).find((b) => b.from === sel.from);
    if (!p) return false;
    const lines = docLines(view.state.doc);
    const next = removeImg(lines, p.block.start, sel.idx);
    writeLines(view, lines, next, { anchor: Math.min(view.state.doc.lineAt(p.from).from, Math.max(0, next.join("\n").length)) });
    return true;
  };

  /** 在块后面新起一行，光标放过去 */
  const lineAfter = (view: EditorView, text = ""): boolean => {
    const sel = view.state.field(selField);
    if (!sel) return false;
    const p = view.state.field(blocksField).find((b) => b.from === sel.from);
    if (!p) return false;
    // 列表图：新起的是下一个列表项（同样的缩进和记号，序号加一）
    const lead = p.block.list ? nextListPrefix(p.block.imgs[0].prefix ?? "") : "";
    view.dispatch({ changes: { from: p.to, insert: "\n" + lead + text }, selection: { anchor: p.to + 1 + lead.length + text.length }, effects: selectEffect.of(null), userEvent: "input.image", scrollIntoView: true });
    return true;
  };

  const keys = Prec.highest(
    keymap.of([
      { key: "Backspace", run: (v) => deleteSelected(v) || backspaceAfter(v, blocksField, select) },
      { key: "Delete", run: (v) => deleteSelected(v) || deleteBefore(v, blocksField, select) },
      { key: "Enter", run: (v) => lineAfter(v) },
      {
        key: "Escape",
        run: (v) => {
          if (!v.state.field(selField)) return false;
          v.dispatch({ effects: selectEffect.of(null) });
          return true;
        },
      },
      { key: "ArrowLeft", run: (v) => stepInRow(v, -1) },
      { key: "ArrowRight", run: (v) => stepInRow(v, 1) },
      { key: "ArrowUp", run: (v) => leaveSelected(v, "up") },
      { key: "ArrowDown", run: (v) => leaveSelected(v, "down") },
    ]),
  );

  /** 并排里左右换一张；到头了就离开块 */
  const stepInRow = (view: EditorView, d: 1 | -1): boolean => {
    const sel = view.state.field(selField);
    if (!sel) return false;
    const p = view.state.field(blocksField).find((b) => b.from === sel.from);
    if (!p) return false;
    const idx = sel.idx + d;
    if (idx >= 0 && idx < p.block.imgs.length) {
      view.dispatch({ effects: [selectEffect.of({ from: p.from, idx }), keepSelected.of(null)] });
      return true;
    }
    return leaveSelected(view, d < 0 ? "up" : "down");
  };

  const leaveSelected = (view: EditorView, dir: "up" | "down"): boolean => {
    const sel = view.state.field(selField);
    if (!sel) return false;
    const p = view.state.field(blocksField).find((b) => b.from === sel.from);
    if (!p) return false;
    const doc = view.state.doc;
    const start = doc.lineAt(p.from).from;
    const anchor = dir === "up" ? (start > 0 ? start - 1 : park(doc, p)) : park(doc, p);
    view.dispatch({ selection: { anchor }, effects: selectEffect.of(null), scrollIntoView: true });
    return true;
  };

  const input = EditorView.inputHandler.of((view, _from, _to, text) => {
    if (!view.state.field(selField)) return false;
    return lineAfter(view, text);
  });

  const clip = EditorView.domEventHandlers({
    copy: (e, view) => copySelected(e, view, false),
    cut: (e, view) => copySelected(e, view, true),
    paste: (e, view) => {
      const sel = view.state.field(selField);
      if (!sel) return false;
      const text = e.clipboardData?.getData("text/plain");
      if (!text || (e.clipboardData?.files.length ?? 0) > 0) {
        // 粘贴图片文件交给 Obsidian：先把光标放到块后面新的一行
        lineAfter(view);
        return false;
      }
      e.preventDefault();
      return lineAfter(view, text);
    },
  });

  /**
   * 点环绕图片下面的空白（笔记到这里就完了、旁边的字比图片短）：不然光标落到旁边最后一行末尾，只能一直回车才到图片下面
   * （B 站私信 12-08）。在图片下面加一行、光标放过去（见 belowWrap）
   */
  const below = EditorView.domEventHandlers({
    mousedown: (e, view) => {
      if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.detail > 1) return false;
      if (!view.state.field(editorLivePreviewField, false)) return false;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.(".ggi-lp, .cm-widgetBuffer, .cm-embed-block")) return false;
      const doc = view.state.doc;
      const end = view.coordsAtPos(doc.length);
      if (!end || e.clientY <= end.bottom) return false;
      const box = view.contentDOM.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right) return false;
      const lines = docLines(doc);
      const blocks = view.state.field(blocksField);
      for (let i = blocks.length - 1; i >= 0; i--) {
        const b = blocks[i];
        if (!b.block.meta.wrap || b.block.list) continue;
        const fig = host.figureOf(view, b.from);
        if (!fig) continue;
        const r = fig.getBoundingClientRect();
        // 只管图片底下：点在图片旁边（还在图片高度里）照常放到最后一行末尾
        if (e.clientY <= r.bottom || r.bottom <= end.top) return false;
        const res = belowWrap(lines, b.block);
        if (!res) return false;
        e.preventDefault();
        view.focus();
        writeLines(view, lines, res.lines, { anchor: Number.MAX_SAFE_INTEGER });
        return true;
      }
      return false;
    },
  });

  const copySelected = (e: ClipboardEvent, view: EditorView, cut: boolean): boolean => {
    const sel = view.state.field(selField);
    if (!sel || !e.clipboardData) return false;
    const p = view.state.field(blocksField).find((b) => b.from === sel.from);
    if (!p) return false;
    const text = p.block.imgs.length > 1 ? p.block.imgs[sel.idx].raw : view.state.sliceDoc(p.from, p.to);
    e.clipboardData.setData("text/plain", text);
    e.preventDefault();
    if (cut) deleteSelected(view);
    return true;
  };

  /** 选中状态、框选范围画到部件上；量环绕要空多少 */
  const viewPlugin = ViewPlugin.fromClass(
    class {
      // 图片读完尺寸：环绕的图浮在外面、块高是 0，编辑器量不到几何变化，自己重量
      private readonly onLoad = (): void => this.schedule();
      constructor(readonly view: EditorView) {
        view.contentDOM.addEventListener("ggi-loaded", this.onLoad);
        // 滚动时工具条要不要翻到图片下面
        view.scrollDOM.addEventListener("scroll", this.onLoad, { passive: true });
        this.schedule();
      }
      destroy(): void {
        this.view.contentDOM.removeEventListener("ggi-loaded", this.onLoad);
        this.view.scrollDOM.removeEventListener("scroll", this.onLoad);
      }
      update(u: ViewUpdate): void {
        if (u.docChanged || u.selectionSet || u.viewportChanged || u.geometryChanged || u.startState.field(selField, false) !== u.state.field(selField, false)) this.schedule();
      }
      schedule(): void {
        this.view.requestMeasure({
          key: this,
          read: (view) => ({ pads: measurePads(view), lis: measureLists(view) }),
          write: ({ pads, lis }, view) => {
            host.paint(view, view.state.field(selField), view.state.field(blocksField));
            const differs = (cur: Map<number, number>, next: Map<number, number>) => {
              if (cur.size !== next.size) return true;
              for (const [k, px] of next) if (Math.abs((cur.get(k) ?? -99) - px) > 1) return true;
              return false;
            };
            const effects = [...(differs(view.state.field(padsField), pads) ? [padEffect.of(pads)] : []), ...(differs(view.state.field(lisField), lis) ? [liEffect.of(lis)] : [])];
            if (effects.length) view.dom.win.setTimeout(() => view.dispatch({ effects }), 0);
          },
        });
      }
    },
  );

  /** 从占位块顶部量到浮动外边距框底部。占位块顶部不随自己的高度或下一行的浮动避让变化。 */
  const measurePads = (view: EditorView): Map<number, number> => {
    const pads = new Map<number, number>();
    const wraps = view.state.field(blocksField).filter((b) => b.block.meta.wrap && !b.block.list);
    if (wraps.length === 0) return pads;

    const old = view.state.field(padsField);
    const spacers = new Map<number, HTMLElement>();
    for (const el of view.contentDOM.querySelectorAll<HTMLElement>(".ggi-wrap-spacer")) {
      if (el.closest(".cm-content") === view.contentDOM) spacers.set(view.posAtDOM(el), el);
    }
    const doc = view.state.doc;
    const ex = expanded(doc);
    for (const b of wraps) {
      const end = wrapEnd(ex.lines, b.block, true);
      if (end < 0) continue;
      const { from } = doc.line(toReal(ex, end) + 1);
      const spacer = spacers.get(from);
      const fig = host.figureOf(view, b.from);
      let need = old.get(from) ?? 0;
      if (spacer && fig) {
        const mb = parseFloat(getComputedStyle(fig).marginBottom) || 0;
        need = Math.ceil(fig.getBoundingClientRect().bottom + mb + 4 - spacer.getBoundingClientRect().top);
      }
      if (need > (pads.get(from) ?? 0)) pads.set(from, need);
    }
    return pads;
  };

  /**
   * 图片块后面（到下一个标题、最多 300 行）的列表行：Obsidian 写在行上的悬挂缩进和列表记号本身的宽度对不上的，记下记号宽度。
   * 记号（缩进、符号）是行内的，宽度不受旁边浮动的图影响；Obsidian 的值读行上的 style（样式表里的覆盖不算）。
   * 屏幕外没画出来的行沿用上次量的
   */
  const measureLists = (view: EditorView): Map<number, number> => {
    const out = new Map<number, number>();
    const old = view.state.field(lisField);
    const doc = view.state.doc;
    const seen = new Set<number>();
    for (const b of view.state.field(blocksField)) {
      if (b.block.list) continue;
      const first = doc.lineAt(b.to).number + 1;
      for (let n = first; n <= doc.lines && n < first + 300; n++) {
        const line = doc.line(n);
        if (/^\s{0,3}#{1,6}(\s|$)/.test(line.text)) break;
        if (seen.has(line.from) || !/^\s*([-*+]|\d{1,9}[.)])\s/.test(line.text)) continue;
        seen.add(line.from);
        if (line.to < view.viewport.from || line.from > view.viewport.to) {
          const keep = old.get(line.from);
          if (keep) out.set(line.from, keep);
          continue;
        }
        let el: HTMLElement | null = null;
        try {
          const node = view.domAtPos(line.from).node;
          el = (node.instanceOf(HTMLElement) ? node : node.parentElement)?.closest<HTMLElement>(".cm-line") ?? null;
        } catch {
          el = null;
        }
        if (!el) continue;
        let w = 0;
        for (const c of Array.from(el.children)) {
          // 行首的折叠按钮、部件占位是零宽的，跳过
          if (/(^|\s)(cm-fold-indicator|cm-widgetBuffer)(\s|$)/.test(c.className)) continue;
          if (!/(^|\s)(cm-formatting-list|cm-hmd-list-indent)(\s|$)/.test(c.className)) break;
          w += c.getBoundingClientRect().width;
        }
        const theirs = parseFloat(el.style.paddingInlineStart);
        if (!(w > 0) || !Number.isFinite(theirs)) continue;
        if (Math.abs(theirs - w) > 2) out.set(line.from, Math.round(w * 100) / 100);
      }
    }
    return out;
  };

  host.bind({ select, selField, write: writeLines });

  return [blocksField, padsField, lisField, decoField, selField, keepCursorOut, keys, input, clip, below, viewPlugin, EditorView.editorAttributes.compute([selField], (s): Record<string, string> => (s.field(selField) ? { class: "ggi-has-selected" } : {}))];
}


/** 块后面一行的开头按 Backspace：先选中块（这一行是空的就顺手删掉） */
function backspaceAfter(view: EditorView, field: BlocksField, select: (v: EditorView, p: BlockPos, idx: number) => void): boolean {
  const s = view.state.selection.main;
  if (!s.empty || view.state.selection.ranges.length > 1) return false;
  const line = view.state.doc.lineAt(s.head);
  if (s.head !== line.from || line.number === 1) return false;
  const p = blockAt(view.state.field(field), line.from - 1);
  if (!p) return false;
  if (line.text === "") view.dispatch({ changes: { from: line.from - 1, to: line.to }, userEvent: "delete.image" });
  const again = view.state.field(field).find((b) => b.from === p.from);
  if (again) select(view, again, again.block.imgs.length - 1);
  return true;
}

/** 块前面一行的末尾按 Delete：先选中块（这一行是空的就顺手删掉） */
function deleteBefore(view: EditorView, field: BlocksField, select: (v: EditorView, p: BlockPos, idx: number) => void): boolean {
  const s = view.state.selection.main;
  if (!s.empty || view.state.selection.ranges.length > 1) return false;
  const line = view.state.doc.lineAt(s.head);
  if (s.head !== line.to || line.number === view.state.doc.lines) return false;
  const p = blockAt(view.state.field(field), line.to + 1);
  if (!p) return false;
  let from = p.from;
  if (line.text === "") {
    view.dispatch({ changes: { from: line.from, to: line.to + 1 }, userEvent: "delete.image" });
    from -= line.length + 1;
  }
  const again = view.state.field(field).find((b) => b.from === from);
  if (again) select(view, again, 0);
  return true;
}

/** 把整篇从 before 改成 after：只改中间变了的那一段，一次事务、单独一步撤销 */
export function writeLines(view: EditorView, before: string[], after: string[], selection?: { anchor: number }, select?: Selected | null, extra?: StateEffect<unknown>[]): void {
  // before 是展开后的行：换算回原文，没动的同一行多图照原样
  const real = realLines(view.state.doc);
  if (before.length !== real.length || before.some((l, i) => l !== real[i])) {
    const ex = expandInline(real);
    after = collapseEdit(real, ex, after);
    before = real;
  }
  let a = 0;
  while (a < before.length && a < after.length && before[a] === after[a]) a++;
  let b = 0;
  while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++;
  const doc = view.state.doc;
  const oldMid = before.slice(a, before.length - b);
  const newMid = after.slice(a, after.length - b);
  let from: number;
  let to: number;
  let insert: string;
  if (oldMid.length === 0) {
    // 纯插入：插在第 a 行前面（a 等于行数时插在末尾）
    if (a < before.length) {
      from = to = doc.line(a + 1).from;
      insert = newMid.join("\n") + "\n";
    } else {
      from = to = doc.length;
      insert = "\n" + newMid.join("\n");
    }
  } else if (newMid.length === 0) {
    // 纯删除：连换行一起删
    if (a + oldMid.length < before.length) {
      from = doc.line(a + 1).from;
      to = doc.line(a + oldMid.length + 1).from;
    } else if (a > 0) {
      from = doc.line(a).to;
      to = doc.length;
    } else {
      from = 0;
      to = doc.length;
    }
    insert = "";
  } else {
    from = doc.line(a + 1).from;
    to = doc.line(a + oldMid.length).to;
    insert = newMid.join("\n");
  }
  const effects: StateEffect<unknown>[] = [];
  if (select !== undefined) effects.push(selectEffect.of(select), keepSelected.of(null));
  if (extra) effects.push(...extra);
  const len = doc.length - (to - from) + insert.length;
  view.dispatch({
    changes: { from, to, insert },
    selection: selection ? { anchor: Math.max(0, Math.min(len, selection.anchor)) } : undefined,
    effects,
    userEvent: "input.image",
    annotations: [isolateHistory.of("full"), Transaction.addToHistory.of(true)],
  });
}

export { keepSelected };
