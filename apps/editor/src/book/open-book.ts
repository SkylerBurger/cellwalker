import {
  loadBook,
  type LoadBookOptions,
  type LoadedBook,
} from "./load-book.js";
import { noPrivateCopyNotice } from "./messages.js";
import { copyBlob, supportsSaveWindow } from "./save-file.js";

export interface OpenBookOptions extends LoadBookOptions {
  /** Default: whether this browser has the save window. */
  saveWindow?: boolean;
  /** Default `copyBlob`. */
  copy?: (blob: Blob) => Promise<Blob>;
}

/**
 * Opens a book for the app. Where the save window exists, the book is read
 * from a private copy, because the author may overwrite the file it came from.
 * If it can't be copied, the book still opens but can only be downloaded.
 */
export async function openBook(
  file: File,
  options: OpenBookOptions = {},
): Promise<LoadedBook> {
  const {
    saveWindow = supportsSaveWindow(),
    copy = copyBlob,
    ...loadOptions
  } = options;
  if (!saveWindow) return loadBook(file, file.name, loadOptions);

  let source: Blob | undefined;
  try {
    source = await copy(file);
  } catch {
    // Usually too little storage. A file that can't be read fails below too.
  }
  const book = await loadBook(source ?? file, file.name, loadOptions);
  return source
    ? { ...book, privateCopy: true }
    : { ...book, notices: [...book.notices, noPrivateCopyNotice()] };
}
