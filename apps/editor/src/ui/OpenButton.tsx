import { BOOK_FILE_ACCEPT } from "../book/pick-file.js";
import { requestOpen } from "../state/app-store.js";
import { useFilePicker } from "./use-file-picker.js";

/** The empty state's way to open a book. With a book open, it is in the menu. */
export function OpenButton() {
  const { openPicker, input } = useFilePicker(BOOK_FILE_ACCEPT, requestOpen);
  return (
    <>
      <button
        type="button"
        className="button button-primary"
        onClick={openPicker}
      >
        Open CBZ
      </button>
      {input}
    </>
  );
}
