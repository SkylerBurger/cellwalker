import { useId, useRef } from "react";
import { DEFAULT_COLOR_SWATCHES } from "../canvas/badge-style.js";
import { LENS_ZOOM_RATIO } from "../canvas/lens.js";
import { usePreferences } from "../state/app-preferences.js";
import type { BadgeSize, Theme } from "../state/preferences.js";
import { BadgeSample } from "./BadgeSample.js";
import { Modal } from "./Modal.js";

const THEME_LABELS: Record<Theme, string> = {
  system: "System",
  light: "Light",
  sepia: "Sepia",
  dark: "Dark",
};

const SIZE_LABELS: Record<BadgeSize, string> = {
  small: "Small",
  medium: "Medium",
  large: "Large",
};

/** Every change applies at once, so there is nothing to confirm or cancel. */
export function PreferencesDialog({ onClose }: { onClose(): void }) {
  const theme = usePreferences((s) => s.theme);
  const updateTheme = usePreferences((s) => s.updateTheme);
  const badges = usePreferences((s) => s.badges);
  const updateBadges = usePreferences((s) => s.updateBadges);
  const magnifier = usePreferences((s) => s.magnifier);
  const updateMagnifier = usePreferences((s) => s.updateMagnifier);
  const noteId = useId();
  const noteRef = badges.highContrast ? noteId : undefined;

  return (
    <Modal
      title="Preferences"
      onCancel={onClose}
      returnFocus
      className="preferences-modal modal-pinned"
    >
      <fieldset className="dialog-group">
        <legend className="dialog-group-title">Appearance</legend>
        <div className="dialog-card">
          <Choices
            label="Theme"
            labels={THEME_LABELS}
            value={theme}
            autoFocus
            onChange={updateTheme}
          />
        </div>
      </fieldset>
      <fieldset className="dialog-group">
        <legend className="dialog-group-title">Cell badges</legend>
        <div className="dialog-card">
          <label className="dialog-row">
            <span>Show badges</span>
            <input
              type="checkbox"
              checked={badges.visible}
              onChange={(e) =>
                updateBadges({ visible: e.currentTarget.checked })
              }
            />
          </label>
          <Choices
            label="Size"
            labels={SIZE_LABELS}
            value={badges.size}
            onChange={(size) => updateBadges({ size })}
          />
          <label className="dialog-row">
            <span>High contrast</span>
            <input
              type="checkbox"
              checked={badges.highContrast}
              onChange={(e) =>
                updateBadges({ highContrast: e.currentTarget.checked })
              }
            />
          </label>
          <ColorPreference
            label="Badge color"
            color={badges.normalColor}
            fallback={DEFAULT_COLOR_SWATCHES.normal}
            disabled={badges.highContrast}
            describedBy={noteRef}
            onChange={(normalColor) => updateBadges({ normalColor })}
          />
          <ColorPreference
            label="Selected badge color"
            color={badges.selectedColor}
            fallback={DEFAULT_COLOR_SWATCHES.selected}
            disabled={badges.highContrast}
            describedBy={noteRef}
            onChange={(selectedColor) => updateBadges({ selectedColor })}
          />
          {badges.highContrast && (
            <p id={noteId} className="modal-help">
              High contrast uses its own black and white colors.
            </p>
          )}
          <BadgeSample preferences={badges} />
        </div>
      </fieldset>
      <fieldset className="dialog-group">
        <legend className="dialog-group-title">Magnifier</legend>
        <div className="dialog-card">
          <label className="dialog-row">
            <span>Show magnifier</span>
            <input
              type="checkbox"
              checked={magnifier.visible}
              onChange={(e) =>
                updateMagnifier({ visible: e.currentTarget.checked })
              }
            />
          </label>
          <label className="dialog-row">
            <span>Zoom</span>
            <span className="dialog-control">
              <input
                type="range"
                min={LENS_ZOOM_RATIO.min}
                max={LENS_ZOOM_RATIO.max}
                step={1}
                value={magnifier.zoom}
                disabled={!magnifier.visible}
                aria-valuetext={`${magnifier.zoom} times`}
                onChange={(e) =>
                  updateMagnifier({ zoom: e.currentTarget.valueAsNumber })
                }
              />
              <output className="preference-value" aria-hidden="true">
                {magnifier.zoom}x
              </output>
            </span>
          </label>
        </div>
      </fieldset>
      <div className="modal-actions">
        <button type="button" className="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

/** A row of radio buttons, drawn as one control with a part for each. */
function Choices<T extends string>({
  label,
  labels,
  value,
  autoFocus = false,
  onChange,
}: {
  label: string;
  /** What each choice is called, in the order shown. */
  labels: Record<T, string>;
  value: T;
  /** Focus starts on the chosen one when the dialog opens. */
  autoFocus?: boolean;
  onChange(value: T): void;
}) {
  const id = useId();
  return (
    <div className="dialog-row">
      <span id={id}>{label}</span>
      <div role="radiogroup" aria-labelledby={id} className="segments">
        {(Object.keys(labels) as T[]).map((choice) => (
          <label key={choice}>
            <input
              type="radio"
              name={id}
              checked={value === choice}
              data-autofocus={autoFocus && value === choice ? true : undefined}
              onChange={() => onChange(choice)}
            />
            <span>{labels[choice]}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function ColorPreference({
  label,
  color,
  fallback,
  disabled,
  describedBy,
  onChange,
}: {
  label: string;
  color: string | null;
  /** Shown while `color` is null; it is not stored. */
  fallback: string;
  disabled: boolean;
  describedBy: string | undefined;
  onChange(color: string | null): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  return (
    <div className="dialog-row">
      <label htmlFor={id}>{label}</label>
      <span className="dialog-control">
        <input
          ref={input}
          id={id}
          type="color"
          value={color ?? fallback}
          disabled={disabled}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
        <button
          type="button"
          className="button"
          aria-label={`Reset ${label.toLowerCase()}`}
          aria-describedby={describedBy}
          disabled={disabled || color === null}
          onClick={() => {
            onChange(null);
            // This button is about to be disabled, which would drop focus.
            input.current?.focus();
          }}
        >
          Reset
        </button>
      </span>
    </div>
  );
}
