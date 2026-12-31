import { beforeEach, describe, expect, it } from "vitest";
import {
  getTray,
  keepTray,
  leaveTray,
  openTrayForField,
  secondRow,
  toggleTray,
} from "./tray-state.js";

beforeEach(() => {
  if (getTray().open) toggleTray();
});

describe("tray state", () => {
  it("starts closed, and More buttons opens and closes it", () => {
    expect(getTray().open).toBe(false);
    toggleTray();
    expect(getTray().open).toBe(true);
    toggleTray();
    expect(getTray().open).toBe(false);
  });

  it("closes after the field if it opened for the field", () => {
    openTrayForField();
    expect(getTray().open).toBe(true);
    leaveTray();
    expect(getTray().open).toBe(false);
  });

  it("stays open after the field if the user had opened it", () => {
    toggleTray();
    openTrayForField();
    leaveTray();
    expect(getTray().open).toBe(true);
  });

  it("stays open once the user moves on to More buttons", () => {
    openTrayForField();
    keepTray();
    leaveTray();
    expect(getTray().open).toBe(true);
  });

  it("forgets the field once closed by hand", () => {
    openTrayForField();
    toggleTray();
    toggleTray();
    leaveTray();
    expect(getTray().open).toBe(true);
  });
});

describe("secondRow", () => {
  it.each([
    [false, false, null],
    [false, true, "tray"],
    [true, false, "polygon"],
    [true, true, "polygon"],
  ])("drawing %s, tray open %s: %s", (drawing, open, row) => {
    expect(secondRow(drawing, open)).toBe(row);
  });
});
