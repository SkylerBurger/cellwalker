// The tap zones in the settings dialog. Its markup is in index.html, which
// keeps it out of the bundle.
import type { ReadingDirection } from "@panelwalker/format";
import {
  DEFAULT_SETTINGS,
  MAX_MENU_SIZE,
  MIN_MENU_SIZE,
  TAP_ZONE_PRESETS,
  layoutFor,
  layoutZones,
  presetLayout,
  withLayout,
  zonesOnScreen,
  type TapZoneLayout,
  type TapZoneSettings,
} from "./tap-zone-layouts.js";

function drawPreview(
  preview: HTMLElement,
  layout: TapZoneLayout,
  direction: ReadingDirection,
): void {
  const boxes = zonesOnScreen(layoutZones(layout), direction).map((zone) => {
    const box = document.createElement("div");
    box.className = zone.action;
    box.style.left = `${zone.x * 100}%`;
    box.style.top = `${zone.y * 100}%`;
    box.style.width = `${zone.w * 100}%`;
    box.style.height = `${zone.h * 100}%`;
    return box;
  });
  // The first matching zone wins a tap, so it is drawn last, on top.
  preview.replaceChildren(...boxes.reverse());
}

/**
 * Connects the dialog's controls. `onChange` gets the new settings at every
 * change, while the dialog is still open.
 */
export function setUpTapZoneSettings(
  dialog: HTMLDialogElement,
  settings: TapZoneSettings,
  onChange: (settings: TapZoneSettings) => void,
): void {
  function find<T extends HTMLElement>(selector: string): T {
    return dialog.querySelector<T>(selector)!;
  }

  function change(next: TapZoneSettings): void {
    settings = next;
    render();
    onChange(settings);
  }

  /** One direction's controls and preview. Returns what redraws them. */
  function connect(direction: ReadingDirection): () => void {
    const preview = find(`#${direction}-zones .preview`);
    const picker = find<HTMLSelectElement>(`#${direction}-zones select`);
    const slider = find<HTMLInputElement>(`#${direction}-zones [type=range]`);
    for (const { id, label } of TAP_ZONE_PRESETS) {
      picker.add(new Option(label, id));
    }
    const percent = find(`#${direction}-zones output`);
    slider.min = String(MIN_MENU_SIZE);
    slider.max = String(MAX_MENU_SIZE);
    picker.addEventListener("change", () =>
      change(withLayout(settings, direction, presetLayout(picker.value))),
    );
    slider.addEventListener("input", () => {
      const { preset } = layoutFor(settings, direction);
      const layout = { preset, size: slider.valueAsNumber };
      change(withLayout(settings, direction, layout));
    });
    return () => {
      const layout = layoutFor(settings, direction);
      picker.value = layout.preset;
      slider.value = String(layout.size);
      percent.textContent = `${layout.size}%`;
      drawPreview(preview, layout, direction);
    };
  }

  const ownRtl = find<HTMLInputElement>("#own-rtl");
  const rtlControls = find("#rtl-zones .controls");
  const renderLtr = connect("ltr");
  const renderRtl = connect("rtl");
  function render(): void {
    renderLtr();
    renderRtl();
    ownRtl.checked = settings.rtl !== null;
    rtlControls.hidden = settings.rtl === null;
  }

  // A layout of its own starts as the one it had: the other, mirrored.
  ownRtl.addEventListener("change", () =>
    change({ ...settings, rtl: ownRtl.checked ? settings.ltr : null }),
  );

  find("#reset-zones").addEventListener("click", () =>
    change(DEFAULT_SETTINGS),
  );
  // The reader hears arrow keys on the document: they must not turn pages here.
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  render();
}
