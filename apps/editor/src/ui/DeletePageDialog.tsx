import {
  deletePageBody,
  deletePageButton,
  deletePageTitle,
  type DeletePageTarget,
} from "../state/delete-page-text.js";
import { Modal } from "./Modal.js";

/** Asks before a page is deleted. Cancel has the focus. */
export function DeletePageDialog({
  page,
  removedCells,
  onDelete,
  onCancel,
}: {
  page: DeletePageTarget;
  /** How many cells go with the page. */
  removedCells: number;
  onDelete(): void;
  onCancel(): void;
}) {
  return (
    <Modal title={deletePageTitle(page)} onCancel={onCancel} returnFocus>
      <p>{deletePageBody(page, removedCells)}</p>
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
          className="button button-danger"
          onClick={onDelete}
        >
          {deletePageButton(removedCells)}
        </button>
      </div>
    </Modal>
  );
}
