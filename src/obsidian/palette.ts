/**
 * 标注的自定义颜色色板：样子、色块网格照 gogoga Mind Map 的色板（color-palette.ts）——
 * 色块网格（每列一种色相，由浅到深，最后两列灰度）、最近使用、底部预览 + 色值 + 「自定义…」（系统取色器）。
 * 按下色板里的东西不让文字框失焦（pointerdown / mousedown 都 preventDefault）。
 */

/** 和脑图色板同一份颜色 */
export const PALETTE_GRID: readonly (readonly string[])[] = [
  ["#fde2e2", "#f9b4b4", "#f07070", "#e03e3e", "#b42b2b", "#7a1d1d"],
  ["#ffe8cc", "#ffc78a", "#ff9f43", "#f08c00", "#c06a00", "#7f4700"],
  ["#fff3bf", "#ffe066", "#ffd43b", "#fab005", "#c99400", "#806000"],
  ["#d3f9d8", "#8ce99a", "#51cf66", "#27ae60", "#1e7d45", "#12502c"],
  ["#c3fae8", "#63e6be", "#20c997", "#0ca678", "#087f5b", "#054c37"],
  ["#d0ebff", "#74c0fc", "#339af0", "#2f80ed", "#1864ab", "#0b3d6e"],
  ["#e5dbff", "#b197fc", "#845ef7", "#7048e8", "#5235b5", "#33206f"],
  ["#ffdeeb", "#faa2c1", "#f06595", "#d6336c", "#a61e4d", "#6b1132"],
  ["#f1f3f5", "#ced4da", "#adb5bd", "#868e96", "#495057", "#212529"],
  ["#ffffff", "#e9ecef", "#9aa0a6", "#5f6368", "#3c4043", "#000000"],
];

export const RECENT_MAX = 8;

/** 记一个最近用过的颜色：放到最前，去重，最多 RECENT_MAX 个 */
export function pushRecent(list: readonly string[], color: string): string[] {
  const c = color.toLowerCase();
  return [c, ...list.filter((x) => x.toLowerCase() !== c)].slice(0, RECENT_MAX);
}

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
  const root = host.createDiv({ cls: "ggi-palette" });
  root.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
  });
  root.addEventListener("mousedown", (ev) => ev.preventDefault());
  const preview = createSpan({ cls: "ggi-palette-preview" });
  const hex = createSpan({ cls: "ggi-palette-hex" });
  const show = (c: string): void => {
    preview.style.background = c;
    hex.setText(c);
  };
  const swatch = (parent: HTMLElement, c: string): void => {
    const b = parent.createEl("button", { cls: "ggi-palette-swatch", attr: { type: "button", "aria-label": c, "data-color": c } });
    b.style.background = c;
    if (c.toLowerCase() === o.current.toLowerCase()) b.addClass("is-current");
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      o.onPick(c);
    });
    b.addEventListener("pointerenter", () => show(c));
  };
  const grid = root.createDiv({ cls: "ggi-palette-grid" });
  for (let r = 0; r < PALETTE_GRID[0].length; r++) for (const col of PALETTE_GRID) swatch(grid, col[r]);
  if (o.recent.length) {
    root.createDiv({ cls: "ggi-palette-title", text: o.text.recent });
    const row = root.createDiv({ cls: "ggi-palette-row" });
    for (const c of o.recent) swatch(row, c);
  }
  const foot = root.createDiv({ cls: "ggi-palette-foot" });
  const cur = foot.createSpan({ cls: "ggi-palette-current" });
  cur.append(preview, hex);
  const custom = foot.createEl("button", { cls: "ggi-palette-custom", text: o.text.custom, attr: { type: "button" } });
  custom.addEventListener("click", (ev) => {
    ev.stopPropagation();
    // 系统取色器的输入框挂在 body 上（色板关了它还得在）
    const input = doc.body.createEl("input", { cls: "ggi-palette-native", attr: { type: "color" } });
    input.value = /^#[0-9a-f]{6}$/i.test(o.current) ? o.current : "#e5373b";
    const done = (): void => input.remove();
    input.addEventListener("change", () => {
      o.onPick(input.value);
      done();
    });
    input.addEventListener("blur", () => window.setTimeout(done, 1000));
    input.click();
  });
  show(o.current);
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
