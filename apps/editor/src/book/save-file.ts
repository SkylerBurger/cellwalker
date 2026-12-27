// Saving through the system's save window (File System Access API). Only
// desktop Chromium browsers have it; elsewhere files are downloaded instead.

export interface SaveFileType {
  description: string;
  accept: Record<`${string}/${string}`, `.${string}`[]>;
}

/** `.zip` is accepted too, since a book can be opened from one. */
export const CBZ_FILE_TYPE: SaveFileType = {
  description: "Comic book archive",
  accept: { "application/vnd.comicbook+zip": [".cbz", ".zip"] },
};

export const JSON_FILE_TYPE: SaveFileType = {
  description: "Walkthrough JSON",
  accept: { "application/json": [".json"] },
};

/** The parts of a `FileSystemFileHandle` that saving uses. */
export type SaveTarget = Pick<FileSystemFileHandle, "name" | "createWritable">;

type ShowSaveFilePicker = (options: {
  suggestedName: string;
  types: SaveFileType[];
}) => Promise<SaveTarget>;

/** The browser globals used here. TypeScript's DOM types lack the picker. */
export interface SaveWindowHost {
  showSaveFilePicker?: ShowSaveFilePicker;
  navigator?: {
    userActivation?: { isActive: boolean };
    userAgent?: string;
  };
}

const browser = () => globalThis as unknown as SaveWindowHost;

/**
 * False on Android even where Chrome has the picker: saving through it is
 * untested there, and a failed write may damage the file.
 */
export function supportsSaveWindow(host: SaveWindowHost = browser()): boolean {
  return (
    typeof host.showSaveFilePicker === "function" &&
    !/\bAndroid\b/i.test(host.navigator?.userAgent ?? "")
  );
}

export type PickSaveResult =
  | { kind: "picked"; target: SaveTarget }
  | { kind: "cancelled" }
  /** The browser only opens the window shortly after a click; ask for another. */
  | { kind: "needs-click" };

/**
 * Opens the system's save window. Picking an existing file empties it at once
 * (Chromium), so have the full contents ready before calling this, and never
 * read them from a file the user could pick.
 */
export async function pickSaveFile(
  suggestedName: string,
  type: SaveFileType,
  host: SaveWindowHost = browser(),
): Promise<PickSaveResult> {
  if (!host.showSaveFilePicker) {
    throw new Error("This browser has no save window");
  }
  try {
    const target = await host.showSaveFilePicker({
      suggestedName,
      types: [type],
    });
    return { kind: "picked", target };
  } catch (error) {
    const name = error instanceof Error ? error.name : undefined;
    if (name === "AbortError") return { kind: "cancelled" };
    // SecurityError has other causes too (such as a cross-origin frame), which
    // another click would not fix.
    if (
      name === "SecurityError" &&
      host.navigator?.userActivation?.isActive === false
    ) {
      return { kind: "needs-click" };
    }
    throw error;
  }
}

/**
 * Replaces the file's contents. Resolves once the file is fully written: the
 * browser applies the changes on `close()`, so a failure before that leaves
 * the contents the file had when this was called.
 */
export async function writeToTarget(
  target: SaveTarget,
  blob: Blob,
): Promise<void> {
  const writable = await target.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
}

/**
 * A copy of the blob's bytes in browser storage. Unlike a `File`, it stays
 * readable when the file on disk changes. (`new Blob([file])` would not do:
 * it can keep pointing at the file.)
 */
export async function copyBlob(blob: Blob): Promise<Blob> {
  const copy = await new Response(blob.stream(), {
    headers: blob.type ? { "Content-Type": blob.type } : {},
  }).blob();
  if (copy.size !== blob.size) throw new Error("The copy is incomplete");
  return copy;
}
