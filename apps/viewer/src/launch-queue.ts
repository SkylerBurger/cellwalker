/** Minimal types for the Launch Handler and File Handling APIs (not in lib.dom). */
interface LaunchParams {
  readonly files: readonly { getFile(): Promise<File> }[];
  readonly targetURL?: string | null;
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/**
 * Handles launches of the installed PWA: opens the .cbz it was launched with (OS
 * "Open with"), or the sample comic for a link with `?sample`. An app that is
 * already open is only focused, not sent to the link, so this is the one place
 * that link arrives. An app started by the link gets it here and in its address.
 * No-op where the Launch Handler API is unavailable.
 */
export function listenForLaunches(
  openFile: (file: File) => unknown,
  openSample: () => unknown,
  w: object = window,
): void {
  if (!("launchQueue" in w)) return;
  (w.launchQueue as LaunchQueue).setConsumer(async ({ files, targetURL }) => {
    const handle = files[0];
    if (handle) openFile(await handle.getFile());
    else if (targetURL && new URL(targetURL).searchParams.has("sample"))
      openSample();
  });
}
