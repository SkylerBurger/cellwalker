import { useRef, type ChangeEvent } from "react";
import { BOOK_FILE_ACCEPT } from "../book/pick-file.js";
import { requestOpen } from "../state/app-store.js";

export function OpenButton({ primary = false }: { primary?: boolean }) {
  const input = useRef<HTMLInputElement>(null);

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    // Copy first: clearing the value also empties the live FileList.
    const file = Array.from(event.currentTarget.files ?? [])[0];
    // Clear it so choosing the same file again fires another change event.
    event.currentTarget.value = "";
    if (file) requestOpen(file);
  }

  return (
    <>
      <button
        type="button"
        className={primary ? "button button-primary" : "button"}
        onClick={() => input.current?.click()}
      >
        Open CBZ
      </button>
      <input
        ref={input}
        type="file"
        accept={BOOK_FILE_ACCEPT}
        hidden
        onChange={onChange}
      />
    </>
  );
}
