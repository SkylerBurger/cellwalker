import type { ReactNode } from "react";
import {
  effectiveSettings,
  type SettingKey,
  type SettingValues,
} from "../model/index.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { changeViewSetting } from "../state/settings-actions.js";
import { SETTING_LABELS } from "./setting-labels.js";
import {
  BackgroundField,
  ShowFullPageField,
  TransitionField,
} from "./SettingFields.js";

/** Per-view overrides: each field inherits the book value until unticked. */
export function ViewSettings({ index }: { index: number }) {
  const walkthrough = useEditor((s) => s.walkthrough);
  const view = walkthrough?.views[index];
  if (!walkthrough || !view) return null;
  const book = effectiveSettings(walkthrough, { pages: [], cells: [] });

  function row<K extends SettingKey>(
    key: K,
    input: (p: {
      value: SettingValues[K];
      disabled: boolean;
      onChange: (v: SettingValues[K]) => void;
    }) => ReactNode,
  ) {
    const own = view![key] as SettingValues[K] | undefined;
    const inheriting = own === undefined;
    const value = (own ?? book[key]) as SettingValues[K];
    return (
      <div
        className="view-setting"
        role="group"
        aria-label={SETTING_LABELS[key]}
      >
        {input({
          value,
          disabled: inheriting,
          onChange: (v) => changeViewSetting(editorStore, index, key, v),
        })}
        <label className="setting-inherit">
          <input
            type="checkbox"
            checked={inheriting}
            onChange={(e) =>
              // Unticking starts the override at the value now shown.
              changeViewSetting(
                editorStore,
                index,
                key,
                e.currentTarget.checked ? undefined : value,
              )
            }
          />
          Inherit from book
        </label>
      </div>
    );
  }

  return (
    <div className="view-settings" role="group" aria-label="View settings">
      {row("background", (p) => (
        <BackgroundField label={SETTING_LABELS.background} {...p} />
      ))}
      {row("transitionMs", (p) => (
        <TransitionField label={SETTING_LABELS.transitionMs} {...p} />
      ))}
      {row("showFullPage", (p) => (
        <ShowFullPageField label={SETTING_LABELS.showFullPage} {...p} />
      ))}
    </div>
  );
}
