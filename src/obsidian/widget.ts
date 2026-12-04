/**
 * 实时预览里图片块上的交互：点选、工具条、拖边改宽、拖缝改列宽、拖到别的图旁边并排、右键菜单、双击看大图。
 * 部件本身（live-preview.ts 的 BlockWidget）只负责画；这里给画出来的 DOM 挂事件、按选中状态加工具条和手柄。
 */

import type { StateField } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { type App, editorInfoField, Menu, Notice, Platform, setIcon, setTooltip, type TFile } from "obsidian";
import { type Align, editMeta, applyEdits, parseImgLine, retargetImg, setImgWidth, type Wrap } from "../core/blocks";
import { openImageViewer } from "../core/image-viewer";
import { joinRow, MAX_ROW, moveTo, removeImg, type Side, splitOut } from "../core/ops";
import { t } from "../i18n";
import type { BlockPos, Selected } from "./live-preview";
import { imgFile } from "./render";
import { AnnotateModal, type AnnotPrefs } from "./annotate-modal";
import { EditModal, savedNotice } from "./edit-modal";
import { canEdit } from "./files";
import { hasBackup, restoreBackup } from "./backups";
import { originOf } from "./origins";
import { remoteLink } from "../core/remote";
import { recordEdit } from "./edit-history";

type WriteFn = (view: EditorView, before: string[], after: string[], selection?: { anchor: number }, select?: Selected | null) => void;

interface Bound {
  select: (view: EditorView, p: BlockPos, idx: number) => void;
  selField: StateField<Selected | null>;
  write: WriteFn;
}

function docLines(view: EditorView): string[] {
  const out: string[] = [];
  const doc = view.state.doc;
  for (let i = 1; i <= doc.lines; i++) out.push(doc.line(i).text);
  return out;
}

const DRAG_START = 6;

export class WidgetHost {
  private b!: Bound;
  private heights = new WeakMap<object, number>();
  private blocksOf: (view: EditorView) => BlockPos[];

  /** 测试用：最近打开的编辑、标注弹窗 */
  lastModal: EditModal | AnnotateModal | null = null;
  /** 标注的颜色、粗细（记在设置里） */
  annotPrefs: () => AnnotPrefs = () => ({ color: "#e5373b", size: 1 });
  saveAnnotPrefs: (p: AnnotPrefs) => void = () => undefined;

  constructor(readonly app: App, blocksOf: (view: EditorView) => BlockPos[]) {
    this.blocksOf = blocksOf;
  }

  /** 裁剪、旋转、翻转这张图 */
  edit(view: EditorView, p: BlockPos, idx: number): void {
    const f = imgFile(this.app, p.block.imgs[idx], this.path(view));
    if (!canEdit(f)) return void new Notice(t.notEditable);
    this.lastModal = new EditModal(this.app, f, () => recordEdit(view, f.path));
    this.lastModal.open();
  }

  /** 标注这张图：另存的新图换掉这一行的链接（排版不动） */
  annotate(view: EditorView, p: BlockPos, idx: number): void {
    const img = p.block.imgs[idx];
    const f = imgFile(this.app, img, this.path(view));
    if (!canEdit(f)) return void new Notice(t.notEditable);
    this.lastModal = new AnnotateModal(this.app, f, this.annotPrefs(), (nf, created) => {
      if (created) this.relink(view, img.line, img.raw, nf);
      else {
        // 覆盖了已有的标注图：笔记里记一步（⌘Z 换回上一版）
        recordEdit(view, nf.path);
        savedNotice(nf);
      }
    }, (pr) => this.saveAnnotPrefs(pr));
    this.lastModal.open();
  }

  /** 转存过的图换回原来的网络图片（本地文件不动；⌘Z 撤回） */
  toRemote(view: EditorView, line: number, raw: string, url: string): void {
    const before = docLines(view);
    const i = before[line] === raw ? line : before.indexOf(raw);
    const img = i < 0 ? null : parseImgLine(raw, i);
    if (!img) return;
    const size = img.width !== undefined ? String(img.width) + (img.height !== undefined ? "x" + img.height : "") : "";
    const after = before.slice();
    after[i] = remoteLink(img.alt, size, url);
    this.b.write(view, before, after);
  }

