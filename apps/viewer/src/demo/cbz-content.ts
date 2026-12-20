import { openCbz, CbzError, type Cbz } from "@cellwalker/cbz";
import { parseWalkthrough, type Issue } from "@cellwalker/format";
import type { Content } from "./content.js";
import { gridWalkthrough, type GridPage } from "./grid-walkthrough.js";

/** Pages given a generated grid when the file has no usable walkthrough. */
export const GENERATED_PAGE_LIMIT = 30;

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

/** Opens a CBZ and chooses the walkthrough to play. Rejects with a readable message. */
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
    return await chooseWalkthrough(file.name, cbz, dispose);
  } catch (error) {
    await dispose();
    throw new Error(`Could not read ${file.name}: ${explain(error)}`, {
      cause: error,
    });
  }
}

/** The part of a `Cbz` that choosing a walkthrough uses. */
export type CbzReader = Pick<
  Cbz,
  "pages" | "readPage" | "readPageSize" | "hasWalkthrough" | "readWalkthrough"
>;

/** Picks the walkthrough to play from an open archive; see `loadCbzContent`. */
export async function chooseWalkthrough(
  name: string,
  cbz: CbzReader,
  dispose: () => Promise<void>,
): Promise<Content> {
  if (cbz.pages.length === 0)
    throw new Error("The archive has no page images.");
  const source = { readPage: (page: string) => cbz.readPage(page) };
  const present = new Set(cbz.pages.map((p) => p.path));
  const notes: string[] = [];
  let issues: Issue[] = [];

  if (cbz.hasWalkthrough()) {
    let result: Awaited<ReturnType<CbzReader["readWalkthrough"]>>;
    try {
      result = await cbz.readWalkthrough();
    } catch (error) {
      // A damaged entry must not stop the pages from opening.
      notes.push(
        `The file's walkthrough could not be read (${explain(error)}).`,
      );
    }
    if (result) {
      issues = result.issues;
      if (result.ok) {
        const usable = result.walkthrough.views.filter((view) =>
          view.pages.every((p) => present.has(p)),
        );
        if (usable.length > 0) {
          const missing = new Set<string>();
          for (const view of result.walkthrough.views) {
            for (const p of view.pages) if (!present.has(p)) missing.add(p);
          }
          notes.push(
            `Using the walkthrough in the file (${usable.length} of ${result.walkthrough.views.length} views playable).`,
          );
          return {
            name,
            walkthrough: result.walkthrough,
            source,
            missingFiles: missing,
            issues,
            notes,
            dispose,
          };
        }
        notes.push("The file's walkthrough has no playable view.");
      } else {
        notes.push("The file's walkthrough could not be read.");
      }
    }
  } else {
    notes.push("The file has no walkthrough.");
  }

  const chosen = cbz.pages.slice(0, GENERATED_PAGE_LIMIT);
  const pages: GridPage[] = [];
  let unreadable = 0;
  for (const page of chosen) {
    let size;
    try {
      size = await cbz.readPageSize(page);
    } catch {
      // A corrupt or unsupported page is skipped like one with no header.
    }
    if (size)
      pages.push({ file: page.path, width: size.width, height: size.height });
    else unreadable++;
  }
  if (pages.length === 0) throw new Error("No page has a readable size.");
  const parsed = parseWalkthrough(gridWalkthrough(pages));
  if (!parsed.ok) {
    throw new Error("The generated walkthrough did not parse.");
  }
  notes.push(
    `Generated a 2 x 3 grid for the first ${pages.length} pages` +
      (cbz.pages.length > chosen.length ? ` (of ${cbz.pages.length}).` : ".") +
      (unreadable > 0 ? ` ${unreadable} skipped: size unreadable.` : ""),
  );
  return {
    name,
    walkthrough: parsed.walkthrough,
    source,
    issues: [...issues, ...parsed.issues],
    notes,
    dispose,
  };
}
