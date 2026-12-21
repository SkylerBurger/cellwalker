import { useId, useState } from "react";
import type { SettingKey, SettingValues } from "../model/index.js";
import { SHOW_FULL_PAGE_LABELS } from "./setting-labels.js";
import { parseTransitionMs } from "../state/settings-actions.js";

// Inputs for the three display settings, shared by the book panel and the
// per-view controls. Each reports only values the schema accepts.

interface FieldProps<K extends SettingKey> {
  value: SettingValues[K];
  disabled?: boolean;
  label: string;
  onChange: (value: SettingValues[K]) => void;
}

export function BackgroundField(p: FieldProps<"background">) {
  return (
    <label className="setting">
      <span>{p.label}</span>
      <input
        type="color"
        value={p.value.toLowerCase()}
        disabled={p.disabled}
        onChange={(e) => p.onChange(e.currentTarget.value)}
      />
    </label>
  );
}

function errorOf(text: string): string | null {
  const parsed = parseTransitionMs(text);
  return parsed.ok ? null : parsed.message;
}

export function TransitionField(p: FieldProps<"transitionMs">) {
  const errorId = useId();
  // What the user is typing while the field has focus; null shows the value.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(p.value);
  const error = draft === null ? null : errorOf(draft);

  return (
    <label className="setting">
      <span>{p.label}</span>
      <input
        type="text"
        inputMode="numeric"
        className="setting-number"
        value={text}
        disabled={p.disabled}
        aria-invalid={error !== null}
        aria-describedby={error !== null ? errorId : undefined}
        onChange={(e) => {
          const next = e.currentTarget.value;
          setDraft(next);
          const parsed = parseTransitionMs(next);
          if (parsed.ok && parsed.value !== p.value) p.onChange(parsed.value);
        }}
        onBlur={() => setDraft(null)}
      />
      {error !== null && (
        <span id={errorId} className="setting-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

export function ShowFullPageField(p: FieldProps<"showFullPage">) {
  return (
    <label className="setting">
      <span>{p.label}</span>
      <select
        value={p.value}
        disabled={p.disabled}
        onChange={(e) =>
          p.onChange(e.currentTarget.value as SettingValues["showFullPage"])
        }
      >
        {(
          Object.keys(SHOW_FULL_PAGE_LABELS) as SettingValues["showFullPage"][]
        ).map((v) => (
          <option key={v} value={v}>
            {SHOW_FULL_PAGE_LABELS[v]}
          </option>
        ))}
      </select>
    </label>
  );
}
