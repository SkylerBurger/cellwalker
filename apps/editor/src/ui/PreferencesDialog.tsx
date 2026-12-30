import { useId, useRef } from "react";
import { DEFAULT_COLOR_SWATCHES } from "../canvas/badge-style.js";
import { LENS_ZOOM_RATIO } from "../canvas/lens.js";
import { usePreferences } from "../state/app-preferences.js";
import type { BadgeSize, Theme } from "../state/preferences.js";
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
  const themeName = useId();
  const sizeName = useId();
  const noteId = useId();
  const noteRef = badges.highContrast ? noteId : undefined;

  return (
    <Modal title="Preferences" onCancel={onClose} returnFocus>
      <fieldset className="preference-group">
        <legend>Theme</legend>
        <div className="preference-choices">
          {(Object.keys(THEME_LABELS) as Theme[]).map((choice) => (
            <label key={choice} className="setting">
              <input
                type="radio"
                name={themeName}
                checked={theme === choice}
                data-autofocus={theme === choice ? true : undefined}
                onChange={() => updateTheme(choice)}
              />
              <span>{THEME_LABELS[choice]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="preference-group">
        <legend>Cell badges</legend>
        <label className="setting">
          <input
            type="checkbox"
            checked={badges.visible}
            onChange={(e) => updateBadges({ visible: e.currentTarget.checked })}
          />
          <span>Show cell badges</span>
        </label>
        <fieldset className="preference-choices">
          <legend>Size</legend>
          {(Object.keys(SIZE_LABELS) as BadgeSize[]).map((size) => (
            <label key={size} className="setting">
              <input
                type="radio"
                name={sizeName}
                checked={badges.size === size}
                onChange={() => updateBadges({ size })}
              />
              <span>{SIZE_LABELS[size]}</span>
            </label>
          ))}
        </fieldset>
        <label className="setting">
          <input
            type="checkbox"
            checked={badges.highContrast}
            onChange={(e) =>
              updateBadges({ highContrast: e.currentTarget.checked })
            }
          />
          <span>High contrast</span>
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
      </fieldset>
      <fieldset className="preference-group">
        <legend>Drawing polygons</legend>
        <label className="setting">
          <input
            type="checkbox"
            checked={magnifier.visible}
            onChange={(e) =>
              updateMagnifier({ visible: e.currentTarget.checked })
            }
          />
          <span>Show magnifier</span>
        </label>
        <label className="setting">
          <span>Magnifier zoom</span>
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
        </label>
      </fieldset>
      <div className="modal-actions">
        <button type="button" className="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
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
  return (
    <div className="preference-color">
      <label className="setting">
        <span>{label}</span>
        <input
          ref={input}
          type="color"
          value={color ?? fallback}
          disabled={disabled}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      </label>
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
    </div>
  );
}
