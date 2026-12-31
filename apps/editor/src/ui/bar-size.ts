/** The id of the button bar's main row, which is all of it while closed. */
export const BAR_MAIN_ID = "button-bar-main";
/** The id of the space between the panels, which the canvas fills. */
export const STAGE_ID = "stage";

/** Space kept between the bar and a panel, in CSS px. */
const BAR_GAP = 8;

/**
 * Whether the bar can hang between the panels. It is centred on the window, so
 * the wider panel decides.
 */
export function barFits(
  barWidth: number,
  windowWidth: number,
  stage: { left: number; right: number },
): boolean {
  const middle = windowWidth / 2;
  const reach = Math.min(middle - stage.left, stage.right - middle);
  return barWidth / 2 + BAR_GAP <= reach;
}

/** Measures whether `bar` fits, by its buttons: a strip is wider than they are. */
export function measureBarFits(bar: HTMLElement): boolean {
  const stage = document.getElementById(STAGE_ID)?.getBoundingClientRect();
  if (!stage) return true;
  const { paddingLeft, paddingRight } = getComputedStyle(bar);
  let width = 0;
  for (const row of bar.querySelectorAll(":scope > .bar-row")) {
    // The tooltips and dialogs are in the rows too, but show elsewhere.
    const items = [...row.querySelectorAll(":scope > :not([popover], dialog)")]
      .map((item) => item.getBoundingClientRect())
      .filter((item) => item.width > 0);
    const left = Math.min(...items.map((item) => item.left));
    const right = Math.max(...items.map((item) => item.right));
    if (items.length > 0) width = Math.max(width, right - left);
  }
  width += parseFloat(paddingLeft) + parseFloat(paddingRight);
  return barFits(width, document.documentElement.clientWidth, stage);
}

/** How much height the bar takes from the workspace: none, unless a strip. */
export function stripHeight(): number {
  const bar = document.getElementById(BAR_MAIN_ID)?.parentElement;
  if (!bar || getComputedStyle(bar).position === "absolute") return 0;
  return bar.getBoundingClientRect().height;
}

/**
 * How far the closed bar hangs over the top of the workspace, in CSS px: down
 * to the end of its main row, plus the card's padding and border below that.
 * The canvas fits the page below this, whether or not a second row shows. A
 * strip covers nothing.
 */
export function closedBarHeight(): number {
  const row = document.getElementById(BAR_MAIN_ID);
  const card = row?.parentElement;
  if (!row || !card) return 0;
  const { position, paddingBottom, borderBottomWidth } = getComputedStyle(card);
  if (position !== "absolute") return 0;
  return (
    row.offsetTop +
    row.offsetHeight +
    parseFloat(paddingBottom) +
    parseFloat(borderBottomWidth)
  );
}
