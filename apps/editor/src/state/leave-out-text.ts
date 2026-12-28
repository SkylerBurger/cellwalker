import type { LeaveOutBlock } from "../model/index.js";
import type { DeletePageTarget } from "./delete-page-text.js";
import { CAN_UNDO, cellCount } from "./view-text.js";

// The words of the button and dialog that leave a page out of the walkthrough.

const WHY_NOT: Partial<Record<LeaveOutBlock, string>> = {
  spread: "split its spread first",
  "last-view": "it is the only page the walkthrough can show",
};

/** The name of the button, with the reason if the page can't be left out. */
export function leaveOutLabel(
  { number }: DeletePageTarget,
  block: LeaveOutBlock | null,
): string {
  const why = block && WHY_NOT[block];
  return why
    ? `Can’t leave out page ${number}: ${why}`
    : `Leave page ${number} out of walkthrough`;
}

/** For the button of a spread, which stands for both of its pages. */
export const SPLIT_TO_LEAVE_OUT = "Split this spread first to leave out a page";

export const leaveOutTitle = ({ number }: DeletePageTarget) =>
  `Leave page ${number} out of walkthrough?`;

/** What goes, and what stays. */
export function leaveOutBody(
  { file }: DeletePageTarget,
  removedCells: number,
): string {
  const cells =
    removedCells > 0
      ? ` Its ${cellCount(removedCells)} will be removed, and adding the page back does not restore ${removedCells === 1 ? "it" : "them"}.`
      : "";
  return `Guided mode will skip “${file}”. The page stays in the comic.${cells} ${CAN_UNDO}`;
}

export const leaveOutButton = (removedCells: number) =>
  removedCells > 0
    ? `Leave out and remove ${cellCount(removedCells)}`
    : "Leave out";
