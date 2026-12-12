/**
 * 实时预览里图片块上的交互：点选、工具条、拖边改宽、拖缝改列宽、拖到别的图旁边并排、右键菜单、双击看大图。
 * 部件本身（live-preview.ts 的 BlockWidget）只负责画；这里给画出来的 DOM 挂事件、按选中状态加工具条和手柄。
 */

import type { StateField } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { type App, editorInfoField, FuzzySuggestModal, Menu, Notice, setIcon, setTooltip, type TFile } from "obsidian";
import { type Align, editMeta, applyEdits, findBlocks, toExpanded, type Img, parseImgLine, renderImg, retargetImg, setImgWidth, type Wrap } from "../core/blocks";
import { type Gallery, openImageViewer } from "../shared/image-viewer";
import { arrange, joinRow, MAX_ROW, mergeNext, mergeNextIsRow, moveTo, newRow, nextMergeable, removeImg, type Side, splitOut, type Where } from "../core/ops";
import { altCaption, blockId, MAX_GRID, placeBid, rowOfImg, rowsOf } from "../core/blocks";
import { t } from "../i18n";
import { type BlockPos, docLine, expanded, type Selected } from "./live-preview";
import { defaultAlign, imgFile, imgSrc, isCaptionAlt } from "./render";
import { AnnotateModal, type AnnotPrefs } from "./annotate-modal";
import { EditModal, quickGray, quickInvert, quickRotate, savedNotice } from "./edit-modal";
import { canEdit } from "./files";
import { hasBackup, restoreBackup } from "./backups";
import { originOf } from "./origins";
import { remoteLink } from "../core/remote";
import { recordEdit } from "./edit-history";
import { ResizeModal } from "./resize-modal";
import { PerspectiveModal } from "./perspective-modal";
import { copyBase64 } from "./files";

type WriteFn = (view: EditorView, before: string[], after: string[], selection?: { anchor: number }, select?: Selected | null) => void;

interface Bound {
  select: (view: EditorView, p: BlockPos, idx: number) => void;
  selField: StateField<Selected | null>;
  write: WriteFn;
}

/** 编辑器里我们画的部件：顶格的块是编辑区的直接子元素，列表图在列表那一行里 */
function roots(view: EditorView): HTMLElement[] {
  return Array.from(view.contentDOM.querySelectorAll<HTMLElement>(":scope > .ggi-lp, :scope > .cm-line .ggi-lp-list"));
}

/** 按块算的行（同一行挨着的几张图展开成并排）；写回由 write 换算回原文 */
function docLines(view: EditorView): string[] {
  return expanded(view.state.doc).lines;
}

const DRAG_START = 6;

export class WidgetHost {
  private b!: Bound;
  private heights = new WeakMap<object, number>();
  private blocksOf: (view: EditorView) => BlockPos[];

  /** 测试用：最近打开的编辑、标注弹窗 */
  lastModal: EditModal | AnnotateModal | ResizeModal | PerspectiveModal | null = null;
  /** 标注的颜色、粗细（记在设置里） */
  annotPrefs: () => AnnotPrefs = () => ({ color: "#e5373b", size: 1 });
  saveAnnotPrefs: (p: AnnotPrefs) => void = () => undefined;
  /** 下载一张网络图片存进库，把这篇笔记里指向它的链接换成本地图片（main 接上粘贴转存那套） */
  localizeOne: (note: TFile, url: string) => Promise<boolean> = () => Promise.resolve(false);

  constructor(readonly app: App, blocksOf: (view: EditorView) => BlockPos[]) {
    this.blocksOf = blocksOf;
  }

  /** 看大图时能切换的一组：这篇笔记里我们接管的所有图，按文件里的顺序（屏幕外没画出来的也算） */
  gallery(view: EditorView, p: BlockPos, idx: number): Gallery {
    const path = this.path(view);
    const items: Gallery["items"] = [];
    let index = 0;
    for (const b of findBlocks(docLines(view)))
      b.imgs.forEach((im, i) => {
        const src = imgSrc(this.app, im, path);
        if (!src) return;
        if (b.start === p.block.start && i === idx) index = items.length;
        items.push({ src, alt: im.alt });
      });
    return { items, index };
  }

  /** 裁剪、旋转、翻转这张图 */
  edit(view: EditorView, p: BlockPos, idx: number): void {
    const f = imgFile(this.app, p.block.imgs[idx], this.path(view));
    if (!canEdit(f)) return void new Notice(t.notEditable);
    this.lastModal = new EditModal(this.app, f, () => recordEdit(view, f.path));
    this.lastModal.open();
  }

  /** 改原图尺寸（文件变小，笔记里显示宽度不动） */
  resizeOriginal(view: EditorView, p: BlockPos, idx: number): void {
    const f = imgFile(this.app, p.block.imgs[idx], this.path(view));
    if (!canEdit(f)) return void new Notice(t.notEditable);
    this.lastModal = new ResizeModal(this.app, f, () => recordEdit(view, f.path));
    this.lastModal.open();
  }

