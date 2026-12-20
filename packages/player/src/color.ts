/** A color as red, green and blue channels, each 0..255. */
export type Rgb = readonly [number, number, number];

/**
 * Parses `#RRGGBB` (case-insensitive) into channels.
 *
 * @throws RangeError if `hex` is not a 6-digit hex color.
 */
export function parseHexColor(hex: string): Rgb {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
    throw new RangeError(`not a #RRGGBB color: ${hex}`);
  }
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Formats channels as lowercase `#rrggbb`, rounding each to an integer. */
export function formatHexColor(rgb: Rgb): string {
  let hex = "#";
  for (const channel of rgb) {
    const c = Math.min(Math.max(Math.round(channel), 0), 255);
    hex += c.toString(16).padStart(2, "0");
  }
  return hex;
}

/** Blends two colors per channel in sRGB (no gamma conversion). */
export function mixColors(from: Rgb, to: Rgb, t: number): Rgb {
  return [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ];
}
