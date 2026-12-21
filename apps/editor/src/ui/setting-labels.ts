import type { SettingKey, SettingValues } from "../model/index.js";

export const SHOW_FULL_PAGE_LABELS: Record<
  SettingValues["showFullPage"],
  string
> = {
  none: "Never",
  before: "Before the cells",
  after: "After the cells",
  both: "Before and after",
};

export const SETTING_LABELS: Record<SettingKey, string> = {
  background: "Background",
  transitionMs: "Transition (ms)",
  showFullPage: "Show full page",
};
