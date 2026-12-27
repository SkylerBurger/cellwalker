import { effectiveSettings } from "../model/index.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { changeBookSetting } from "../state/settings-actions.js";
import { SETTING_LABELS } from "./setting-labels.js";
import {
  BackgroundField,
  ShowFullPageField,
  TransitionField,
} from "./SettingFields.js";

/** The settings every view uses unless it has its own. */
export function BookSettings() {
  const walkthrough = useEditor((s) => s.walkthrough);
  if (!walkthrough) return null;
  // A view-less probe: only the book and built-in defaults apply.
  const value = effectiveSettings(walkthrough, { pages: [], cells: [] });

  return (
    <fieldset className="book-settings">
      <legend>Defaults for every view</legend>
      <BackgroundField
        label={SETTING_LABELS.background}
        value={value.background}
        onChange={(v) => changeBookSetting(editorStore, "background", v)}
      />
      <TransitionField
        label={SETTING_LABELS.transitionMs}
        value={value.transitionMs}
        onChange={(v) => changeBookSetting(editorStore, "transitionMs", v)}
      />
      <ShowFullPageField
        label={SETTING_LABELS.showFullPage}
        value={value.showFullPage}
        onChange={(v) => changeBookSetting(editorStore, "showFullPage", v)}
      />
    </fieldset>
  );
}