  private relink(view: EditorView, line: number, raw: string, nf: TFile): void {
    if (!view.dom.isConnected) return;
    const before = docLines(view);
    let i = before[line] === raw ? line : before.indexOf(raw);
    if (i < 0) return;
    const img = parseImgLine(raw, i);
    if (!img) return;
    const after = before.slice();
    after[i] = retargetImg(img, nf.name);
    this.b.write(view, before, after);
  }

  bind(b: Bound): void {
    this.b = b;
  }

  /** 测试用：读编辑器里的选中状态 */
  selectedOf(view: EditorView): Selected | null {
    return view.state.field(this.b.selField, false) ?? null;
  }

  /** 测试用：最近几次点击走到了哪一步 */

  heightOf(w: object): number {
    return this.heights.get(w) ?? -1;
  }

  /** 部件根元素在文档里对应哪块 */
  private posOf(view: EditorView, root: HTMLElement): BlockPos | undefined {
    let pos: number;
    try {
      pos = view.posAtDOM(root);
    } catch {
      return undefined;
    }
    return this.blocksOf(view).find((b) => b.from === pos);
  }

  private rootOf(view: EditorView, from: number): HTMLElement | null {
    for (const el of Array.from(view.contentDOM.querySelectorAll<HTMLElement>(":scope > .ggi-lp"))) {
      try {
        if (view.posAtDOM(el) === from) return el;
      } catch {
        /* 已经拿下来的元素 */
      }
    }
    return null;
  }

  figureOf(view: EditorView, from: number): HTMLElement | null {
    return this.rootOf(view, from)?.querySelector<HTMLElement>(".ggi-figure") ?? null;
  }

  private path(view: EditorView): string {
    return view.state.field(editorInfoField, false)?.file?.path ?? "";
  }

