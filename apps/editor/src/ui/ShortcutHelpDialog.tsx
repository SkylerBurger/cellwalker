import { editorStore, useEditor } from "../state/app-store.js";
import { Modal } from "./Modal.js";
import { SHORTCUTS, combosText, groupShortcuts } from "./shortcuts.js";

/** Keys the canvas handles itself, so they are not in SHORTCUTS. */
export const CANVAS_KEYS_NOTE =
  "On the canvas: + and − zoom, 0 fits the view, arrow keys pan, Space and drag pans, Esc cancels a drawing, and Backspace removes the last polygon point. Hold Shift while drawing a box or polygon, or dragging a polygon point, to move only horizontally or vertically. Hold Alt (Option) and click the outline of the selected polygon to add a point, or press and drag to add and move it. Do the same on a corner of the selected box to turn it into a polygon. Click a point to select it.";

const sections = groupShortcuts(SHORTCUTS);

/** Lists every keyboard shortcut. Shown while `helpOpen` is set. */
export function ShortcutHelpDialog() {
  const open = useEditor((s) => s.helpOpen);
  if (!open) return null;
  const close = () => editorStore.getState().closeHelp();
  return (
    <Modal title="Keyboard shortcuts" onCancel={close} returnFocus>
      {sections.map(({ group, shortcuts }) => (
        <section key={group} className="shortcut-group">
          <h3 className="shortcut-group-title">{group}</h3>
          <table className="shortcut-table">
            <tbody>
              {shortcuts.map((s) => (
                <tr key={s.id}>
                  <th scope="row">{s.description}</th>
                  <td>
                    <kbd>{combosText(s.combos)}</kbd>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <p className="modal-help">{CANVAS_KEYS_NOTE}</p>
      <div className="modal-actions">
        <button type="button" className="button" data-autofocus onClick={close}>
          Close
        </button>
      </div>
    </Modal>
  );
}
