/**
 * 裁剪、旋转、翻转保存后，在笔记的撤销记录里记一步：⌘Z 换回编辑前的版本，⌘⇧Z 再换回编辑后的。
 * 撤销记录里只放一个效果（不改文字）；真正换图靠 backups 的互换。
 * 每张图只留最近一份备份，所以同一张图只有最近一次编辑能这样撤回，之前的几步撤到时不动图。
 * 用提示里的「撤销」、右键「恢复」手动换过时，记一下现在是哪一边，⌘Z 不会再换反。
 */

import { invertedEffects, isolateHistory } from "@codemirror/commands";
import { type Extension, StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { TFile } from "obsidian";
import { restoreBackup } from "./backups";

interface Mark {
  path: string;
  token: number;
}

interface Edit {
  path: string;
  /** 现在文件是编辑后的那一版 */
  edited: boolean;
  /** 同一张图后来又编辑过：备份已经不是这一步的了 */
  dead: boolean;
}

const imageEdited = StateEffect.define<Mark>();
const edits = new Map<number, Edit>();
let next = 1;

/** 保存成功后调用：笔记里记一步 */
export function recordEdit(view: EditorView, path: string): void {
  for (const e of edits.values()) if (e.path === path) e.dead = true;
  const token = next++;
  edits.set(token, { path, edited: true, dead: false });
  if (!view.dom.isConnected) return;
  view.dispatch({ effects: imageEdited.of({ path, token }), annotations: isolateHistory.of("full") });
}

/** 手动换（提示里的撤销、右键恢复）：换图，并记下现在是哪一边 */
export async function restoreByHand(f: TFile): Promise<boolean> {
  const ok = await restoreBackup(f);
  if (ok) for (const e of edits.values()) if (e.path === f.path && !e.dead) e.edited = !e.edited;
  return ok;
}

export function editHistory(fileOf: (path: string) => TFile | null): Extension {
  return [
    // 撤销、重做时把这个效果原样带上（换图是互换，两个方向一样）
    invertedEffects.of((tr) => tr.effects.filter((e) => e.is(imageEdited)).map((e) => imageEdited.of(e.value))),
    EditorView.updateListener.of((u) => {
      for (const tr of u.transactions) {
        const undo = tr.isUserEvent("undo");
        const redo = tr.isUserEvent("redo");
        if (!undo && !redo) continue;
        for (const e of tr.effects) {
          if (!e.is(imageEdited)) continue;
          const s = edits.get(e.value.token);
          const f = fileOf(s?.path ?? e.value.path);
          if (!s || s.dead || !f || s.edited === redo) continue;
          s.edited = redo;
          void restoreBackup(f);
        }
      }
    }),
  ];
}

/** 图改名：撤销记录跟着走 */
export function renameEdits(oldPath: string, newPath: string): void {
  for (const e of edits.values()) if (e.path === oldPath) e.path = newPath;
}
