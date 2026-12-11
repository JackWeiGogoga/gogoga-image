/**
 * 标注的自定义颜色色板：用和 gogoga Mind Map、Table 同一份色板（src/shared/color-palette.ts，源头在脑图仓库），
 * 只要色块网格、最近使用、底部预览 + 色值 + 「自定义…」；没有「常用」「无颜色」和透明度。
 * 这里只管放在哪、点外面关掉。
 */
import { createPalette, pushRecent as push } from "../shared/color-palette";

/** 记一个最近用过的颜色：放到最前，去重（统一存小写） */
export const pushRecent = (list: readonly string[], color: string): string[] => push(list, color.toLowerCase());

export interface PaletteOpts {
  current: string;
  recent: readonly string[];
  text: { recent: string; custom: string };
  onPick: (color: string) => void;
  /** 色板因为点了外面而自己关掉时 */
  onClose?: () => void;
}

/** 在 anchor 下面打开色板（挂在 host 里）；返回关掉它的函数 */
export function openPalette(host: HTMLElement, anchor: HTMLElement, o: PaletteOpts): { el: HTMLElement; close: () => void } {
  const doc = host.ownerDocument;
  const root = createPalette(doc, {
    ns: "ggi",
    current: o.current,
    text: { common: "", recent: o.text.recent, alpha: "", custom: o.text.custom },
    common: [],
    recent: o.recent,
    alpha: false,
    defaultAlpha: 100,
    paint: (el, c) => el.setCssStyles({ background: c }),
    label: (c) => c,
    onPick: (c) => c && o.onPick(c),
  });
  host.append(root);
  // 放在按钮下面，不超出 host 右边
  const hr = host.getBoundingClientRect();
  const ar = anchor.getBoundingClientRect();
  const w = root.offsetWidth;
  const left = Math.max(8, Math.min(ar.left - hr.left, hr.width - w - 8));
  root.setCssProps({ "--ggi-pl-x": `${left}px`, "--ggi-pl-y": `${ar.bottom - hr.top + 6}px` });
  const outside = (ev: PointerEvent): void => {
    if (root.contains(ev.target as Node) || anchor.contains(ev.target as Node)) return;
    close();
    o.onClose?.();
  };
  doc.addEventListener("pointerdown", outside, true);
  const close = (): void => {
    doc.removeEventListener("pointerdown", outside, true);
    root.remove();
  };
  return { el: root, close };
}
