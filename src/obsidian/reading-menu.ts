/**
 * 阅读视图里右键图片的菜单（#3）：以前只有没加注释的本地单图有 Obsidian 原生的文件菜单，
 * 我们排过版的块、网络图片右键什么都没有。现在阅读视图里的图片都用这个菜单：
 * - 复制图片、看大图（能左右切到这篇的其它图）
 * - 本地图：复制为 Base64、编辑 / 旋转 / 标注 / 调整原图尺寸 / 透视校正 / 恢复编辑前的版本，再加原生的那些项
 *   （在新标签页打开、重命名、在系统里显示……走 handleLinkContextMenu，别的插件挂在 file-menu 上的也在）
 * - 网络图片：复制图片链接、下载到本地（换成本地链接）
 * 只改笔记排版的项（显示源码、对齐、题注……）只在编辑模式里有。
 */

import { type App, Menu, MarkdownView, Notice, TFile } from "obsidian";
import { parseImgLine, retargetImg } from "../core/blocks";
import { type Gallery, openImageViewer } from "../core/image-viewer";
import { t } from "../i18n";
import { AnnotateModal } from "./annotate-modal";
import { hasBackup, restoreBackup } from "./backups";
import { EditModal, quickRotate, savedNotice } from "./edit-modal";
import { canEdit, copyBase64 } from "./files";
import { PerspectiveModal } from "./perspective-modal";
import { imgFile } from "./render";
import { ResizeModal } from "./resize-modal";
import { copyImage, obsidianText, type WidgetHost } from "./widget";

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "heic", "tif", "tiff"]);

export interface ReadingMenuHost {
  app: App;
  enabled(): boolean;
  widgets: WidgetHost;
}

/** 右键落在阅读视图的哪张图上：图、所在的 Markdown 视图；不是就 null */
function hit(app: App, e: MouseEvent): { img: HTMLImageElement; view: MarkdownView } | null {
  const img = (e.target as HTMLElement | null)?.closest?.("img");
  if (!img?.instanceOf(HTMLImageElement)) return null;
  const preview = img.closest(".markdown-reading-view .markdown-preview-view");
  if (!preview) return null;
  let found: MarkdownView | null = null;
  app.workspace.iterateAllLeaves((l) => {
    if (!found && l.view instanceof MarkdownView && l.view.getMode() === "preview" && l.view.containerEl.contains(img)) found = l.view;
  });
  return found ? { img, view: found } : null;
}

