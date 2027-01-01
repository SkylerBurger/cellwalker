// The guide's clips. Each entry returns its frames and one of them, `still`,
// for the picture shown when the clip is not playing.
//
// The apps run on a fake clock that moves on by one frame between screenshots,
// so a clip is smooth, and timed the same, however long a screenshot takes.
import { sampleCells, sampleWithCells, sampleWithoutCells } from "./sample.mjs";
import { openEditor, openViewer, settle } from "./site.mjs";

const FPS = 15;

/** Stops the page's clock. `frame()` moves it on and takes a screenshot. */
async function startRecording(page, screenshot) {
  // The fake clock runs animations every 16 ms. Stopping on one of those ticks
  // puts every recording at the same point between two of them.
  await page.clock.pauseAt(
    await page.evaluate(() => {
      const wait = 1000;
      const ticks = Math.floor(performance.now()) + wait;
      return Date.now() + wait + 16 - (ticks % 16);
    }),
  );
  const frames = [];
  const frame = async () => {
    const n = frames.length;
    await page.clock.runFor(
      Math.round(((n + 1) * 1000) / FPS) - Math.round((n * 1000) / FPS),
    );
    frames.push(await page.screenshot(screenshot));
  };
  const hold = async (seconds) => {
    for (let i = 0; i < Math.round(seconds * FPS); i++) await frame();
  };
  return { frames, frame, hold };
}

/** A recording with a mouse, drawn on the page because screenshots have none. */
async function startMouseRecording(page, screenshot, start) {
  await page.evaluate(() => {
    const cursor = document.createElement("div");
    cursor.id = "guide-cursor";
    cursor.popover = "manual";
    cursor.style.cssText =
      "position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;overflow:visible;pointer-events:none";
    cursor.innerHTML =
      '<svg width="26" height="26" viewBox="0 0 24 24" style="display:block"><path d="M4 2V19L8.5 15L12 22L15 20.5L11.8 14L18 13.5Z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
    document.body.append(cursor);
  });
  const recording = await startRecording(page, screenshot);
  let [x, y] = start;

  const place = async () => {
    await page.mouse.move(x, y);
    await page.evaluate(
      ([x, y]) => {
        const cursor = document.getElementById("guide-cursor");
        // Only what is inside an open dialog shows above it.
        const parent = document.querySelector("dialog[open]") ?? document.body;
        if (cursor.parentNode !== parent) parent.append(cursor);
        if (!cursor.matches(":popover-open")) cursor.showPopover();
        cursor.style.left = `${x - 4}px`;
        cursor.style.top = `${y - 2}px`;
      },
      [x, y],
    );
  };
  await place();

  const moveTo = async ([toX, toY], seconds = 0.6) => {
    const [fromX, fromY] = [x, y];
    const steps = Math.round(seconds * FPS);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const eased = t * t * (3 - 2 * t);
      x = fromX + (toX - fromX) * eased;
      y = fromY + (toY - fromY) * eased;
      await place();
      await recording.frame();
    }
  };
  const press = async () => {
    await page.mouse.down();
    await recording.frame();
  };
  const release = async () => {
    await page.mouse.up();
    await recording.frame();
    await place();
  };
  const click = async (point, seconds) => {
    await moveTo(point, seconds);
    await press();
    await release();
  };
  const drag = async (to, seconds) => {
    await press();
    await moveTo(to, seconds);
    await release();
  };
  return { ...recording, moveTo, click, drag };
}

async function centerOf(locator) {
  const box = await locator.boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
}

const button = (page, name) =>
  centerOf(page.getByRole("button", { name, exact: true }));

