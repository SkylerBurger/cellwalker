import { useRef, type ChangeEvent } from "react";
import { editorStore, requestImport } from "../state/app-store.js";

export function ImportJsonButton() {
  const input = useRef<HTMLInputElement>(null);

  async function onChange(event: ChangeEvent<HTMLInputElement>) {
    // Copy first: clearing the value also empties the live FileList.
    const file = Array.from(event.currentTarget.files ?? [])[0];
    event.currentTarget.value = "";
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      editorStore.getState().showError("That file could not be read.");
      return;
    }
    requestImport(text);
  }

  return (
    <>
      <button
        type="button"
        className="button"
        onClick={() => input.current?.click()}
      >
        Import JSON
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => void onChange(e)}
      />
    </>
  );
}