  /** 透视校正（拍斜的幻灯片、白板拉正） */
  perspective(view: EditorView, p: BlockPos, idx: number): void {
    const f = imgFile(this.app, p.block.imgs[idx], this.path(view));
    if (!canEdit(f)) return void new Notice(t.notEditable);
    this.lastModal = new PerspectiveModal(this.app, f, () => recordEdit(view, f.path));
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
    after[i] = (img.prefix ?? "") + remoteLink(img.alt, size, url);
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
    for (const el of roots(view)) {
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
    // 捕获阶段：先于下面（和工具条、文字框里）拦住冒泡的那些处理，开着的菜单先关掉
    // 用 pointerdown：图片上按下时 preventDefault 了 pointerdown，浏览器就不再发兼容的 mousedown
    root.addEventListener("pointerdown", closeMenus, true);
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
      const p = this.posOf(view, root);
      openImageViewer(img, "ggi-lightbox", t.closeImage, undefined, p ? this.gallery(view, p, this.cellIndex(e.target as HTMLElement)) : undefined);
    });
    root.addEventListener("contextmenu", (e) => {
      const p = this.posOf(view, root);
      if (!p) return;
      e.preventDefault();
      const idx = this.cellIndex(e.target as HTMLElement);
      this.b.select(view, p, idx);
      this.menu(view, p, idx).showAtMouseEvent(e);
    });
    // ⌘ / Ctrl + 滚轮（触控板双指捏合也是这个）：单张图改宽度；停下来才写回，一次只记一步撤销
    root.addEventListener("wheel", (e) => this.onWheel(view, root, e), { passive: false });
    // 读到图片尺寸后部件高度变了：记下来，下次重建时当估计高度
    new ResizeObserver(() => {
      if (root.isConnected) this.heights.set(widget, root.offsetHeight);
    }).observe(root);
  }

  private wheelW = new WeakMap<HTMLElement, { w: number; w0: number; timer: number }>();

  private onWheel(view: EditorView, root: HTMLElement, e: WheelEvent): void {
    if (!(e.metaKey || e.ctrlKey) || e.deltaY === 0) return;
    const p = this.posOf(view, root);
    if (!p || p.block.imgs.length !== 1) return;
    const cell = root.querySelector<HTMLElement>(".ggi-cell");
    const img = cell?.querySelector("img");
    if (!cell || !img) return;
    e.preventDefault();
    e.stopPropagation();
    const line = p.block.list ? root.closest<HTMLElement>(".cm-line") : null;
    const max = line ? line.getBoundingClientRect().right - parseFloat(getComputedStyle(line).paddingRight || "0") - img.getBoundingClientRect().left : root.getBoundingClientRect().width;
    let st = this.wheelW.get(root);
    if (!st) {
      const w0 = img.getBoundingClientRect().width;
      st = { w: w0, w0, timer: 0 };
      this.wheelW.set(root, st);
    }
    // 鼠标滚轮一格 deltaY 约 100（放大缩小一成多），触控板捏合是一串小数
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    st.w = Math.max(32, Math.min(max, st.w * Math.exp(-dy * 0.0015)));
    cell.style.setProperty("--ggi-w", `${Math.round(st.w)}px`);
    cell.style.removeProperty("--ggi-h");
    window.clearTimeout(st.timer);
    const s = st;
    s.timer = window.setTimeout(() => {
      this.wheelW.delete(root);
      if (Math.abs(s.w - s.w0) < 2 || !view.dom.isConnected) return;
      const now = this.posOf(view, root);
      if (!now || now.block.imgs.length !== 1) return;
      const before = docLines(view);
      const img0 = now.block.imgs[0];
      const after = [...before];
      after[img0.line] = setImgWidth(img0, s.w);
      this.b.write(view, before, after, undefined, { from: now.from, idx: 0 });
    }, 400);
  }

  private cellIndex(el: HTMLElement): number {
    const c = el.closest<HTMLElement>(".ggi-cell");
    return c ? Number(c.dataset.i) || 0 : 0;
  }

  /**
   * 两块图片挨着（中间没有空行）时，点它们之间的缝：在下面这块前面插入一个空行，光标放进去（B 站反馈，像飞书）。
   * 图片在笔记第一行时，点它上沿也一样。缝只在这两种时候显示（styles.css），这里再按原文确认一次
   */
  private insertAbove(view: EditorView, root: HTMLElement, p: BlockPos, e: PointerEvent): void {
    e.preventDefault();
    const doc = view.state.doc;
    const line = doc.lineAt(p.from);
    if (line.from !== p.from) return;
    const above = line.number > 1 ? doc.line(line.number - 1) : null;
    if (above && (!root.previousElementSibling?.classList.contains("ggi-block") || above.text.trim() === "")) return;
    view.dispatch({ changes: { from: p.from, insert: "\n" }, selection: { anchor: p.from }, userEvent: "input.image", scrollIntoView: false });
    view.focus();
  }

  /** 按在图片块的空白处：左边空白放到前一行末尾、右边放到后一行开头；拖动时选文字 */
  private blankDown(view: EditorView, root: HTMLElement, p: BlockPos, e: PointerEvent): void {
    if (e.pointerType === "touch") return;
    e.preventDefault();
    e.stopPropagation();
    const fig = root.querySelector(".ggi-figure")?.getBoundingClientRect();
    const len = view.state.doc.length;
    // 列表图是行内部件，光标能停在它前后；普通图片块挪到前一行末尾、后一行开头
    const anchor = fig && e.clientX < fig.left ? (p.block.list || p.from === 0 ? p.from : p.from - 1) : p.block.list || p.to >= len ? p.to : p.to + 1;
    view.focus();
    view.dispatch({ selection: { anchor }, userEvent: "select.pointer", scrollIntoView: false });
    const doc = root.ownerDocument;
    // 挪过几像素才算拖选：按下后手抖一两像素（Windows 上按着不动也常来一次 pointermove）就从下一行开头选到图片前面，
    // 选区把图片包进去，像选中了图片、别的插件的文字格式条也冒出来（微信反馈 12-08）
    const x0 = e.clientX;
    const y0 = e.clientY;
    let dragging = false;
    const move = (ev: PointerEvent): void => {
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_START) return;
      dragging = true;
      const head = view.posAtCoords({ x: ev.clientX, y: ev.clientY }, false);
      view.dispatch({ selection: { anchor, head }, userEvent: "select.pointer", scrollIntoView: false });
    };
    const up = (): void => {
      doc.removeEventListener("pointermove", move, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
    };
    doc.addEventListener("pointermove", move, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", up, true);
  }

  private onDown(view: EditorView, root: HTMLElement, e: PointerEvent): void {
    const target = e.target as HTMLElement;
    if (target.closest(".ggi-toolbar, .ggi-cap-input, .ggi-src")) return;
    if (e.button !== 0) return;
    const p = this.posOf(view, root);
    if (!p) return;
    if (target.closest(".ggi-handle")) return this.resize(view, root, p, target.closest<HTMLElement>(".ggi-handle")!, e);
    if (target.closest(".ggi-gap")) return this.dragGap(view, root, p, target.closest<HTMLElement>(".ggi-gap")!, e);
    if (target.closest(".ggi-insert")) return this.insertAbove(view, root, p, e);
    // 点在图片这一行的空白处（图片左右两边）：不选中图片，像点在文字行尾一样放光标，按住拖就选文字（B 站 一长_：
    // 点空白也选中、工具条挡住上一行，没法从这里拖着多选）。题注在图片框里，点它还算选中
    if (isBlank(target)) return this.blankDown(view, root, p, e);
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
    // 点题注：直接改（B 站 全国學霸代表：原来要先选中图片、再点工具条上的题注按钮）
    const capEl = target.closest<HTMLElement>(".ggi-cap");
    if (capEl) {
      const cell = capEl.dataset.i !== undefined ? Number(capEl.dataset.i) : undefined;
      this.b.select(view, p, cell ?? idx);
      const again = this.posOf(view, root);
      if (again) this.editCaption(view, root, again, cell);
      return;
    }
    this.b.select(view, p, idx);
    // 列表图不能拖去并排、挪位置（并排要写注释，会打断列表）
    if (target.closest(".ggi-cell") && !p.block.list) this.maybeDrag(view, root, p, idx, e);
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
    let cell = hit?.closest<HTMLElement>(".ggi-lp:not(.ggi-lp-list) .ggi-cell") ?? null;
    // 不在图上、但在某一行图片的左右空白里：当作停在这一行离得最近那张的外侧（群友 花满楼：拖到图旁边空白处拼不上）
    let beside: Side | null = null;
    if (!cell) {
      const b = besideRow(view, x, y);
      if (b) ({ cell, side: beside } = b);
    }
    if (cell) {
      const root = cell.closest<HTMLElement>(".ggi-lp")!;
      const dst = this.posOf(view, root);
      if (!dst) return null;
      const i = Number(cell.dataset.i) || 0;
      const r = cell.getBoundingClientRect();
      const side: Side = beside ?? (x < r.left + r.width / 2 ? "before" : "after");
      const same = dst.from === src.from;
      // 并排、拼图的某一行：靠上下边（各四分之一，最多 28px）放下，自己单独成一行（多行拼图）
      const rowEl = cell.parentElement;
      if (dst.block.imgs.length >= 2 && rowEl) {
        const rr = rowEl.getBoundingClientRect();
        const band = Math.min(28, rr.height / 4);
        const where: Where | null = y < rr.top + band ? "above" : y > rr.bottom - band ? "below" : null;
        if (where) {
          const rows = rowsOf(dst.block.meta, dst.block.imgs.length);
          const row = rowOfImg(rows, i).r;
          if (same) {
            const rf = rowOfImg(rows, srcIdx).r;
            const at = where === "above" ? row : row + 1;
            if (rows[rf] === 1 && (at === rf || at === rf + 1)) return null;
          }
          const ok = same || dst.block.imgs.length < MAX_GRID;
          const fig = rowEl.parentElement!.getBoundingClientRect();
          return { kind: "newrow", dst, r: row, where, ok, rect: { x: fig.left, y: where === "above" ? rr.top - 3 : rr.bottom + 1, w: fig.width, h: 3 } };
        }
      }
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
    const at = toExpanded(expanded(doc), line.number - 1);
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
    else if (d.kind === "newrow") after = newRow(before, src.block.start, srcIdx, d.dst.block.start, d.r, d.where);
    else after = moveTo(before, src.block.start, srcIdx, d.line);
    if (!after) return;
    this.b.write(view, before, after);
    // 选中挪过去的那张
    const raw = src.block.imgs[srcIdx].raw;
    const near = d.kind === "line" ? d.line : d.dst.block.start;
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
    if (p.block.imgs.length > 1) return this.resizeRow(view, root, p, handle, e);
    const cell = root.querySelector<HTMLElement>(".ggi-cell");
    const img = cell?.querySelector("img");
    if (!cell || !img) return;
    const doc = root.ownerDocument;
    // 左右两条边、四个角（群友：多数软件拖角改大小，习惯了）。图片只存宽度、按比例缩放：
    // 拖角时横竖两个方向都算，取动得多的那个（竖着拖按宽高比换成宽度）
    const left = handle.hasClass("is-left") || handle.hasClass("is-tl") || handle.hasClass("is-bl");
    const vy = handle.hasClass("is-tl") || handle.hasClass("is-tr") ? -1 : handle.hasClass("is-bl") || handle.hasClass("is-br") ? 1 : 0;
    const center = root.hasClass("ggi-a-center") || (root.hasClass("ggi-a-auto") && defaultAlign(root) === "center");
    const box = img.getBoundingClientRect();
    const w0 = box.width;
    const ratio = box.height > 0 ? w0 / box.height : 1;
    // 列表图的部件和图一样宽：最大到这一行的右边
    const line = p.block.list ? root.closest<HTMLElement>(".cm-line") : null;
    const max = line ? line.getBoundingClientRect().right - parseFloat(getComputedStyle(line).paddingRight || "0") - img.getBoundingClientRect().left : root.getBoundingClientRect().width;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let w = w0;
    root.addClass("is-resizing");
    // 没写过宽度的图（刚粘进来的截图）格子上没有 has-w，--ggi-w 不起作用：拖的时候不跟手，松手才一下变小（B 站 全国學霸代表）
    const hadW = cell.hasClass("has-w");
    cell.addClass("has-w");
    const move = (ev: MouseEvent): void => {
      const byX = (ev.clientX - x0) * (left ? -1 : 1) * (center ? 2 : 1);
      // 竖着拖：图的上边不动，下边跟着鼠标走，不用像横向居中那样乘 2
      const byY = vy ? (ev.clientY - y0) * vy * ratio : 0;
      const dx = Math.abs(byY) > Math.abs(byX) ? byY : byX;
      w = Math.max(32, Math.min(max, w0 + dx));
      cell.style.setProperty("--ggi-w", `${Math.round(w)}px`);
      cell.style.removeProperty("--ggi-h");
    };
    const up = (): void => {
      doc.removeEventListener("pointermove", move, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
      root.removeClass("is-resizing");
      if (Math.abs(w - w0) < 2) {
        if (!hadW) {
          cell.removeClass("has-w");
          cell.style.removeProperty("--ggi-w");
        }
        return;
      }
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

  /**
   * 拖并排、拼图整组的角：整组等比缩放，存成注释里的 w（整组宽度）。最大到排满时的宽度（每张不超过原图），
   * 拖到最大就去掉 w（回到排满）
   */
  private resizeRow(view: EditorView, root: HTMLElement, p: BlockPos, handle: HTMLElement, e: PointerEvent): void {
    const fig = root.querySelector<HTMLElement>(".ggi-figure");
    if (!fig) return;
    const doc = root.ownerDocument;
    const left = handle.hasClass("is-tl") || handle.hasClass("is-bl");
    const vy = handle.hasClass("is-tl") || handle.hasClass("is-tr") ? -1 : 1;
    const center = root.hasClass("ggi-a-center") || (root.hasClass("ggi-a-auto") && defaultAlign(root) === "center");
    const w0 = fig.getBoundingClientRect().width;
    const rows = Array.from(fig.querySelectorAll<HTMLElement>(":scope > .ggi-imgs"));
    const h0 = rows.reduce((a, r) => a + r.getBoundingClientRect().height, 0);
    const ratio = h0 > 0 ? w0 / h0 : 1;
    // 排满时多宽：先去掉 w 量一下
    const had = fig.style.getPropertyValue("--ggi-row-w");
    fig.style.removeProperty("--ggi-row-w");
    const max = fig.getBoundingClientRect().width;
    if (had) fig.style.setProperty("--ggi-row-w", had);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let w = w0;
    root.addClass("is-resizing");
    const move = (ev: MouseEvent): void => {
      const byX = (ev.clientX - x0) * (left ? -1 : 1) * (center ? 2 : 1);
      const byY = (ev.clientY - y0) * vy * ratio;
      const dx = Math.abs(byY) > Math.abs(byX) ? byY : byX;
      w = Math.max(80, Math.min(max, w0 + dx));
      fig.style.setProperty("--ggi-row-w", `${Math.round(w)}px`);
    };
    const up = (): void => {
      doc.removeEventListener("pointermove", move, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
      root.removeClass("is-resizing");
      if (Math.abs(w - w0) < 2) return;
      const edit = editMeta(p.block, { w: w >= max - 2 ? undefined : Math.round(w) });
      if (!edit) return;
      const before = docLines(view);
      this.b.write(view, before, applyEdits(before, [edit]), undefined, { from: p.from, idx: 0 });
    };
    doc.addEventListener("pointermove", move, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", up, true);
  }

  /** 拖并排两张图之间的缝：左右两张一大一小，各自整张按比例缩放（不裁切）；双击恢复等高排满 */
  private dragGap(view: EditorView, root: HTMLElement, p: BlockPos, gap: HTMLElement, e: PointerEvent): void {
    e.preventDefault();
    e.stopPropagation();
    const i = Number(gap.dataset.i);
    const cells = Array.from(root.querySelectorAll<HTMLElement>(".ggi-cell"));
    const widths = cells.map((c) => c.getBoundingClientRect().width);
    const ratios = cells.map((c) => Number(c.dataset.ratio) || 1.5);
    // 拼图：每行各自按比例；cols 是整块每张一个，存的是在这一行里占的百分比
    const rowEl = cells[i]?.parentElement;
    const mine = cells.map((c) => c.parentElement === rowEl);
    const sumR = ratios.reduce((a, b, k) => a + (mine[k] ? b : 0), 0);
    const rowOf = (k: number) => cells[k]?.parentElement;
    const rowTotal = (arr: number[], k: number) => arr.reduce((a, b, j) => a + (rowOf(j) === rowOf(k) ? b : 0), 0);
    const doc = root.ownerDocument;
    const x0 = e.clientX;
    let next = widths;
    root.addClass("is-resizing");
    rowEl?.addClass("has-cols");
    const move = (ev: MouseEvent): void => {
      const pair = widths[i] + widths[i + 1];
      const a = Math.max(40, Math.min(pair - 40, widths[i] + ev.clientX - x0));
      next = [...widths];
      next[i] = a;
      next[i + 1] = pair - a;
      const total = next.reduce((s, x, k) => s + (mine[k] ? x : 0), 0);
      cells.forEach((c, k) => {
        if (!mine[k]) return;
        const grow = (next[k] / total) * sumR;
        c.style.setProperty("--ggi-grow", String(grow));
        c.style.setProperty("--ggi-ar", String(ratios[k]));
      });
    };
    const up = (): void => {
      doc.removeEventListener("pointermove", move, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
      root.removeClass("is-resizing");
      if (next === widths) return;
      this.setMeta(view, p, { cols: next.map((x, k) => Math.round((x / rowTotal(next, k)) * 1000) / 10) });
    };
    doc.addEventListener("pointermove", move, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", up, true);
  }

  /** 整块重排（排成拼图、合并）：写回后选中这一块的第一张 */
  private restructure(view: EditorView, fn: (lines: string[]) => string[] | null): void {
    const before = docLines(view);
    const after = fn(before);
    if (!after) return;
    this.b.write(view, before, after);
  }

  /** 改注释字段（选中状态留着） */
  setMeta(view: EditorView, p: BlockPos, patch: Parameters<typeof editMeta>[1]): void {
    const edit = editMeta(p.block, patch);
    if (!edit) return;
    const before = docLines(view);
    const sel = view.state.field(this.b.selField);
    this.b.write(view, before, applyEdits(before, [edit]), undefined, { from: p.from, idx: sel?.from === p.from ? sel.idx : 0 });
  }

  /** 题注写进单张图的替代文字，注释里的 cap 去掉（一步撤回） */
  private setAltCaption(view: EditorView, p: BlockPos, alt: string): void {
    const before = docLines(view);
    const img = p.block.imgs[0];
    const edit = p.block.meta.cap !== undefined ? editMeta(p.block, { cap: undefined }) : null;
    const after = edit ? applyEdits(before, [edit]) : before.slice();
    if (before[img.line] !== img.raw) return;
    // 链接里写的对齐（Image Captions 的 |right）renderImg 不写，跟在替代文字后面留着
    after[img.line] = renderImg({ ...img, alt: [alt, img.align].filter((x) => x).join("|") });
    if (after.join("\n") === before.join("\n")) return;
    const sel = view.state.field(this.b.selField);
    this.b.write(view, before, after, undefined, { from: p.from, idx: sel?.from === p.from ? sel.idx : 0 });
  }

  /** 复制这一块的引用链接；还没有块 id 就生成一个写进去（⌘Z 能撤回） */
  copyRef(view: EditorView, p: BlockPos, idx: number): string | null {
    const note = this.app.vault.getFileByPath(this.path(view));
    if (!note) return null;
    let id = blockId(p.block);
    if (!id) {
      const doc = view.state.doc.toString();
      do id = Math.random().toString(36).slice(2, 8);
      while (doc.includes(`^${id}`));
      const before = docLines(view);
      const after = before.slice();
      const placed = placeBid(p.block.imgs.map((im) => before[im.line]), id);
      p.block.imgs.forEach((im, k) => (after[im.line] = placed[k]));
      this.b.write(view, before, after, undefined, { from: p.from, idx });
    }
    const link = `![[${this.app.metadataCache.fileToLinktext(note, "", true)}#^${id}]]`;
    void navigator.clipboard.writeText(link).then(() => new Notice(t.refCopied));
    return link;
  }

  /**
   * 右键菜单：Obsidian 原生图片菜单的各项都保留（同样的文字、分组、顺序：复制图片、替换、移除、重置大小、
   * 打开 / 重命名 / 别的插件挂在文件菜单上的项、删除图片），我们自己的项放在原生「图片」一组后面。
   * 用的都是公开接口：handleLinkContextMenu（打开、重命名，并触发 file-menu）、promptForDeletion（按 Obsidian 的删除设置进回收站）
   */
  private menu(view: EditorView, p: BlockPos, idx: number): Menu {
    const m = new Menu();
    (m as Menu & { addSections?: (s: string[]) => Menu }).addSections?.(["title", "image", "ggi-view", "ggi-edit", "ggi-layout"]);
    const img = p.block.imgs[idx];
    const sourcePath = this.path(view);
    const file = imgFile(this.app, img, sourcePath);
    const el = this.rootOf(view, p.from)?.querySelectorAll(".ggi-cell")[idx]?.querySelector("img");
    const lines = (): string[] => docLines(view);
    // 原生「图片」一组
    if (el) m.addItem((i) => i.setSection("image").setTitle(obsidianText("interface.menu.copy-image", t.copyImage)).setIcon("lucide-copy").onClick(() => void copyImage(this.app, file, el)));
    if (file) m.addItem((i) => i.setSection("image").setTitle(obsidianText("plugins.canvas.action-swap-file", t.swapImage)).setIcon("lucide-arrow-left-right").onClick(() => this.swap(view, img, sourcePath)));
    m.addItem((i) =>
      i
        .setSection("image")
        .setTitle(obsidianText("editor.menu.remove-image", t.remove))
        .setIcon("lucide-image-minus")
        .onClick(() => this.removeAt(view, img)),
    );
    // 并排、拼图：拖过整组的角才有（菜单别变长）
    if (p.block.imgs.length > 1 && p.block.meta.w) {
      m.addItem((i) =>
        i
          .setSection("image")
          .setTitle(obsidianText("editor.menu.reset-size", t.resetSize))
          .setIcon("lucide-rotate-ccw")
          .onClick(() => {
            const edit = editMeta(p.block, { w: undefined });
            if (!edit) return;
            const before = lines();
            this.b.write(view, before, applyEdits(before, [edit]), undefined, { from: p.from, idx });
          }),
      );
    }
    if (p.block.imgs.length === 1) {
      m.addItem((i) =>
        i
          .setSection("image")
          .setTitle(obsidianText("editor.menu.reset-size", t.resetSize))
          .setIcon("lucide-rotate-ccw")
          .setDisabled(img.width === undefined)
          .onClick(() => {
            if (img.width === undefined) return;
            const before = lines();
            const i0 = findLine(before, img);
            if (i0 < 0) return;
            const after = before.slice();
            after[i0] = setImgWidth(img, null);
            this.b.write(view, before, after, undefined, { from: p.from, idx });
          }),
      );
    }
    // 我们的
    if (el) m.addItem((i) => i.setSection("ggi-view").setTitle(t.view).setIcon("maximize-2").onClick(() => openImageViewer(el, "ggi-lightbox", t.closeImage, undefined, this.gallery(view, p, idx))));
    m.addItem((i) => i.setSection("ggi-view").setTitle(t.showSource).setIcon("code").onClick(() => this.showSource(view, p)));
    if (file)
      m.addItem((i) =>
        i
          .setSection("ggi-view")
          .setTitle(t.copyBase64)
          .setIcon("binary")
          .onClick(() => void copyBase64(this.app, file).then((ok) => new Notice(ok ? t.copied : t.copyFailed))),
      );
    // 网络图片：复制链接、下载到库里（换成本地链接，⌘Z 撤回）
    const web = !file && img.kind === "md" && /^https?:\/\//i.test(img.target) ? img.target : null;
    if (web) {
      m.addItem((i) => i.setSection("ggi-view").setTitle(t.copyImageLink).setIcon("link").onClick(() => void navigator.clipboard.writeText(web).then(() => new Notice(t.copied))));
      const note = this.app.vault.getFileByPath(sourcePath);
      if (note) m.addItem((i) => i.setSection("ggi-edit").setTitle(t.downloadImage).setIcon("download").onClick(() => void this.localizeOne(note, web)));
    }
    m.addItem((i) =>
      i
        .setSection("ggi-view")
        .setTitle(t.copyMarkdown)
        .setIcon("file-code")
        .onClick(() => {
          void navigator.clipboard.writeText(p.block.imgs.length > 1 ? img.raw : view.state.sliceDoc(p.from, p.to)).then(() => new Notice(t.copied));
        }),
    );
    // 在别的笔记里引用这一块（B 站 groveree）：块 id 写在最后一张图的行尾，复制 ![[笔记#^id]]
    if (!p.block.list)
      m.addItem((i) =>
        i
          .setSection("ggi-view")
          .setTitle(p.block.imgs.length > 1 ? t.copyGroupRef : t.copyBlockRef)
          .setIcon("link-2")
          .onClick(() => this.copyRef(view, p, idx)),
      );
    if (canEdit(file)) {
      m.addItem((i) => i.setSection("ggi-edit").setTitle(t.editImage).setIcon("crop").onClick(() => this.edit(view, p, idx)));
      for (const [dir, title, icon] of [[-1, t.rotateLeft, "rotate-ccw"], [1, t.rotateRight, "rotate-cw"]] as const)
        m.addItem((i) =>
          i
            .setSection("ggi-edit")
            .setTitle(title)
            .setIcon(icon)
            .onClick(() => void quickRotate(this.app, file, dir).then((ok) => ok && recordEdit(view, file.path))),
        );
      m.addItem((i) =>
        i
          .setSection("ggi-edit")
          .setTitle(t.invert)
          .setIcon("contrast")
          .onClick(() => void quickInvert(this.app, file).then((ok) => ok && recordEdit(view, file.path))),
      );
      m.addItem((i) =>
        i
          .setSection("ggi-edit")
          .setTitle(t.grayscale)
          .setIcon("droplet-off")
          .onClick(() => void quickGray(this.app, file).then((ok) => ok && recordEdit(view, file.path))),
      );
      m.addItem((i) => i.setSection("ggi-edit").setTitle(t.annotate).setIcon("pencil-line").onClick(() => this.annotate(view, p, idx)));
      m.addItem((i) => i.setSection("ggi-edit").setTitle(t.resizeTitle).setIcon("scaling").onClick(() => this.resizeOriginal(view, p, idx)));
      m.addItem((i) => i.setSection("ggi-edit").setTitle(t.perspective).setIcon("scan").onClick(() => this.perspective(view, p, idx)));
      if (hasBackup(file))
        m.addItem((i) =>
          i
            .setSection("ggi-edit")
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
    if (!p.block.list)
      m.addItem((i) =>
        i
          .setSection("ggi-layout")
          .setTitle(t.invertDark)
          .setIcon("contrast")
          .setChecked(!!p.block.meta.inv)
          .onClick(() => this.setMeta(view, p, { inv: p.block.meta.inv ? undefined : true })),
      );
    if (p.block.meta.wrap) m.addItem((i) => i.setSection("ggi-layout").setTitle(t.unwrap).setIcon("pilcrow").onClick(() => this.setMeta(view, p, { wrap: undefined, n: undefined })));
    if (p.block.imgs.length > 1) {
      m.addItem((i) =>
        i
          .setSection("ggi-layout")
          .setTitle(t.captionRow)
          .setIcon("captions")
          .onClick(() => {
            const root = this.rootOf(view, p.from);
            if (root) this.editCaption(view, root, p);
          }),
      );
      m.addItem((i) =>
        i
          .setSection("ggi-layout")
          .setTitle(t.splitOut)
          .setIcon("ungroup")
          .onClick(() => {
            const before = lines();
            const after = splitOut(before, p.block.start, idx);
            if (after) this.b.write(view, before, after);
          }),
      );
    }
    // 多行拼图：按每行几张重排；拼图排回一行；和下面隔着空行的图片合成一块
    const n = p.block.imgs.length;
    if (n >= 3) {
      const now = rowsOf(p.block.meta, n);
      for (const per of [2, 3, 4]) {
        if (per >= n) continue;
        const want = Array.from({ length: Math.ceil(n / per) }, (_v, k) => Math.min(per, n - k * per));
        if (want.length === now.length && want.every((x, k) => x === now[k])) continue;
        m.addItem((i) => i.setSection("ggi-layout").setTitle(t.gridPer(per)).setIcon("layout-grid").onClick(() => this.restructure(view, (ls) => arrange(ls, p.block.start, per))));
      }
    }
    if (n >= 2 && n <= MAX_ROW && rowsOf(p.block.meta, n).length > 1)
      m.addItem((i) => i.setSection("ggi-layout").setTitle(t.gridOneRow).setIcon("columns-3").onClick(() => this.restructure(view, (ls) => arrange(ls, p.block.start, MAX_ROW))));
    if (!p.block.list && nextMergeable(lines(), p.block.start))
      m.addItem((i) => i.setSection("ggi-layout").setTitle(mergeNextIsRow(lines(), p.block.start) ? t.mergeBelowRow : t.mergeBelow).setIcon(mergeNextIsRow(lines(), p.block.start) ? "columns-3" : "layout-grid").onClick(() => this.restructure(view, (ls) => mergeNext(ls, p.block.start))));
    const origin = img.kind === "wiki" || !/^[a-z][a-z0-9+.-]*:/i.test(img.target) ? originOf(linkPath(img), file) : undefined;
    if (origin) m.addItem((i) => i.setSection("ggi-layout").setTitle(t.backToRemote).setIcon("globe").onClick(() => this.toRemote(view, img.line, img.raw, origin)));
    // 原生：在新标签页打开、重命名……（并触发 file-menu，别的插件挂的项也在）
    if (file) this.app.workspace.handleLinkContextMenu(m, file.path, sourcePath);
    // 原生「删除图片」：文件按 Obsidian 的删除设置删掉（确认框、系统回收站或库里的 .trash），再把这里的引用去掉
    if (file) {
      m.addItem((i) =>
        i
          .setSection("danger")
          .setTitle(obsidianText("editor.menu.delete-image", t.deleteImage))
          .setIcon("lucide-trash-2")
          .setWarning(true)
          .onClick(async () => {
            if (await this.app.fileManager.promptForDeletion(file)) this.removeAt(view, img);
          }),
      );
    }
    return m;
  }

  /** 去掉这张图的引用（并排里只去掉这一张）；按原文找它现在在哪一行（菜单弹出后笔记可能改过） */
  private removeAt(view: EditorView, img: Img): void {
    if (!view.dom.isConnected) return;
    const before = docLines(view);
    const i = findLine(before, img);
    if (i < 0) return;
    const b = findBlocks(before).find((x) => i >= x.start && i < x.end);
    if (!b) return;
    const from = docLine(view.state.doc, b.start).from;
    this.b.write(view, before, removeImg(before, b.start, i - b.start), { anchor: from });
  }

  /** 原生「替换」：选库里的另一张图，换掉这一行的链接（宽度、替代文字不变；链接格式按 Obsidian 的设置） */
  private swap(view: EditorView, img: Img, sourcePath: string): void {
    new ImagePicker(this.app, (f) => {
      if (!view.dom.isConnected) return;
      const before = docLines(view);
      const i = findLine(before, img);
      if (i < 0) return;
      const link = "!" + this.app.fileManager.generateMarkdownLink(f, sourcePath);
      const fresh = parseImgLine(link, i);
      if (!fresh) return;
      const after = before.slice();
      after[i] = renderImg({ ...fresh, alt: img.alt, width: img.width, height: img.height, prefix: img.prefix });
      this.b.write(view, before, after);
    }).open();
  }

  /** 按选中状态给部件加 / 去掉工具条、手柄；框选范围盖住的块加高亮 */
  paint(view: EditorView, sel: Selected | null, blocks: BlockPos[]): void {
    const main = view.state.selection.main;
    for (const root of roots(view)) {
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
    const cells = root.querySelectorAll<HTMLElement>(".ggi-cell");
    const cell = cells.length > 1 ? cells[Number(root.dataset.sel ?? 0)] : undefined;
    if (!cell) {
      bar.removeClass("is-at-cell");
      const top = fig.getBoundingClientRect().top - bar.offsetHeight - 12;
      bar.toggleClass("is-below", top < view.scrollDOM.getBoundingClientRect().top);
      return;
    }
    // 并排、拼图：工具条对着选中的那一张（以前固定在整块左上角，看着像在操作第一张）
    const f = fig.getBoundingClientRect();
    const c = cell.getBoundingClientRect();
    const w = bar.offsetWidth;
    const h = bar.offsetHeight;
    const left = Math.max(0, Math.min(c.left + c.width / 2 - w / 2 - f.left, f.width - w));
    const below = c.top - h - 12 < view.scrollDOM.getBoundingClientRect().top;
    bar.addClass("is-at-cell");
    bar.removeClass("is-below");
    bar.style.left = `${left}px`;
    bar.style.top = `${below ? c.bottom - f.top + 8 : c.top - f.top - h - 8}px`;
  }

  private handles(root: HTMLElement, p: BlockPos): void {
    const cells = Array.from(root.querySelectorAll<HTMLElement>(".ggi-cell"));
    if (p.block.imgs.length === 1) {
      const c = cells[0];
      if (!c || c.hasClass("is-missing")) return;
      c.createDiv({ cls: "ggi-handle is-left" });
      c.createDiv({ cls: "ggi-handle is-right" });
      for (const k of ["tl", "tr", "bl", "br"]) c.createDiv({ cls: `ggi-handle is-corner is-${k}` });
      return;
    }
    // 整组的四个角：拖了等比缩放整组（B 站 HoはLeroi：单张能拖角，排成一行后不行，图会被拉得很大）
    const rowEls = Array.from(root.querySelectorAll<HTMLElement>(".ggi-figure > .ggi-imgs"));
    if (rowEls.length) {
      for (const k of ["tl", "tr"]) rowEls[0].createDiv({ cls: `ggi-handle is-corner is-row is-${k}` });
      for (const k of ["bl", "br"]) rowEls[rowEls.length - 1].createDiv({ cls: `ggi-handle is-corner is-row is-${k}` });
    }
    // 缝只在同一行的两张之间（拼图里每行最后一张后面没有）
    cells.forEach((c, i) => {
      if (c.nextElementSibling?.hasClass("ggi-cell") !== true) return;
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
    // 列表图：对齐、环绕、题注要在图片下面写一行注释，会打断列表：灰掉，悬停说原因
    const off = (icon: string, label: string): void => {
      const b = bar.createEl("button", { cls: "ggi-tb-btn clickable-icon is-disabled", attr: { "aria-label": label, "aria-disabled": "true", type: "button" } });
      setIcon(b, icon);
      setTooltip(b, `${label}：${t.listNoLayout}`, { placement: "top" });
      b.addEventListener("click", (ev) => {
        ev.preventDefault();
        new Notice(t.listNoLayout);
      });
    };
    if (p.block.list) {
      off("align-left", t.alignLeft);
      off("align-center", t.alignCenter);
      off("align-right", t.alignRight);
      bar.createDiv({ cls: "ggi-tb-sep" });
      off("pilcrow-left", t.wrapLeft);
      off("pilcrow-right", t.wrapRight);
      bar.createDiv({ cls: "ggi-tb-sep" });
      off("captions", t.caption);
    }
    // 默认对齐一般是左；主题可以改成居中（--ggi-default-align）。点的就是现在的对齐：不动；点默认那种：跟着默认走（不写）
    const def = defaultAlign(root);
    const curA = meta.a ?? def;
    const align = (a: Align) => () => {
      if (!meta.wrap && a === curA) return;
      this.setMeta(view, p, { a: a === def ? undefined : a, wrap: undefined });
    };
    if (!p.block.list) {
      btn("align-left", t.alignLeft, !meta.wrap && curA === "left", align("left"));
      btn("align-center", t.alignCenter, !meta.wrap && curA === "center", align("center"));
      btn("align-right", t.alignRight, !meta.wrap && curA === "right", align("right"));
    }
    if (!row && !p.block.list) {
      bar.createDiv({ cls: "ggi-tb-sep" });
      const wrap = (w: Wrap) => (ev: MouseEvent) => {
        if (meta.wrap === w) {
          // 已经是这一边：弹出取消环绕、段数选择
          const m = new Menu();
          m.addItem((i) => i.setTitle(t.unwrap).setIcon("pilcrow").onClick(() => this.setMeta(view, p, { wrap: undefined, n: undefined })));
          m.addSeparator();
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
    const cur = view.state.field(this.b.selField)?.idx ?? 0;
    if (!p.block.list) {
      bar.createDiv({ cls: "ggi-tb-sep" });
      // 并排时改选中那张图自己的题注；整行题注在右键菜单里
      if (row) btn("captions", t.captionCell, !!meta.caps?.[cur]?.trim(), () => this.editCaption(view, root, p, cur));
      else btn("captions", t.caption, !!meta.cap, () => this.editCaption(view, root, p));
    }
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

  /** 在题注的位置放一个输入框：回车保存，Esc 取消，点别处也保存。cell 给了是并排里第几张图自己的题注 */
  editCaption(view: EditorView, root: HTMLElement, p: BlockPos, cell?: number): void {
    const fig = root.querySelector<HTMLElement>(".ggi-figure");
    if (!fig || fig.querySelector(".ggi-cap-input")) return;
    const n = p.block.imgs.length;
    const own = cell !== undefined && n > 1;
    const caps = own ? (p.block.meta.caps?.length === n ? [...p.block.meta.caps] : p.block.imgs.map(() => "")) : [];
    const cap = own ? fig.querySelector<HTMLElement>(`:scope > .ggi-caps > .ggi-cap[data-i="${cell}"]`) : fig.querySelector<HTMLElement>(":scope > .ggi-cap");
    cap?.addClass("is-hidden");
    const input = fig.createEl("input", { cls: "ggi-cap-input", attr: { type: "text", placeholder: own ? t.captionCellPlaceholder(cell + 1) : t.captionPlaceholder } });
    // 并排时每张的题注框放在题注那一行里、对着那张图
    if (own && cap) {
      cap.after(input);
      input.style.setProperty("--ggi-grow", cap.style.getPropertyValue("--ggi-grow"));
    } else if (own && root.hasClass("ggi-grid")) {
      // 多行拼图还没有题注：框放在这张图那一行的下面
      const row = fig.querySelector<HTMLElement>(`:scope > .ggi-imgs > .ggi-cell[data-i="${cell}"]`)?.parentElement;
      row?.after(input);
    }
    // 「把替代文字当题注」开着、单张图：题注就是链接里的替代文字（#11，兼容 Image Captions）。
    // 框里先填它（注释里另存过一份时以注释为准，和显示的一样），保存时写回替代文字、注释里那份去掉，只留一份
    const img0 = p.block.imgs[0];
    const altMode = !own && n === 1 && isCaptionAlt();
    const old = own ? caps[cell] : (p.block.meta.cap ?? (altMode ? img0.alt : ""));
    input.value = old;
    let done = false;
    const finish = (save: boolean): void => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      input.remove();
      cap?.removeClass("is-hidden");
      if (save && v !== old.trim()) {
        const alt = altMode ? altCaption(v) : null;
        if (own) {
          caps[cell] = v;
          this.setMeta(view, p, { caps: caps.some((c) => c.trim()) ? caps : undefined });
        } else if (alt !== null) this.setAltCaption(view, p, alt);
        else this.setMeta(view, p, { cap: v || undefined });
      }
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
  | { kind: "newrow"; dst: BlockPos; r: number; where: Where; ok: boolean; rect: R }
  | { kind: "line"; line: number; ok: boolean; rect: R };
interface R {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** (x, y) 落在某一行图片的高度里、在图片左右的空白处：返回这一行最左或最右那张和放在它哪一边 */
function besideRow(view: EditorView, x: number, y: number): { cell: HTMLElement; side: Side } | null {
  const box = view.contentDOM.getBoundingClientRect();
  if (x < box.left || x > box.right) return null;
  for (const row of Array.from(view.dom.querySelectorAll<HTMLElement>(".ggi-lp:not(.ggi-lp-list) .ggi-imgs"))) {
    const rr = row.getBoundingClientRect();
    if (y < rr.top || y > rr.bottom) continue;
    const cells = Array.from(row.querySelectorAll<HTMLElement>(":scope > .ggi-cell"));
    if (!cells.length) continue;
    const first = cells[0];
    const last = cells[cells.length - 1];
    if (x < first.getBoundingClientRect().left) return { cell: first, side: "before" };
    if (x > last.getBoundingClientRect().right) return { cell: last, side: "after" };
  }
  return null;
}

function showDrop(mark: HTMLElement, d: Drop | null): void {
  mark.toggleClass("is-hidden", !d);
  if (!d) return;
  mark.toggleClass("is-bad", !d.ok);
  mark.style.setProperty("--x", `${d.rect.x}px`);
  mark.style.setProperty("--y", `${d.rect.y}px`);
  mark.style.setProperty("--w", `${d.rect.w}px`);
  mark.style.setProperty("--h", `${d.rect.h}px`);
  mark.setAttr("aria-label", d.ok ? "" : d.kind === "newrow" ? t.gridFull : t.rowFull);
}

/** Obsidian 自己的界面文字（和原生菜单一字不差，跟着 Obsidian 的语言）；拿不到用我们的 */
export function obsidianText(key: string, fallback: string): string {
  try {
    const i18 = (window as unknown as { i18next?: { t(k: string): unknown } }).i18next;
    const s = i18?.t(key);
    if (typeof s === "string" && s && s !== key) return s;
  } catch {
    /* 用我们的 */
  }
  return fallback;
}

/** 这张图现在在哪一行：原来那行没变就是它，否则按原文找；找不到 -1 */
function findLine(lines: string[], img: Img): number {
  return lines[img.line] === img.raw ? img.line : lines.indexOf(img.raw);
}

const PICK_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);

/** 选库里的一张图（原生「替换」用的那种搜索框） */
class ImagePicker extends FuzzySuggestModal<TFile> {
  constructor(app: App, private readonly pick: (f: TFile) => void) {
    super(app);
    this.setPlaceholder(t.swapPlaceholder);
  }

  getItems(): TFile[] {
    return this.app.vault.getFiles().filter((f) => PICK_EXT.has(f.extension.toLowerCase()));
  }

  getItemText(f: TFile): string {
    return f.path;
  }

  onChooseItem(f: TFile): void {
    this.pick(f);
  }
}

/**
 * Obsidian 的菜单靠窗口上冒泡的 mousedown / click 判断「点了外面」来关。部件上按下时要 stopPropagation
 * （不然编辑器再按指针放一次光标），菜单就收不到，开着菜单点下一张图时菜单一直不关。
 * 这里替它补一次：页面上开着菜单，就在 body 上发一个 mousedown（点在菜单外面），菜单自己关掉。
 */
function closeMenus(e: PointerEvent): void {
  const doc = (e.target as Node | null)?.ownerDocument;
  if (!doc?.body.querySelector(".menu")) return;
  doc.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: doc.defaultView, clientX: e.clientX, clientY: e.clientY, button: e.button }));
}

/**
 * 右键「复制图片」：库里的图片直接读文件，转成 PNG 放进剪贴板。
 * 以前从页面上显示的那张画到 canvas：库里图片的地址（app://…）和页面不同源，canvas 被当成「跨源污染」，导出 PNG 报错，
 * 提示「复制失败」（群友 12-07）。读文件得到的 blob 是同源的，没有这个问题；网络图片还按原来的办法
 */
export async function copyImage(app: App, file: TFile | null, shown: HTMLImageElement): Promise<void> {
  try {
    let blob: Blob | null = null;
    if (file) {
      const type = MIME[file.extension.toLowerCase()] ?? "image/png";
      const raw = new Blob([await app.vault.readBinary(file)], { type });
      blob = type === "image/png" ? raw : await toPng(raw);
    } else {
      // 显示的可能是缩略图：复制原图
      const img = shown.dataset.full && shown.getAttribute("src") !== shown.dataset.full ? await loadSrc(shown.dataset.full) : shown;
      blob = await drawPng(img, img.naturalWidth, img.naturalHeight);
    }
    if (!blob) throw new Error("no blob");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    new Notice(t.copied);
  } catch (e) {
    console.error("gogoga-image: copy image failed", e);
    new Notice(t.copyFailed);
  }
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml", avif: "image/avif" };

/** 别的格式先画成 PNG（剪贴板只认 PNG）：blob: 地址和页面同源，canvas 能导出 */
async function toPng(blob: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadSrc(url);
    return await drawPng(img, img.naturalWidth || 1, img.naturalHeight || 1);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function drawPng(img: CanvasImageSource, w: number, h: number): Promise<Blob | null> {
  const c = createEl("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.drawImage(img, 0, 0, w, h);
  return await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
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

/** 点的是图片块里图片框外面的空白（单图左右两边、并排整块的外边） */
function isBlank(el: HTMLElement): boolean {
  return !!el.closest(".ggi-lp") && !el.closest(".ggi-figure, .ggi-insert, .ggi-toolbar, .ggi-handle, .ggi-gap, .ggi-src, .ggi-cap-input");
}
