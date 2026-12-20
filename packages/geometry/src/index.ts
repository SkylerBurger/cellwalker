export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export * from "./shapes.js";
export * from "./view.js";
export * from "./camera.js";
export * from "./morph.js";