  /** 给新画出来的部件挂事件 */
  attach(view: EditorView, root: HTMLElement, widget: object): void {
    // 用 pointer 事件：鼠标和触屏一套代码（手机上拖手柄改宽度、拖缝改列宽）
    root.addEventListener("pointerdown", (e) => this.onDown(view, root, e));
    // 兼容的 mousedown 也拦住，不然编辑器会按指针再放一次光标、把选中清掉
    root.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest(".ggi-toolbar, .ggi-cap-input, .ggi-src")) return;
      e.preventDefault();
      e.stopPropagation();
    });
    root.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
    // Obsidian 的实时预览也处理图片上的点击（把光标放进源码）：拦住，选中由按下时处理
    for (const type of ["mouseup", "click"] as const)
      root.addEventListener(type, (e) => {
        if ((e.target as HTMLElement).closest(".ggi-cap-input, .ggi-src")) return;
        e.stopPropagation();
      });
    root.addEventListener("dblclick", (e) => {
      // 双击缝：去掉自定义列宽，恢复等高排满（pointer 事件的 detail 恒为 0，只能在这里认双击）
      if ((e.target as HTMLElement).closest(".ggi-gap")) {
        const p = this.posOf(view, root);
        if (p?.block.meta.cols) this.setMeta(view, p, { cols: undefined });
        return;
      }
      const img = (e.target as HTMLElement).closest<HTMLElement>(".ggi-cell")?.querySelector("img");
      if (!img || (e.target as HTMLElement).closest(".ggi-toolbar, .ggi-handle, .ggi-gap, .ggi-cap-input, .ggi-src")) return;
      e.preventDefault();
      openImageViewer(img, "ggi-lightbox", t.closeImage);
    });
    root.addEventListener("contextmenu", (e) => {
      const p = this.posOf(view, root);
      if (!p) return;
      e.preventDefault();
      const idx = this.cellIndex(e.target as HTMLElement);
      this.b.select(view, p, idx);
      this.menu(view, p, idx).showAtMouseEvent(e);
    });
    // 读到图片尺寸后部件高度变了：记下来，下次重建时当估计高度
    new ResizeObserver(() => {
      if (root.isConnected) this.heights.set(widget, root.offsetHeight);
    }).observe(root);
  }

  private cellIndex(el: HTMLElement): number {
    const c = el.closest<HTMLElement>(".ggi-cell");
    return c ? Number(c.dataset.i) || 0 : 0;
  }

  private onDown(view: EditorView, root: HTMLElement, e: PointerEvent): void {
    const target = e.target as HTMLElement;
    if (target.closest(".ggi-toolbar, .ggi-cap-input, .ggi-src")) return;
    if (e.button !== 0) return;
    const p = this.posOf(view, root);
    if (!p) return;
    if (target.closest(".ggi-handle")) return this.resize(view, root, p, target.closest<HTMLElement>(".ggi-handle")!, e);
    if (target.closest(".ggi-gap")) return this.dragGap(view, root, p, target.closest<HTMLElement>(".ggi-gap")!, e);
    // 点在浮动图片旁边的空白（环绕时部件高度是 0，点不到这里）、题注上：也算选中
    const idx = this.cellIndex(target);
    // 触屏：手指划动是滚动页面，抬起时没怎么动才算点了一下、选中
    if (e.pointerType === "touch") {
      const x0 = e.clientX;
      const y0 = e.clientY;
      const doc = root.ownerDocument;
      const end = (ev: PointerEvent): void => {
        doc.removeEventListener("pointerup", end, true);
        doc.removeEventListener("pointercancel", end, true);
        if (ev.type !== "pointerup" || Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) return;
        const again = this.posOf(view, root);
        if (!again) return;
        view.focus();
        this.b.select(view, again, idx);
      };
      doc.addEventListener("pointerup", end, true);
      doc.addEventListener("pointercancel", end, true);
      return;
    }
    // 不让编辑器（和 Obsidian 的实时预览）再按指针处理一次：它会把光标放到块边上，选中随即被清掉
    e.preventDefault();
    e.stopPropagation();
    view.focus();
    this.b.select(view, p, idx);
    if (target.closest(".ggi-cell")) this.maybeDrag(view, root, p, idx, e);
  }

  /** 按住图片拖：超过几像素才算拖，拖到别的图旁边并排、拖到两段之间挪位置 */
  private maybeDrag(view: EditorView, root: HTMLElement, p: BlockPos, idx: number, e: PointerEvent): void {
    const doc = root.ownerDocument;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let ghost: HTMLElement | null = null;
    let mark: HTMLElement | null = null;
    let drop: Drop | null = null;
    const img = root.querySelectorAll<HTMLElement>(".ggi-cell")[idx]?.querySelector("img");
    const move = (ev: MouseEvent): void => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_START) return;
        ghost = doc.body.createDiv({ cls: "ggi-ghost" });
        if (img) ghost.appendChild(img.cloneNode() as HTMLElement);
        mark = doc.body.createDiv({ cls: "ggi-drop-mark" });
        root.addClass("is-dragging");
      }
      ghost.style.setProperty("--x", `${ev.clientX}px`);
      ghost.style.setProperty("--y", `${ev.clientY}px`);
      drop = this.dropAt(view, p, idx, ev.clientX, ev.clientY);
      showDrop(mark!, drop);
    };
    const up = (): void => {
      doc.removeEventListener("pointermove", move, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
      doc.removeEventListener("keydown", key, true);
      if (!ghost) return;
      (ghost).remove();
      (mark)?.remove();
      root.removeClass("is-dragging");
      if (drop && drop.ok) this.applyDrop(view, p, idx, drop);
    };
    const key = (ev: KeyboardEvent): void => {
      if (ev.key !== "Escape") return;
      drop = null;
      ev.preventDefault();
      ev.stopPropagation();
      up();
    };
    doc.addEventListener("pointermove", move, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", up, true);
    doc.addEventListener("keydown", key, true);
  }

  /** 鼠标在 (x, y) 时放下去会怎样 */
  private dropAt(view: EditorView, src: BlockPos, srcIdx: number, x: number, y: number): Drop | null {
    const hit = view.dom.ownerDocument.elementFromPoint(x, y) as HTMLElement | null;
    const cell = hit?.closest<HTMLElement>(".ggi-lp .ggi-cell");
    if (cell) {
      const root = cell.closest<HTMLElement>(".ggi-lp")!;
      const dst = this.posOf(view, root);
      if (!dst) return null;
      const i = Number(cell.dataset.i) || 0;
      const r = cell.getBoundingClientRect();
      const side: Side = x < r.left + r.width / 2 ? "before" : "after";
      const same = dst.from === src.from;
      if (same && src.block.imgs.length === 1) return null;
      if (same && (i === srcIdx || (side === "after" && i === srcIdx - 1) || (side === "before" && i === srcIdx + 1))) return null;
      const ok = same || dst.block.imgs.length < MAX_ROW;
      return { kind: "row", dst, i, side, ok, rect: { x: side === "before" ? r.left - 3 : r.right + 1, y: r.top, w: 3, h: r.height } };
    }
    // 不在图上：落到最近的两行之间
    const pos = view.posAtCoords({ x, y }, false);
    const doc = view.state.doc;
    let line = doc.lineAt(pos);
    const coords = view.coordsAtPos(line.from);
    if (coords && y > (coords.top + coords.bottom) / 2 && line.number < doc.lines) line = doc.line(line.number + 1);
    // 落在块中间就挪到块边上
    const inBlock = this.blocksOf(view).find((b) => line.from > b.from && line.from <= b.to);
    if (inBlock) line = doc.lineAt(inBlock.to < doc.length ? inBlock.to + 1 : inBlock.to);
    const at = line.number - 1;
    const whole = src.block.imgs.length === 1;
    const last = src.block.metaLine ?? src.block.end - 1;
    if (whole && at >= src.block.start && at <= last + 1) return null;
    const c = view.coordsAtPos(line.from);
    const box = view.contentDOM.getBoundingClientRect();
    if (!c) return null;
    return { kind: "line", line: at, ok: true, rect: { x: box.left, y: c.top - 2, w: box.width, h: 3 } };
  }

  private applyDrop(view: EditorView, src: BlockPos, srcIdx: number, d: Drop): void {
    const before = docLines(view);
    let after: string[] | null;
    if (d.kind === "row") after = joinRow(before, src.block.start, srcIdx, d.dst.block.start, d.i, d.side);
    else after = moveTo(before, src.block.start, srcIdx, d.line);
    if (!after) return;
    this.b.write(view, before, after);
    // 选中挪过去的那张
    const raw = src.block.imgs[srcIdx].raw;
    const near = d.kind === "row" ? d.dst.block.start : d.line;
    const blocks = this.blocksOf(view);
    let best: { p: BlockPos; i: number; dist: number } | null = null;
    for (const p of blocks) {
      p.block.imgs.forEach((img, i) => {
        if (img.raw !== raw) return;
        const dist = Math.abs(img.line - near);
        if (!best || dist < best.dist) best = { p, i, dist };
      });
    }
    if (best) this.b.select(view, (best as { p: BlockPos }).p, (best as { i: number }).i);
  }

  /** 拖单图左右边改宽度；居中时两边一起变 */
  private resize(view: EditorView, root: HTMLElement, p: BlockPos, handle: HTMLElement, e: PointerEvent): void {
    e.preventDefault();
    e.stopPropagation();
    const cell = root.querySelector<HTMLElement>(".ggi-cell");
    const img = cell?.querySelector("img");
    if (!cell || !img) return;
    const doc = root.ownerDocument;
    const left = handle.hasClass("is-left");
    const center = root.hasClass("ggi-a-center");
    const w0 = img.getBoundingClientRect().width;
    const max = root.getBoundingClientRect().width;
    const x0 = e.clientX;
    let w = w0;
    root.addClass("is-resizing");
    const move = (ev: MouseEvent): void => {
      const dx = (ev.clientX - x0) * (left ? -1 : 1) * (center ? 2 : 1);
      w = Math.max(32, Math.min(max, w0 + dx));
      cell.style.setProperty("--ggi-w", `${Math.round(w)}px`);
      cell.style.removeProperty("--ggi-h");
    };
    const up = (): void => {
      doc.removeEventListener("pointermove", move, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
      root.removeClass("is-resizing");
      if (Math.abs(w - w0) < 2) return;
      const before = docLines(view);
      const img0 = p.block.imgs[0];
      const after = [...before];
      after[img0.line] = setImgWidth(img0, w);
      this.b.write(view, before, after, undefined, { from: p.from, idx: 0 });
    };
    doc.addEventListener("pointermove", move, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", up, true);
  }

  /** 拖并排两张图之间的缝：左右两张一宽一窄；双击恢复等高 */
  private dragGap(view: EditorView, root: HTMLElement, p: BlockPos, gap: HTMLElement, e: PointerEvent): void {
    e.preventDefault();
    e.stopPropagation();
    const i = Number(gap.dataset.i);
    const cells = Array.from(root.querySelectorAll<HTMLElement>(".ggi-cell"));
    const widths = cells.map((c) => c.getBoundingClientRect().width);
    const ratios = cells.map((c) => Number(c.dataset.ratio) || 1.5);
    const sumR = ratios.reduce((a, b) => a + b, 0);
    const doc = root.ownerDocument;
    const x0 = e.clientX;
    let next = widths;
    root.addClass("is-resizing");
    const move = (ev: MouseEvent): void => {
      const pair = widths[i] + widths[i + 1];
      const a = Math.max(40, Math.min(pair - 40, widths[i] + ev.clientX - x0));
      next = [...widths];
      next[i] = a;
      next[i + 1] = pair - a;
      const total = next.reduce((s, x) => s + x, 0);
      cells.forEach((c, k) => {
        const grow = (next[k] / total) * sumR;
        c.style.setProperty("--ggi-grow", String(grow));
        c.style.setProperty("--ggi-ar", String(grow));
      });
    };
    const up = (): void => {
      doc.removeEventListener("pointermove", move, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
      root.removeClass("is-resizing");
      if (next === widths) return;
      const total = next.reduce((s, x) => s + x, 0);
      this.setMeta(view, p, { cols: next.map((x) => Math.round((x / total) * 1000) / 10) });
    };
    doc.addEventListener("pointermove", move, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", up, true);
  }

  /** 改注释字段（选中状态留着） */
  setMeta(view: EditorView, p: BlockPos, patch: Parameters<typeof editMeta>[1]): void {
    const edit = editMeta(p.block, patch);
    if (!edit) return;
    const before = docLines(view);
    const sel = view.state.field(this.b.selField);
    this.b.write(view, before, applyEdits(before, [edit]), undefined, { from: p.from, idx: sel?.from === p.from ? sel.idx : 0 });
  }

  private menu(view: EditorView, p: BlockPos, idx: number): Menu {
    const m = new Menu();
    const img = p.block.imgs[idx];
    const file = imgFile(this.app, img, this.path(view));
    const el = this.rootOf(view, p.from)?.querySelectorAll(".ggi-cell")[idx]?.querySelector("img");
    if (el) m.addItem((i) => i.setTitle(t.view).setIcon("maximize-2").onClick(() => openImageViewer(el, "ggi-lightbox", t.closeImage)));
    if (el) m.addItem((i) => i.setTitle(t.copyImage).setIcon("copy").onClick(() => void copyImage(el)));
    m.addItem((i) => i.setTitle(t.showSource).setIcon("code").onClick(() => this.showSource(view, p)));
    m.addItem((i) => i.setTitle(t.copyMarkdown).setIcon("file-code").onClick(() => {
      void navigator.clipboard.writeText(p.block.imgs.length > 1 ? img.raw : view.state.sliceDoc(p.from, p.to)).then(() => new Notice(t.copied));
    }));
    if (canEdit(file)) {
      m.addSeparator();
      m.addItem((i) => i.setTitle(t.editImage).setIcon("crop").onClick(() => this.edit(view, p, idx)));
      m.addItem((i) => i.setTitle(t.annotate).setIcon("pencil-line").onClick(() => this.annotate(view, p, idx)));
      if (hasBackup(file))
        m.addItem((i) =>
          i
            .setTitle(t.restoreBefore)
            .setIcon("history")
            .onClick(() =>
              void restoreBackup(file).then((ok) => {
                // 恢复本身也记一步：⌘Z 撤回这次恢复
                if (ok) recordEdit(view, file.path);
                new Notice(ok ? t.restored : t.restoreFailed);
              }),
            ),
        );
    }
    const origin = img.kind === "wiki" || !/^[a-z][a-z0-9+.-]*:/i.test(img.target) ? originOf(linkPath(img), file) : undefined;
    if (origin) {
      m.addSeparator();
      m.addItem((i) => i.setTitle(t.backToRemote).setIcon("globe").onClick(() => this.toRemote(view, img.line, img.raw, origin)));
    }
    if (file) {
      m.addSeparator();
      m.addItem((i) => i.setTitle(t.openTab).setIcon("file-plus").onClick(() => void this.app.workspace.getLeaf("tab").openFile(file)));
      if (Platform.isDesktopApp) {
        const a = this.app as App & { openWithDefaultApp?: (p: string) => void; showInFolder?: (p: string) => void };
        if (a.openWithDefaultApp) m.addItem((i) => i.setTitle(t.openDefault).setIcon("external-link").onClick(() => a.openWithDefaultApp!(file.path)));
        if (a.showInFolder) m.addItem((i) => i.setTitle(t.showInFolder).setIcon("folder-open").onClick(() => a.showInFolder!(file.path)));
      }
    }
    if (p.block.imgs.length > 1) {
      m.addItem((i) => i.setTitle(t.splitOut).setIcon("ungroup").onClick(() => {
        const before = docLines(view);
        const after = splitOut(before, p.block.start, idx);
        if (after) this.b.write(view, before, after);
      }));
    }
    m.addSeparator();
    m.addItem((i) => i.setTitle(t.remove).setIcon("trash-2").setWarning(true).onClick(() => {
      const before = docLines(view);
      this.b.write(view, before, removeImg(before, p.block.start, idx), { anchor: p.from });
    }));
    if (file) this.app.workspace.trigger("file-menu", m, file, "gogoga-image");
    return m;
  }

  /** 按选中状态给部件加 / 去掉工具条、手柄；框选范围盖住的块加高亮 */
  paint(view: EditorView, sel: Selected | null, blocks: BlockPos[]): void {
    const main = view.state.selection.main;
    for (const root of Array.from(view.contentDOM.querySelectorAll<HTMLElement>(":scope > .ggi-lp"))) {
      const p = this.posOf(view, root);
      const on = !!p && !!sel && sel.from === p.from;
      root.toggleClass("is-in-range", !!p && !main.empty && main.from <= p.from && main.to >= p.to);
      const had = root.hasClass("is-selected");
      const hadIdx = root.dataset.sel;
      root.toggleClass("is-selected", on);
      root.querySelectorAll(".ggi-cell").forEach((c, i) => c.toggleClass("is-selected", on && sel.idx === i));
      if (on === had && (!on || hadIdx === String(sel.idx)) && (!on || root.querySelector(".ggi-toolbar"))) {
        if (on) this.placeToolbar(view, root);
        continue;
      }
      root.querySelectorAll(".ggi-toolbar, .ggi-handle, .ggi-gap").forEach((x) => x.remove());
      delete root.dataset.sel;
      if (!on || !p) continue;
      root.dataset.sel = String(sel.idx);
      this.toolbar(view, root, p);
      this.handles(root, p);
      this.placeToolbar(view, root);
    }
    void blocks;
  }

  /** 图片顶到编辑区上沿、上面放不下工具条：放到图片下面 */
  private placeToolbar(view: EditorView, root: HTMLElement): void {
    const bar = root.querySelector<HTMLElement>(".ggi-toolbar");
    const fig = root.querySelector<HTMLElement>(".ggi-figure");
    if (!bar || !fig) return;
    const top = fig.getBoundingClientRect().top - bar.offsetHeight - 12;
    bar.toggleClass("is-below", top < view.scrollDOM.getBoundingClientRect().top);
  }

  private handles(root: HTMLElement, p: BlockPos): void {
    const cells = Array.from(root.querySelectorAll<HTMLElement>(".ggi-cell"));
    if (p.block.imgs.length === 1) {
      const c = cells[0];
      if (!c || c.hasClass("is-missing")) return;
      c.createDiv({ cls: "ggi-handle is-left" });
      c.createDiv({ cls: "ggi-handle is-right" });
      return;
    }
    cells.slice(0, -1).forEach((c, i) => {
      const g = c.createDiv({ cls: "ggi-gap", attr: { "data-i": String(i) } });
      setTooltip(g, t.resetCols, { placement: "top" });
    });
  }

  private toolbar(view: EditorView, root: HTMLElement, p: BlockPos): void {
    const bar = root.querySelector(".ggi-figure")!.createDiv({ cls: "ggi-toolbar" });
    bar.addEventListener("mousedown", (e) => {
      if (!(e.target as HTMLElement).closest("input")) e.preventDefault();
      e.stopPropagation();
    });
    const meta = p.block.meta;
    const row = p.block.imgs.length > 1;
    const btn = (icon: string, label: string, on: boolean, run: (ev: MouseEvent) => void): HTMLElement => {
      const b = bar.createEl("button", { cls: "ggi-tb-btn clickable-icon" + (on ? " is-active" : ""), attr: { "aria-label": label, type: "button" } });
      setIcon(b, icon);
      setTooltip(b, label, { placement: "top" });
      b.addEventListener("click", (ev) => {
        ev.preventDefault();
        run(ev);
      });
      return b;
    };
    const align = (a: Align) => () => this.setMeta(view, p, { a: a === "left" ? undefined : a, wrap: undefined });
    btn("align-left", t.alignLeft, !meta.wrap && (meta.a ?? "left") === "left", align("left"));
    btn("align-center", t.alignCenter, !meta.wrap && meta.a === "center", align("center"));
    btn("align-right", t.alignRight, !meta.wrap && meta.a === "right", align("right"));
    if (!row) {
      bar.createDiv({ cls: "ggi-tb-sep" });
      const wrap = (w: Wrap) => (ev: MouseEvent) => {
        if (meta.wrap === w) {
          // 已经是这一边：弹出段数选择
          const m = new Menu();
          m.addItem((i) => i.setTitle(t.wrapToHeading).setChecked(!meta.n).onClick(() => this.setMeta(view, p, { n: undefined })));
          for (const n of [1, 2, 3, 5]) m.addItem((i) => i.setTitle(t.wrapN(n)).setChecked(meta.n === n).onClick(() => this.setMeta(view, p, { n })));
          m.showAtMouseEvent(ev);
          return;
        }
        this.setMeta(view, p, { wrap: w, a: undefined });
      };
      btn("pilcrow-left", t.wrapLeft, meta.wrap === "left", wrap("left"));
      btn("pilcrow-right", t.wrapRight, meta.wrap === "right", wrap("right"));
    }
    bar.createDiv({ cls: "ggi-tb-sep" });
    btn("captions", t.caption, !!meta.cap, () => this.editCaption(view, root, p));
    const cur = view.state.field(this.b.selField)?.idx ?? 0;
    if (canEdit(imgFile(this.app, p.block.imgs[cur] ?? p.block.imgs[0], this.path(view)))) {
      btn("crop", t.editImage, false, () => this.edit(view, p, cur));
      btn("pencil-line", t.annotate, false, () => this.annotate(view, p, cur));
    }
    if (row && meta.cols) btn("columns-2", t.resetCols, false, () => this.setMeta(view, p, { cols: undefined }));
    btn("code", t.showSource, false, () => this.showSource(view, p));
    btn("more-horizontal", t.more, false, (ev) => {
      const sel = view.state.field(this.b.selField);
      this.menu(view, p, sel?.from === p.from ? sel.idx : 0).showAtMouseEvent(ev);
    });
  }

  /**
   * 显示源码：这一块原地换成一个文字框（图片行 + 注释行原文），可以直接改。
   * Esc、点别处都收起（⌘↩ 被 Obsidian 占了，只认 Ctrl+↩）：改过就写回（一步撤销），然后选中这张图；没改就直接变回图片。
   */
  showSource(view: EditorView, p: BlockPos): void {
    const root = this.rootOf(view, p.from);
    if (!root || root.querySelector(".ggi-src")) return;
    const orig = view.state.sliceDoc(p.from, p.to);
    root.addClass("is-source");
    const ta = root.createEl("textarea", { cls: "ggi-src", attr: { spellcheck: "false", "aria-label": t.showSource } });
    ta.value = orig;
    const fit = (): void => {
      // 先放开高度量出内容多高，再定下来
      ta.addClass("is-measuring");
      const h = ta.scrollHeight;
      ta.removeClass("is-measuring");
      ta.setCssProps({ height: `${h + 2}px` });
    };
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      const text = ta.value.replace(/\r\n?/g, "\n");
      ta.remove();
      root.removeClass("is-source");
      if (!view.dom.isConnected) return;
      // 这一块现在在哪：起点没动就按起点找，挪了就按原文找
      const doc = view.state.doc.toString();
      let from = view.state.sliceDoc(p.from, p.from + orig.length) === orig ? p.from : -1;
      if (from < 0) {
        const all: number[] = [];
        for (let i = doc.indexOf(orig); i >= 0; i = doc.indexOf(orig, i + 1)) all.push(i);
        from = all.length ? all.reduce((a, b) => (Math.abs(b - p.from) < Math.abs(a - p.from) ? b : a)) : -1;
      }
      if (from < 0) return;
      if (text !== orig) view.dispatch({ changes: { from, to: from + orig.length, insert: text }, userEvent: "input.image" });
      const b = this.blocksOf(view).find((x) => x.from === from);
      if (b) this.b.select(view, b, 0);
      else view.dispatch({ selection: { anchor: Math.min(from + text.length, view.state.doc.length) } });
      view.focus();
    };
    ta.addEventListener("input", fit);
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        finish();
      }
    });
    for (const ev of ["pointerdown", "mousedown", "click", "dblclick", "contextmenu", "copy", "cut", "paste"]) ta.addEventListener(ev, (e) => e.stopPropagation());
    ta.addEventListener("blur", () => window.setTimeout(finish, 0));
    fit();
    ta.focus();
    ta.setSelectionRange(orig.indexOf("\n") < 0 ? orig.length : orig.indexOf("\n"), orig.indexOf("\n") < 0 ? orig.length : orig.indexOf("\n"));
    // 测试用
    this.lastSource = ta;
  }

  lastSource: HTMLTextAreaElement | null = null;

  /** 在题注的位置放一个输入框：回车保存，Esc 取消，点别处也保存 */
  editCaption(view: EditorView, root: HTMLElement, p: BlockPos): void {
    const fig = root.querySelector<HTMLElement>(".ggi-figure");
    if (!fig || fig.querySelector(".ggi-cap-input")) return;
    const cap = fig.querySelector<HTMLElement>(".ggi-cap");
    cap?.addClass("is-hidden");
    const input = fig.createEl("input", { cls: "ggi-cap-input", attr: { type: "text", placeholder: t.captionPlaceholder } });
    input.value = p.block.meta.cap ?? "";
    let done = false;
    const finish = (save: boolean): void => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      input.remove();
      cap?.removeClass("is-hidden");
      if (save && v !== (p.block.meta.cap ?? "")) this.setMeta(view, p, { cap: v || undefined });
      view.focus();
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("mousedown", (e) => e.stopPropagation());
    input.focus();
    input.select();
  }
}

