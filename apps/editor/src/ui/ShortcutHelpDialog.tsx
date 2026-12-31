import { Fragment } from "react";
import { editorStore, useEditor } from "../state/app-store.js";
import { Modal } from "./Modal.js";
import {
  CANVAS_KEYS,
  SHORTCUTS,
  groupShortcuts,
  type CanvasKey,
  type KeyCombo,
} from "./shortcuts.js";

interface Section {
  title: string;
  keys: readonly CanvasKey[];
}

const groups: Section[] = groupShortcuts(SHORTCUTS).map((section) => ({
  title: section.group,
  keys: section.shortcuts,
}));

/** Help is the least needed, so it goes last, after the canvas keys. */
const sections: readonly Section[] = [
  ...groups.filter((s) => s.title !== "Help"),
  ...CANVAS_KEYS,
  ...groups.filter((s) => s.title === "Help"),
];

/** Lists every keyboard shortcut. Shown while `helpOpen` is set. */
export function ShortcutHelpDialog() {
  const open = useEditor((s) => s.helpOpen);
  if (!open) return null;
  const close = () => editorStore.getState().closeHelp();
  return (
    <Modal
      title="Keyboard shortcuts"
      onCancel={close}
      returnFocus
      className="shortcut-modal modal-pinned"
    >
      <div className="shortcut-columns">
        {sections.map(({ title, keys }) => (
          <section key={title} className="dialog-group">
            <h3 className="dialog-group-title">{title}</h3>
            <dl className="dialog-card">
              {keys.map(({ description, combos }) => (
                <div key={description} className="dialog-row shortcut-row">
                  <dt>{description}</dt>
                  <dd>
                    <Combos combos={combos} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className="modal-actions">
        <button type="button" className="button" data-autofocus onClick={close}>
          Close
        </button>
      </div>
    </Modal>
  );
}

/** One keycap per key, with "or" between alternatives. */
function Combos({ combos }: { combos: readonly KeyCombo[] }) {
  return combos.map(({ keys, mouse }, i) => (
    <Fragment key={i}>
      {i > 0 && " or "}
      <span>
        {keys.map((key, k) => (
          <Fragment key={key}>
            {k > 0 && " + "}
            <kbd>{key}</kbd>
          </Fragment>
        ))}
        {mouse && (keys.length > 0 ? ` + ${mouse}` : mouse)}
      </span>
    </Fragment>
  ));
}