/** Drawing the page's first two cells as boxes, and the third as a polygon. */
async function drawCells(browser) {
  const [title, prison, tower] = await sampleCells();
  const page = await openEditor(browser, {
    viewport: { width: 1200, height: 750 },
    comic: await sampleWithoutCells(),
    fakeClock: true,
  });
  await settle(page);
  const image = await page.locator(".canvas-svg image").boundingBox();
  // Walkthrough points are in units of the page's height.
  const onPage = ([x, y]) => [
    image.x + x * image.height,
    image.y + y * image.height,
  ];
  const mouse = await startMouseRecording(
    page,
    // Without the list of views.
    {
      type: "jpeg",
      quality: 95,
      clip: { x: 256, y: 0, width: 944, height: 750 },
    },
    [640, 520],
  );
  await mouse.hold(0.5);

  await mouse.click(await button(page, "Box"));
  for (const points of [title, prison]) {
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    await mouse.moveTo(onPage([Math.min(...xs), Math.min(...ys)]));
    await mouse.drag(onPage([Math.max(...xs), Math.max(...ys)]), 1);
    await mouse.hold(0.2);
  }

  await mouse.click(await button(page, "Polygon"));
  // Clockwise. The other way round, closing the shape early would make it cross
  // itself, so "Close shape" would turn off halfway.
  const [first, ...rest] = tower;
  for (const point of [first, ...rest.reverse(), first]) {
    await mouse.click(onPage(point));
  }
  await mouse.moveTo([1020, 430], 0.8);
  await mouse.hold(1);
  return { fps: FPS, frames: mouse.frames, still: mouse.frames.at(-1) };
}

/** Finding a misplaced corner in Preview by fading the mask, and moving it. */
async function editShape(browser) {
  const page = await openEditor(browser, {
    viewport: { width: 1100, height: 750 },
    comic: await sampleWithCells((cells) => {
      const corner = cells[2].shape.points[2];
      corner[0] += 0.04;
      corner[1] -= 0.06;
    }),
    fakeClock: true,
  });
  await page.locator(".cell-row-select").nth(2).click();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await settle(page, 1500);
  const mouse = await startMouseRecording(
    page,
    { type: "jpeg", quality: 95 },
    [600, 690],
  );
  await mouse.hold(0.7);

  await mouse.click(await button(page, "Edit shape"), 1);
  await mouse.hold(0.4);
  const slider = await page.getByLabel("Mask opacity").boundingBox();
  const sliderAt = (opacity) => [
    slider.x + 8 + (slider.width - 16) * opacity,
    slider.y + slider.height / 2,
  ];
  await mouse.moveTo(sliderAt(1), 0.5);
  await mouse.drag(sliderAt(0.4), 1.2);
  await mouse.hold(0.4);

  const corner = (i) =>
    centerOf(page.locator(`dialog [data-vertex="${i}"]`).first());
  await mouse.moveTo(await corner(2), 0.8);
  const still = mouse.frames.at(-1);
  // Level with the corner to its left, and above the one below it.
  await mouse.drag([(await corner(3))[0], (await corner(1))[1]], 1.2);
  await mouse.hold(0.4);

  await mouse.click(await button(page, "Done"), 0.8);
  await mouse.moveTo([850, 350], 0.6);
  await mouse.hold(0.6);
  return { fps: FPS, frames: mouse.frames, still };
}

/** The viewer going through the sample, from the cover to the last cell. */
async function guidedPlayback(browser) {
  const page = await openViewer(browser, {
    viewport: { width: 320, height: 498 },
    deviceScaleFactor: 2,
    fakeClock: true,
  });
  await page.touchscreen.tap(160, 249);
  await page.locator("#toolbar").waitFor({ state: "hidden" });
  const { frames, hold } = await startRecording(page, { type: "png" });
  await hold(1.3);
  let still;
  for (let cell = 1; cell <= 6; cell++) {
    await page.keyboard.press("ArrowRight");
    await hold(1.9);
    if (cell === 3) still = frames.at(-1);
  }
  return { fps: FPS, frames, still };
}

export const clips = {
  "draw-cells": drawCells,
  "edit-shape": editShape,
  "guided-playback": guidedPlayback,
};
