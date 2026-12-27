/** Where a tile is, in any coordinates the tiles share. */
export interface TileBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface GridKeyInput {
  key: string;
  /** Index into `tiles`. */
  current: number;
  /** The tiles that can be picked, in reading order, wrapped into rows. */
  tiles: readonly TileBox[];
  /** The height of the visible part of the grid, for PageUp and PageDown. */
  viewHeight: number;
  /** Rows fill from right to left. */
  rtl: boolean;
}

/** The index of each row's first tile. A tile well below its row starts a new one. */
function rowStarts(tiles: readonly TileBox[]): number[] {
  const starts: number[] = [];
  tiles.forEach((tile, i) => {
    const first = tiles[starts.at(-1) ?? -1];
    if (!first || tile.top - first.top > first.height / 2) starts.push(i);
  });
  return starts;
}

const center = (tile: TileBox) => tile.left + tile.width / 2;

/**
 * The tile a key moves to in a grid of tiles of different widths, or null if
 * the key does not move. Nothing wraps from one end of the grid to the other:
 * at an edge, the current tile is returned.
 */
export function gridKeyTarget({
  key,
  current,
  tiles,
  viewHeight,
  rtl,
}: GridKeyInput): number | null {
  const from = tiles[current];
  if (!from) return null;
  const last = tiles.length - 1;
  const step = (by: number) => Math.max(0, Math.min(current + by, last));

  switch (key) {
    case "ArrowRight":
      return step(rtl ? -1 : 1);
    case "ArrowLeft":
      return step(rtl ? 1 : -1);
    case "Home":
      return 0;
    case "End":
      return last;
    case "ArrowUp":
    case "ArrowDown":
    case "PageUp":
    case "PageDown":
      break;
    default:
      return null;
  }

  const starts = rowStarts(tiles);
  const row = starts.findLastIndex((start) => start <= current);
  const by = key === "ArrowUp" || key === "PageUp" ? -1 : 1;
  let target = row + by;
  if (starts[target] === undefined) return current;
  if (key === "PageUp" || key === "PageDown") {
    // As far as both rows still fit in view, but always at least one row.
    const fits = (index: number) => {
      const start = starts[index];
      if (start === undefined) return false;
      return Math.abs(tiles[start]!.top - from.top) + from.height <= viewHeight;
    };
    while (fits(target + by)) target += by;
  }

  let best = starts[target]!;
  const end = starts[target + 1] ?? tiles.length;
  for (let i = best + 1; i < end; i++) {
    const distance = (index: number) =>
      Math.abs(center(tiles[index]!) - center(from));
    if (distance(i) < distance(best)) best = i;
  }
  return best;
}

/**
 * How far a key scrolls the grid instead of moving to `target`, or null if it
 * should move. Pages that can't be picked are only seen this way: past the
 * first or last tile, or in a gap too long to jump over. Infinite for an end.
 */
export function gridKeyScroll({
  key,
  current,
  target,
  tiles,
  viewTop,
  viewHeight,
}: Pick<GridKeyInput, "key" | "current" | "tiles" | "viewHeight"> & {
  /** From `gridKeyTarget`. */
  target: number;
  /** The top of the visible part, in the tiles' coordinates. */
  viewTop: number;
}): number | null {
  const tile = tiles[target];
  if (!tile) return null;
  if (key === "Home") return target === current ? -Infinity : null;
  if (key === "End") return target === current ? Infinity : null;
  const page = key === "PageUp" || key === "PageDown";
  if (!page && key !== "ArrowUp" && key !== "ArrowDown") return null;

  const up = key === "ArrowUp" || key === "PageUp";
  /** How much of the way to the tile is out of sight. */
  const beyond = up
    ? viewTop - tile.top
    : tile.top + tile.height - (viewTop + viewHeight);
  if (target !== current && beyond <= Math.max(viewHeight, 2 * tile.height)) {
    return null;
  }
  const step = page ? viewHeight : tile.height;
  return up ? -step : step;
}
