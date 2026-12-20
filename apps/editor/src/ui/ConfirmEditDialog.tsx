import type { ViewEditPlan } from "../state/view-actions.js";
import {
  confirmBody,
  confirmButtonLabel,
  confirmTitle,
} from "../state/view-text.js";
import { Modal } from "./Modal.js";

/** Asks before an edit that deletes cells. Cancel has the focus. */
export function ConfirmEditDialog({
  plan,
  onConfirm,
  onCancel,
}: {
  plan: ViewEditPlan;
  onConfirm(): void;
  onCancel(): void;
}) {
  const removed = plan.result.removedCells;
  return (
    <Modal title={confirmTitle(plan.kind)} onCancel={onCancel}>
      <>
        <p>{confirmBody(removed)}</p>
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
            onClick={onConfirm}
          >
            {confirmButtonLabel(plan.kind, removed)}
          </button>
        </div>
      </>
    </Modal>
  );
}
