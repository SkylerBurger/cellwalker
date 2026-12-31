/** The id of the button bar's main row, which is all of it while closed. */
export const BAR_MAIN_ID = "button-bar-main";

/**
 * How far the closed bar hangs over the top of the workspace, in CSS px: down
 * to the end of its main row, plus the card's padding and border below that.
 * The canvas fits the page below this, whether or not a second row shows.
 */
export function closedBarHeight(): number {
  const row = document.getElementById(BAR_MAIN_ID);
  const card = row?.parentElement;
  if (!row || !card) return 0;
  const { paddingBottom, borderBottomWidth } = getComputedStyle(card);
  return (
    row.offsetTop +
    row.offsetHeight +
    parseFloat(paddingBottom) +
    parseFloat(borderBottomWidth)
  );
}
