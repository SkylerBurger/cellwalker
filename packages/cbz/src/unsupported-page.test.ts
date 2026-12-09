import { describe, expect, test } from "vitest";
import { openCbz } from "./index.js";
import { makeCbz } from "./test/make-cbz.js";
import { jpeg } from "./test/image-bytes.js";

const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** Patch a header field in every central (`central` offset) and local header. */
async function patch(
  blob: Blob,
  central: number,
  local: number,
  update: (view: DataView, at: number) => void,
): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  for (let i = 0; i + 30 < bytes.length; i++) {
    const sig = view.getUint32(i, true);
    if (sig === CENTRAL) update(view, i + central);
    else if (sig === LOCAL) update(view, i + local);
  }
  return new Blob([bytes]);
}

async function archive(): Promise<Blob> {
  return makeCbz([{ path: "a.jpg", data: jpeg(10, 20) }], {
    compress: false,
  });
}

const encrypted = async () =>
  patch(await archive(), 8, 6, (v, at) =>
    v.setUint16(at, v.getUint16(at, true) | 1, true),
  );
const bzip2 = async () =>
  patch(await archive(), 10, 8, (v, at) => v.setUint16(at, 12, true));

describe("unsupported-page", () => {
  test.each([
    ["encrypted", encrypted],
    ["bzip2 compressed", bzip2],
  ])("%s page rejects from readPage and readPageSize", async (_n, make) => {
    const cbz = await openCbz(await make());
    expect(cbz.pages).toHaveLength(1);
    await expect(cbz.readPage("a.jpg")).rejects.toMatchObject({
      code: "unsupported-page",
    });
    await expect(cbz.readPageSize("a.jpg")).rejects.toMatchObject({
      code: "unsupported-page",
    });
    await cbz.close();
  });

  test("deflated pages still read", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "a.jpg", data: jpeg(10, 20) }]),
    );
    expect(await cbz.readPageSize("a.jpg")).toEqual({ width: 10, height: 20 });
    await cbz.close();
  });
});
