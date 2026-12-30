import { expect, vi } from "vitest";
import type { Draft } from "../autosave/draft-store.js";
import type { createEditorStore } from "./editor-store.js";

/** Waits until `drafts` holds the open book's walkthrough as it is now. */
export async function draftStored(
  store: ReturnType<typeof createEditorStore>,
  drafts: ReadonlyMap<string, Draft>,
) {
  await vi.waitFor(() => {
    const { fingerprint, walkthrough } = store.getState();
    const draft = drafts.get(fingerprint!);
    expect(draft?.walkthrough === walkthrough, "the draft is stored").toBe(
      true,
    );
  });
}