type Drop =
  | { kind: "row"; dst: BlockPos; i: number; side: Side; ok: boolean; rect: R }
  | { kind: "line"; line: number; ok: boolean; rect: R };
interface R {
  x: number;
  y: number;
  w: number;
  h: number;
}

function showDrop(mark: HTMLElement, d: Drop | null): void {
  mark.toggleClass("is-hidden", !d);
  if (!d) return;
  mark.toggleClass("is-bad", !d.ok);
  mark.style.setProperty("--x", `${d.rect.x}px`);
  mark.style.setProperty("--y", `${d.rect.y}px`);
  mark.style.setProperty("--w", `${d.rect.w}px`);
  mark.style.setProperty("--h", `${d.rect.h}px`);
  mark.setAttr("aria-label", d.ok ? "" : t.rowFull);
}

async function copyImage(shown: HTMLImageElement): Promise<void> {
  try {
    // 显示的可能是缩略图：复制原图
    const img = shown.dataset.full && shown.getAttribute("src") !== shown.dataset.full ? await loadSrc(shown.dataset.full) : shown;
    const c = createEl("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext("2d")!.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
    if (!blob) throw new Error("no blob");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    new Notice(t.copied);
  } catch (e) {
    console.error("gogoga-image: copy image failed", e);
    new Notice(t.copyFailed);
  }
}

function loadSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = src;
  });
}

/** 链接指向的路径（解码、去掉 #）：文件删了以后按它找原网址 */
function linkPath(img: { kind: string; target: string }): string {
  let p = img.target.split("#")[0];
  if (img.kind === "md")
    try {
      p = decodeURIComponent(p);
    } catch {
      /* 原样 */
    }
  return p;
}
