import { findPageJump, type PageJump } from "../model/index.js";
import { pageOrderOf, type EditorStore } from "./editor-store.js";

/** Selects the view with the typed page. Changes nothing if there is none. */
export function jumpToPage(store: EditorStore, text: string): PageJump {
  const state = store.getState();
  const { walkthrough, selectedView } = state;
  if (!walkthrough) return { kind: "out-of-range" };
  const jump = findPageJump(text, {
    walkthrough,
    archiveOrder: pageOrderOf(state),
    selectedView,
  });
  if (jump.kind === "view") state.selectView(jump.viewIndex);
  return jump;
}
