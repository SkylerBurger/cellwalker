import { openCbz, CbzError, type Cbz } from "@panelwalker/cbz";
import type { Content } from "./content.js";

function explain(error: unknown): string {
  if (error instanceof CbzError) {
    switch (error.code) {
      case "invalid-zip":
        return "This does not look like a CBZ (ZIP) file.";
      case "page-too-large":
        return "A page is too large to open here.";
      default:
        return `${error.message} (${error.code})`;
    }
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Opens a CBZ as content. The reader plays the archive itself and decides
 * between guided and page mode. Rejects with a readable message.
 */
export async function loadCbzContent(file: File): Promise<Content> {
  let cbz: Cbz;
  try {
    cbz = await openCbz(file);
  } catch (error) {
    throw new Error(`Could not open ${file.name}: ${explain(error)}`, {
      cause: error,
    });
  }
  const dispose = async (): Promise<void> => {
    try {
      await cbz.close();
    } catch {
      // Closing is best effort.
    }
  };
  try {
    return contentFromCbz(file.name, cbz, dispose);
  } catch (error) {
    await dispose();
    throw error;
  }
}

/** The part of a `Cbz` that the content is made from. */
export type CbzBook = Pick<
  Cbz,
  "pages" | "readPage" | "readPageSize" | "readWalkthrough"
>;

/** Content for an open archive; throws if it has no page images. */
export function contentFromCbz(
  name: string,
  cbz: CbzBook,
  dispose: () => Promise<void>,
): Content {
  if (cbz.pages.length === 0) {
    throw new Error(`Could not read ${name}: the archive has no page images.`);
  }
  return { name, book: cbz, notes: [], dispose };
}
