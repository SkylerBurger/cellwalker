import type { DeletePageBlock } from "../model/index.js";
import { cellCount } from "./view-text.js";

// The words of the button and dialog that delete a page.

/** What the strip shows of a page that may be deleted. */
export interface DeletePageTarget {
  file: string;
  /** Position in the page order, 1-based. */
  number: number;
}

const WHY_NOT: Record<Exclude<DeletePageBlock, "missing">, string> = {
  spread: "split its spread first",
  "last-page": "it is the only page",
};

/** The name of the button, with the reason if the page can't be deleted. */
export function deletePageLabel(
  { number }: DeletePageTarget,
  block: DeletePageBlock | null,
): string {
  return block && block !== "missing"
    ? `Can’t delete page ${number}: ${WHY_NOT[block]}`
    : `Delete page ${number}`;
}

/** For the button of a spread, which stands for both of its pages. */
export const SPLIT_FIRST = "Split this spread first to delete a page";

export const deletePageTitle = ({ number }: DeletePageTarget) =>
  `Delete page ${number}?`;

/** What goes, and when. */
export function deletePageBody(
  { file }: DeletePageTarget,
  removedCells: number,
): string {
  const cells = removedCells > 0 ? ` and its ${cellCount(removedCells)}` : "";
  return `This removes “${file}”${cells}. The file you save will no longer have this image. You can undo this while the comic is open.`;
}

export const deletePageButton = (removedCells: number) =>
  removedCells > 0
    ? `Delete page and ${cellCount(removedCells)}`
    : "Delete page";
