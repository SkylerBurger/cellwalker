/** Minimal types for the File Handling API (not yet in lib.dom). */
interface LaunchParams {
  readonly files: readonly { getFile(): Promise<File> }[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/**
 * Opens the .cbz that the installed editor was launched with (the system's
 * "Open with"). Does nothing where the File Handling API is missing.
 */
export function listenForLaunchedFiles(
  open: (file: File) => unknown,
  onUnreadable: () => unknown,
  w: object = window,
): void {
  if (!("launchQueue" in w)) return;
  (w.launchQueue as LaunchQueue).setConsumer(async (params) => {
    const handle = params.files[0];
    if (!handle) return;
    let file: File;
    try {
      file = await handle.getFile();
    } catch {
      // Moved or deleted since, or the browser was refused access.
      onUnreadable();
      return;
    }
    open(file);
  });
}