/** 这张图是库里哪个文件：原生嵌入看外层的 src，别的（我们画的块、Markdown 链接）按资源地址对回去 */
export function fileOfImg(app: App, img: HTMLImageElement, sourcePath: string): TFile | null {
  const embed = img.closest(".internal-embed")?.getAttribute("src");
  if (embed) {
    const f = app.metadataCache.getFirstLinkpathDest(embed.split("#")[0], sourcePath);
    if (f instanceof TFile) return f;
  }
  const src = (img.dataset.full || img.getAttribute("src") || "").split("?")[0];
  if (!/^app:\/\//i.test(src)) return null;
  for (const f of app.vault.getFiles()) {
    if (!IMAGE_EXT.has(f.extension.toLowerCase())) continue;
    if (app.vault.getResourcePath(f).split("?")[0] === src) return f;
  }
  return null;
}

/** 网络图片的地址（http / https）；不是返回 null */
function webUrl(img: HTMLImageElement): string | null {
  const src = img.dataset.full || img.getAttribute("src") || "";
  return /^https?:\/\//i.test(src) ? src : null;
}

/** 看大图的一组：这个阅读视图里正文的图片，按页面顺序 */
function galleryOf(view: MarkdownView, img: HTMLImageElement): Gallery {
  const all = Array.from(view.containerEl.querySelectorAll<HTMLImageElement>(".markdown-reading-view .markdown-preview-view img")).filter(
    (x) => !x.closest(".callout-icon, .ggi-toolbar") && (x.getAttribute("src") || "") !== "",
  );
  const items = all.map((x) => ({ src: x.dataset.full || x.currentSrc || x.src, alt: x.alt }));
  return { items, index: Math.max(0, all.indexOf(img)) };
}

/** 图片文件改过后让阅读视图重画（地址带的版本号才会更新） */
function rerender(view: MarkdownView): void {
  (view.previewMode as unknown as { rerender?: (full?: boolean) => void }).rerender?.(true);
}

/**
 * 标注另存的新图：把笔记里指向原图的那一行换成新图。页面上同一张图出现好几次时，按右键的是第几次对上第几行；
 * 只认独占一行的图片（并排展开前的写法），对不上就只提示保存了新图
 */
async function relinkAnnotated(app: App, note: TFile, old: TFile, nf: TFile, nth: number): Promise<boolean> {
  let done = false;
  await app.vault.process(note, (text) => {
    const lines = text.split("\n");
    let k = 0;
    for (let i = 0; i < lines.length; i++) {
      const img = parseImgLine(lines[i], i);
      if (!img || imgFile(app, img, note.path) !== old) continue;
      if (k++ !== nth) continue;
      lines[i] = retargetImg(img, nf.name);
      done = true;
      break;
    }
    return done ? lines.join("\n") : text;
  });
  return done;
}

function buildMenu(host: ReadingMenuHost, img: HTMLImageElement, view: MarkdownView): Menu {
  const { app } = host;
  const m = new Menu();
  (m as Menu & { addSections?: (s: string[]) => Menu }).addSections?.(["title", "image", "ggi-view", "ggi-edit", "open", "action", "view", "info", "system", "", "danger"]);
  const note = view.file;
  const sourcePath = note?.path ?? "";
  const file = fileOfImg(app, img, sourcePath);
  const web = file ? null : webUrl(img);

  m.addItem((i) => i.setSection("image").setTitle(obsidianText("interface.menu.copy-image", t.copyImage)).setIcon("lucide-copy").onClick(() => void copyImage(app, file, img)));
  m.addItem((i) => i.setSection("ggi-view").setTitle(t.view).setIcon("maximize-2").onClick(() => openImageViewer(img, "ggi-lightbox", t.closeImage, undefined, galleryOf(view, img))));
  if (file)
    m.addItem((i) =>
      i
        .setSection("ggi-view")
        .setTitle(t.copyBase64)
        .setIcon("binary")
        .onClick(() => void copyBase64(app, file).then((ok) => new Notice(ok ? t.copied : t.copyFailed))),
    );
  if (web) {
    m.addItem((i) => i.setSection("ggi-view").setTitle(t.copyImageLink).setIcon("link").onClick(() => void navigator.clipboard.writeText(web).then(() => new Notice(t.copied))));
    if (note) m.addItem((i) => i.setSection("ggi-edit").setTitle(t.downloadImage).setIcon("download").onClick(() => void host.widgets.localizeOne(note, web)));
  }
  if (canEdit(file)) {
    const after = () => rerender(view);
    m.addItem((i) => i.setSection("ggi-edit").setTitle(t.editImage).setIcon("crop").onClick(() => new EditModal(app, file, after).open()));
    for (const [dir, title, icon] of [[-1, t.rotateLeft, "rotate-ccw"], [1, t.rotateRight, "rotate-cw"]] as const)
      m.addItem((i) =>
        i
          .setSection("ggi-edit")
          .setTitle(title)
          .setIcon(icon)
          .onClick(() => void quickRotate(app, file, dir).then((ok) => ok && after())),
      );
    m.addItem((i) =>
      i
        .setSection("ggi-edit")
        .setTitle(t.annotate)
        .setIcon("pencil-line")
        .onClick(() => {
          // 页面上同一张图的第几次出现
          const same = Array.from(view.containerEl.querySelectorAll<HTMLImageElement>(".markdown-reading-view .markdown-preview-view img")).filter(
            (x) => x === img || fileOfImg(app, x, sourcePath) === file,
          );
          const nth = Math.max(0, same.indexOf(img));
          new AnnotateModal(
            app,
            file,
            host.widgets.annotPrefs(),
            (nf, created) => {
              if (created && note) void relinkAnnotated(app, note, file, nf, nth).then((ok) => (ok ? undefined : savedNotice(nf)));
              else {
                savedNotice(nf);
                after();
              }
            },
            (pr) => host.widgets.saveAnnotPrefs(pr),
          ).open();
        }),
    );
    m.addItem((i) => i.setSection("ggi-edit").setTitle(t.resizeTitle).setIcon("scaling").onClick(() => new ResizeModal(app, file, after).open()));
    m.addItem((i) => i.setSection("ggi-edit").setTitle(t.perspective).setIcon("scan").onClick(() => new PerspectiveModal(app, file, after).open()));
    if (hasBackup(file))
      m.addItem((i) =>
        i
          .setSection("ggi-edit")
          .setTitle(t.restoreBefore)
          .setIcon("history")
          .onClick(() =>
            void restoreBackup(file).then((ok) => {
              if (ok) after();
              new Notice(ok ? t.restored : t.restoreFailed);
            }),
          ),
      );
  }
  // 原生：在新标签页打开、重命名、在系统里显示……（并触发 file-menu）
  if (file) app.workspace.handleLinkContextMenu(m, file.path, sourcePath);
  return m;
}

/** 在这个文档上接管阅读视图里图片的右键（捕获阶段，先于 Obsidian 自己的文件菜单） */
export function readingMenuHandler(host: ReadingMenuHost): (e: MouseEvent) => void {
  return (e) => {
    if (!host.enabled()) return;
    const h = hit(host.app, e);
    if (!h) return;
    e.preventDefault();
    e.stopPropagation();
    buildMenu(host, h.img, h.view).showAtMouseEvent(e);
  };
}
