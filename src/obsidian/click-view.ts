/**
 * 单击看大图（#5）：图片链接的悬停预览里的图片、Obsidian 单独打开的图片标签页里的图片，点一下用大图查看器打开（能缩放、拖动）。
 * 这两处原来点了没反应，所以用单击；手机上点一下就行。预览框里编辑模式的笔记（.cm-editor）不管，那里点击是放光标、选图
 */

import { openImageViewer } from "../shared/image-viewer";
import { t } from "../i18n";

const IMAGE_TAB = '.workspace-leaf-content[data-type="image"]';

export function clickViewHandler(): (e: MouseEvent) => void {
  return (e) => {
    if (e.button !== 0 || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (!el || el.tagName !== "IMG") return;
    const img = el as HTMLImageElement;
    if (!img.currentSrc && !img.src) return;
    const inPopover = !!img.closest(".hover-popover, .popover") && !img.closest(".cm-editor");
    const inTab = !!img.closest(IMAGE_TAB);
    if (!inPopover && !inTab) return;
    e.preventDefault();
    e.stopPropagation();
    openImageViewer(img, "ggi-lightbox", t.closeImage);
  };
}
