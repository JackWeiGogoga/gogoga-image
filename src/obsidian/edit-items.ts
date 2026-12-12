/**
 * 一张本地图片能做的编辑：裁剪旋转翻转、向左 / 向右转、标注、调整原图尺寸、透视校正、恢复编辑前的版本。
 * 阅读视图的右键菜单和给别的插件的接口（gogoga Mind Map 节点里的图片）共用这一份，项目、顺序、文字一致。
 * 改的都是图片文件本身；标注另存新图，由调用方把链接换成新图（created = true），覆盖已有标注图时 created = false
 */

import { type App, Notice, TFile } from "obsidian";
import { t } from "../i18n";
import { AnnotateModal, type AnnotPrefs } from "./annotate-modal";
import { hasBackup, restoreBackup } from "./backups";
import { EditModal, quickGray, quickInvert, quickRotate } from "./edit-modal";
import { canEdit } from "./files";
import { PerspectiveModal } from "./perspective-modal";
import { ResizeModal } from "./resize-modal";

export interface EditItem {
  title: string;
  icon: string;
  run: () => void;
}

export interface EditCallbacks {
  /** 图片文件改过了（裁剪、旋转、调整尺寸、透视、恢复、覆盖已有标注图） */
  changed: () => void;
  /** 标注另存了新图 nf：created 为 true 时调用方要把链接换成 nf */
  annotated: (nf: TFile, created: boolean) => void;
}

export interface AnnotPrefStore {
  annotPrefs: () => AnnotPrefs;
  saveAnnotPrefs: (p: AnnotPrefs) => void;
  /** 最近打开的编辑窗（测试读它的状态） */
  lastModal?: unknown;
}

/** 不能编辑的文件（网络图片、SVG、GIF……）返回空数组 */
export function editItems(app: App, file: TFile | null, prefs: AnnotPrefStore, cb: EditCallbacks): EditItem[] {
  if (!canEdit(file)) return [];
  const open = <M extends { open(): void }>(m: M): void => {
    prefs.lastModal = m;
    m.open();
  };
  const items: EditItem[] = [{ title: t.editImage, icon: "crop", run: () => open(new EditModal(app, file, cb.changed)) }];
  for (const [dir, title, icon] of [[-1, t.rotateLeft, "rotate-ccw"], [1, t.rotateRight, "rotate-cw"]] as const)
    items.push({ title, icon, run: () => void quickRotate(app, file, dir).then((ok) => ok && cb.changed()) });
  items.push({ title: t.invert, icon: "contrast", run: () => void quickInvert(app, file).then((ok) => ok && cb.changed()) });
  items.push({ title: t.grayscale, icon: "droplet-off", run: () => void quickGray(app, file).then((ok) => ok && cb.changed()) });
  items.push({
    title: t.annotate,
    icon: "pencil-line",
    run: () => open(new AnnotateModal(app, file, prefs.annotPrefs(), cb.annotated, (p) => prefs.saveAnnotPrefs(p))),
  });
  items.push({ title: t.resizeTitle, icon: "scaling", run: () => open(new ResizeModal(app, file, cb.changed)) });
  items.push({ title: t.perspective, icon: "scan", run: () => open(new PerspectiveModal(app, file, cb.changed)) });
  if (hasBackup(file))
    items.push({
      title: t.restoreBefore,
      icon: "history",
      run: () =>
        void restoreBackup(file).then((ok) => {
          if (ok) cb.changed();
          new Notice(ok ? t.restored : t.restoreFailed);
        }),
    });
  return items;
}
