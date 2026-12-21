/** Minimal types for the File Handling API (not yet in lib.dom). */
interface LaunchParams {
  readonly files: readonly { getFile(): Promise<File> }[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/**
 * Opens the .cbz an installed PWA was launched with (OS "Open with").
 * No-op where the File Handling API is unavailable.
 */
export function listenForLaunchedFiles(
  open: (file: File) => unknown,
  w: object = window,
): void {
  if (!("launchQueue" in w)) return;
  (w.launchQueue as LaunchQueue).setConsumer(async (params) => {
    const handle = params.files[0];
    if (!handle) return;
    open(await handle.getFile());
  });
}
