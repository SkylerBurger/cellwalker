import type { DeletePageTarget } from "../state/delete-page-text.js";
import {
  leaveOutBody,
  leaveOutButton,
  leaveOutTitle,
} from "../state/leave-out-text.js";
import { Modal } from "./Modal.js";

/** Asks before a page is left out of the walkthrough. Cancel has the focus. */
export function LeaveOutDialog({
  page,
  removedCells,
  onLeaveOut,
  onCancel,
}: {
  page: DeletePageTarget;
  /** How many cells go with the page's view. */
  removedCells: number;
  onLeaveOut(): void;
  onCancel(): void;
}) {
  return (
    <Modal title={leaveOutTitle(page)} onCancel={onCancel} returnFocus>
      <p>{leaveOutBody(page, removedCells)}</p>
      <div className="modal-actions">
        <button
          type="button"
          className="button"
          data-autofocus
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className={`button ${removedCells > 0 ? "button-danger" : "button-primary"}`}
          onClick={onLeaveOut}
        >
          {leaveOutButton(removedCells)}
        </button>
      </div>
    </Modal>
  );
}
