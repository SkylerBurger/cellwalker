// Copies of the sample comic with a changed walkthrough, for the clips.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { makeZip } from "../../apps/editor/src/book/test-cbz.ts";
import { SAMPLE } from "./site.mjs";

// The cbz package's own copy, so the workspace root needs no ZIP dependency.
const { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } = createRequire(
  new URL("../../packages/cbz/package.json", import.meta.url),
)("@zip.js/zip.js");

const WALKTHROUGH = "walkthrough.json";

async function readSample() {
  const reader = new ZipReader(new Uint8ArrayReader(await readFile(SAMPLE)));
  return Promise.all(
    (await reader.getEntries()).map(async (entry) => ({
      path: entry.filename,
      data: await entry.getData(new Uint8ArrayWriter()),
    })),
  );
}

const parse = (entries) =>
  JSON.parse(
    new TextDecoder().decode(
      entries.find(({ path }) => path === WALKTHROUGH).data,
    ),
  );

async function toFile(entries) {
  return {
    name: "sample.cbz",
    mimeType: "application/vnd.comicbook+zip",
    buffer: Buffer.from(await makeZip(entries).arrayBuffer()),
  };
}

/** The points of each cell on the sample's second page. */
export async function sampleCells() {
  const { views } = parse(await readSample());
  return views[1].cells.map((cell) => cell.shape.points);
}

/** The sample with no walkthrough, so the editor opens it with no cells. */
export async function sampleWithoutCells() {
  const entries = await readSample();
  return toFile(entries.filter(({ path }) => path !== WALKTHROUGH));
}

/** The sample after `change` has edited the cells of its second page. */
export async function sampleWithCells(change) {
  const entries = await readSample();
  const walkthrough = parse(entries);
  change(walkthrough.views[1].cells);
  return toFile(
    entries.map((entry) =>
      entry.path === WALKTHROUGH
        ? { ...entry, data: JSON.stringify(walkthrough) }
        : entry,
    ),
  );
}
