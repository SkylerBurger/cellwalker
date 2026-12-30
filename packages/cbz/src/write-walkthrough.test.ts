import { describe, expect, test } from "vitest";
import {
  BlobReader,
  Uint8ArrayWriter,
  ZipReader,
  type FileEntry,
} from "@zip.js/zip.js";
import type { Walkthrough } from "@panelwalker/format";
import {
  openWritableCbz,
  type WriteWalkthroughOptions,
} from "./writable-cbz.js";
import type { CbzError } from "./cbz.js";
import { crc32 } from "./crc32.js";
import { sha256Hex } from "./sha256.js";
import { makeCbz } from "./test/make-cbz.js";
import { renameEntry } from "./test/rename-entries.js";
import { SpyBlob } from "./test/spy-blob.js";

const sha = (c: string) => c.repeat(64);

function walkthrough(sha256?: string): Walkthrough {
  return {
    format: "cellwalker-walkthrough",
    version: "0.1",
    pages: [
      { file: "001.jpg", width: 100, height: 200, ...(sha256 && { sha256 }) },
      { file: "002.png", width: 100, height: 200, ...(sha256 && { sha256 }) },
    ],
    views: [{ id: "cover", pages: ["001.jpg"], cells: [] }],
  };
}

const baseEntries = [
  { path: "001.jpg", data: new Uint8Array(2000).fill(7) }, // compressible
  { path: "002.png", data: new Uint8Array([9, 8, 7, 6, 5]), store: true },
  {
    path: "ComicInfo.xml",
    data: "<ComicInfo>" + "x".repeat(500) + "</ComicInfo>",
  },
  { path: "extras/walkthrough.json", data: '{"nested":true}' },
  { path: "extras/" },
];

async function rawEntries(blob: Blob) {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  const entries = await reader.getEntries();
  const out = new Map<
    string,
    {
      meta: unknown;
      raw?: Uint8Array;
      data?: Uint8Array;
    }
  >();
  for (const e of entries) {
    const meta = {
      directory: e.directory,
      compressionMethod: e.compressionMethod,
      compressedSize: e.compressedSize,
      uncompressedSize: e.uncompressedSize,
      crc32: e.signature,
    };
    if (e.directory) {
      out.set(e.filename, { meta });
      continue;
    }
    const f = e as FileEntry;
    const raw = await f.getData(new Uint8ArrayWriter(), {
      passThrough: true,
      useWebWorkers: false,
    });
    const data = await f.getData(new Uint8ArrayWriter(), {
      useWebWorkers: false,
    });
    out.set(e.filename, { meta, raw, data });
  }
  await reader.close();
  return { names: entries.map((e) => e.filename), map: out };
}

async function readBack(blob: Blob) {
  const cbz = await openWritableCbz(blob);
  const result = await cbz.readWalkthrough();
  return { cbz, result };
}

/** Flip a byte of a stored entry's data, so its CRC no longer matches. */
async function corruptEntry(blob: Blob, path: string): Promise<Blob> {
  return patchHeaders(blob, path, (view, at, central) => {
    if (central) return;
    const extra = view.getUint16(at + 28, true);
    const data = at + 30 + path.length + extra;
    view.setUint8(data, view.getUint8(data) ^ 0xff);
  });
}

/** Set the "encrypted" flag of an entry. */
async function encryptEntry(blob: Blob, path: string): Promise<Blob> {
  return patchHeaders(blob, path, (view, at, central) => {
    const flags = at + (central ? 8 : 6);
    view.setUint16(flags, view.getUint16(flags, true) | 1, true);
  });
}

async function patchHeaders(
  blob: Blob,
  path: string,
  update: (view: DataView, at: number, central: boolean) => void,
): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const nameAt = (at: number) =>
    new TextDecoder().decode(bytes.subarray(at, at + path.length));
  let patched = 0;
  for (let i = 0; i + 46 < bytes.length; i++) {
    const signature = view.getUint32(i, true);
    const central = signature === 0x02014b50;
    if (!central && signature !== 0x04034b50) continue;
    if (nameAt(i + (central ? 46 : 30)) !== path) continue;
    update(view, i, central);
    patched++;
  }
  expect(patched).toBe(2); // one local and one central header
  return new Blob([bytes]);
}

/** A walkthrough listing `files`, each with a stale `sha256`. */
function listing(...files: string[]): Walkthrough {
  return {
    ...walkthrough(),
    pages: files.map((file) => ({
      file,
      width: 100,
      height: 200,
      sha256: sha("a"),
    })),
    views: [{ id: "cover", pages: [files[0]!], cells: [] }],
  };
}

/** Write `input` and return the saved `sha256` of each listed file. */
async function savedHashes(
  source: Blob,
  input: Walkthrough,
  maxPageBytes?: number,
) {
  const cbz = await openWritableCbz(
    source,
    maxPageBytes === undefined ? {} : { maxPageBytes },
  );
  const snapshot = structuredClone(input);
  const out = await cbz.writeWalkthrough(input);
  expect(input).toEqual(snapshot);
  await cbz.close();
  const { cbz: back, result } = await readBack(out);
  await back.close();
  if (!result?.ok) throw new Error("the written walkthrough did not parse");
  return {
    out,
    hashes: Object.fromEntries(
      result.walkthrough.pages.map((p) => [p.file, p.sha256]),
    ),
  };
}

describe("writeWalkthrough", () => {
  test("round trip onto a CBZ with no walkthrough", async () => {
    const source = await openWritableCbz(await makeCbz(baseEntries));
    const out = await source.writeWalkthrough(walkthrough());
    const { cbz, result } = await readBack(out);
    expect(cbz.hasWalkthrough()).toBe(true);
    expect(result?.ok).toBe(true);
    if (result?.ok) {
      const expected = walkthrough();
      for (const page of expected.pages) {
        page.sha256 = await source.hashPage(page.file);
      }
      expect(result.walkthrough).toEqual(expected);
    }
    expect(cbz.pages.map((p) => p.path)).toEqual(
      source.pages.map((p) => p.path),
    );
    await source.close();
    await cbz.close();
  });

  test("copies every original entry byte for byte", async () => {
    const srcBlob = await makeCbz(baseEntries);
    const cbz = await openWritableCbz(srcBlob);
    const out = await cbz.writeWalkthrough(walkthrough());
    const before = await rawEntries(srcBlob);
    const after = await rawEntries(out);
    for (const name of before.names) {
      expect(after.map.get(name), name).toEqual(before.map.get(name));
    }
    // Both compression methods are covered.
    const methods = new Set(
      [...before.map.values()].map(
        (v) => (v.meta as { compressionMethod: number }).compressionMethod,
      ),
    );
    expect(methods.size).toBeGreaterThan(1);
    await cbz.close();
  });

  test("replaces an existing root walkthrough.json", async () => {
    const cbz = await openWritableCbz(
      await makeCbz([
        ...baseEntries,
        { path: "walkthrough.json", data: '{"old":true}' },
      ]),
    );
    const out = await cbz.writeWalkthrough(walkthrough());
    const { names } = await rawEntries(out);
    expect(names.filter((n) => n === "walkthrough.json")).toHaveLength(1);
    expect(names).toContain("extras/walkthrough.json");
    const { cbz: back, result } = await readBack(out);
    expect(result?.ok).toBe(true);
    await back.close();
    await cbz.close();
  });

  test("replaces every root case-variant with one lowercase entry", async () => {
    const cbz = await openWritableCbz(
      await makeCbz([
        ...baseEntries,
        { path: "Walkthrough.JSON", data: '{"old":1}' },
        { path: "WALKTHROUGH.json", data: '{"old":2}' },
      ]),
    );
    const out = await cbz.writeWalkthrough(walkthrough());
    const { names } = await rawEntries(out);
    expect(names.filter((n) => n.toLowerCase() === "walkthrough.json")).toEqual(
      ["walkthrough.json"],
    );
    expect(names).toContain("extras/walkthrough.json");
    const { cbz: back, result } = await readBack(out);
    expect(result?.ok).toBe(true);
    await back.close();
    await cbz.close();
  });

  test("preserves the archive comment", async () => {
    const cbz = await openWritableCbz(
      await makeCbz(baseEntries, { comment: "hello comment" }),
    );
    const out = await cbz.writeWalkthrough(walkthrough());
    const reader = new ZipReader(new BlobReader(out), {
      useWebWorkers: false,
    });
    await reader.getEntries();
    expect(new TextDecoder().decode(reader.comment)).toBe("hello comment");
    await reader.close();
    await cbz.close();
  });

  describe("fingerprints", () => {
    test("overwrites stale values without mutating the input", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      const input = walkthrough(sha("a"));
      const snapshot = structuredClone(input);
      const out = await cbz.writeWalkthrough(input);
      expect(input).toEqual(snapshot);
      const { cbz: back, result } = await readBack(out);
      expect(result?.ok).toBe(true);
      if (result?.ok) {
        for (const page of result.walkthrough.pages) {
          expect(page.sha256).toBe(await cbz.hashPage(page.file));
          expect(page.sha256).not.toBe(sha("a"));
        }
      }
      await back.close();
      await cbz.close();
    });

    test("fingerprints: false writes sha256 as given", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      for (const input of [walkthrough(), walkthrough(sha("b"))]) {
        const out = await cbz.writeWalkthrough(input, { fingerprints: false });
        const { cbz: back, result } = await readBack(out);
        expect(result?.ok).toBe(true);
        if (result?.ok) {
          expect(result.walkthrough.pages.map((p) => p.sha256)).toEqual(
            input.pages.map((p) => p.sha256),
          );
        }
        await back.close();
      }
      await cbz.close();
    });

    test("a listed page missing from the CBZ is kept as it is", async () => {
      const cbz = await openWritableCbz(await makeCbz([baseEntries[0]!]));
      for (const prior of [undefined, sha("c")]) {
        const input = walkthrough();
        input.pages[1] = {
          ...input.pages[1]!,
          ...(prior && { sha256: prior }),
        };
        const snapshot = structuredClone(input);
        const out = await cbz.writeWalkthrough(input);
        expect(input).toEqual(snapshot);
        const { cbz: back, result } = await readBack(out);
        expect(result?.ok).toBe(true);
        if (result?.ok) {
          const [present, missing] = result.walkthrough.pages;
          expect(present!.sha256).toBe(await cbz.hashPage("001.jpg"));
          expect(missing).toEqual(input.pages[1]);
          expect(missing!.sha256).toBe(prior);
        }
        await back.close();
      }
      await cbz.close();
    });

    test.each(["scan.bmp", "scan.tif", "__MACOSX/a.jpg", ".hidden/a.jpg"])(
      "a listed file that is not a page is hashed: %s",
      async (path) => {
        const data = new Uint8Array(300).fill(4);
        const source = await makeCbz([baseEntries[0]!, { path, data }]);
        const { hashes } = await savedHashes(source, listing("001.jpg", path));
        expect(hashes[path]).toBe(await sha256Hex(data));

        // It is still not a page.
        const cbz = await openWritableCbz(source);
        expect(cbz.pages.map((p) => p.path)).toEqual(["001.jpg"]);
        await expect(cbz.hashPage(path)).rejects.toMatchObject({
          code: "page-not-found",
        });
        await cbz.close();
      },
    );

    test.each([true, false])(
      "sha256 is left out over maxPageBytes (stored: %s)",
      async (store) => {
        const atLimit = new Uint8Array(100).fill(1);
        const over = new Uint8Array(101).fill(2);
        const source = await makeCbz([
          { path: "1.jpg", data: atLimit, store },
          { path: "2.jpg", data: over, store },
          { path: "3.bmp", data: over, store },
        ]);
        const { out, hashes } = await savedHashes(
          source,
          listing("1.jpg", "2.jpg", "3.bmp"),
          100,
        );
        expect(hashes).toEqual({
          "1.jpg": await sha256Hex(atLimit),
          "2.jpg": undefined,
          "3.bmp": undefined,
        });
        const before = await rawEntries(source);
        const after = await rawEntries(out);
        for (const name of before.names) {
          expect(after.map.get(name)).toEqual(before.map.get(name));
        }
      },
    );

    describe.each([
      ["corrupt", corruptEntry, "corrupt-page"],
      ["encrypted", encryptEntry, "unsupported-page"],
    ] as const)("%s file", (_name, damage, code) => {
      test("sha256 is left out when it is not a page", async () => {
        const source = await damage(
          await makeCbz([baseEntries[0]!, { path: "scan.bmp", store: true }]),
          "scan.bmp",
        );
        const { hashes } = await savedHashes(
          source,
          listing("001.jpg", "scan.bmp"),
        );
        expect(hashes["001.jpg"]).toMatch(/^[0-9a-f]{64}$/);
        expect(hashes["scan.bmp"]).toBeUndefined();
      });

      test("sha256 is left out when it is a page over maxPageBytes", async () => {
        const data = new Uint8Array(101).fill(2);
        const source = await damage(
          await makeCbz([{ path: "001.jpg", data, store: true }]),
          "001.jpg",
        );
        const { hashes } = await savedHashes(source, listing("001.jpg"), 100);
        expect(hashes).toEqual({ "001.jpg": undefined });
      });

      test("the save rejects when it is a page", async () => {
        const cbz = await openWritableCbz(
          await damage(
            await makeCbz([{ path: "001.jpg", store: true }]),
            "001.jpg",
          ),
        );
        await expect(
          cbz.writeWalkthrough(listing("001.jpg")),
        ).rejects.toMatchObject({ code });
        await cbz.close();
      });
    });

    test("a listed root walkthrough.json is kept as it is", async () => {
      const source = await makeCbz([
        baseEntries[0]!,
        { path: "walkthrough.json", data: "{}" },
      ]);
      const { hashes } = await savedHashes(
        source,
        listing("001.jpg", "walkthrough.json"),
      );
      expect(hashes["walkthrough.json"]).toBe(sha("a"));
    });

    test("a present page that cannot be hashed still rejects", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      await cbz.close();
      await expect(cbz.writeWalkthrough(walkthrough())).rejects.toMatchObject({
        code: "closed",
      } satisfies Partial<CbzError>);
    });
  });

  test("an invalid walkthrough rejects invalid-walkthrough before any page is read", async () => {
    const spy = new SpyBlob([await makeCbz(baseEntries)]);
    const cbz = await openWritableCbz(spy);
    const sliced = spy.ranges.length;
    const invalid = walkthrough();
    // A view with no pages fails the base schema.
    invalid.views = [{ id: "v", pages: [], cells: [] }];
    await expect(cbz.writeWalkthrough(invalid)).rejects.toMatchObject({
      name: "CbzError",
      code: "invalid-walkthrough",
      cause: expect.anything() as unknown,
    } satisfies Partial<CbzError>);
    // No page (or anything else) was sliced from the source.
    expect(spy.ranges).toHaveLength(sliced);
    // Control: a valid write does read the source.
    await cbz.writeWalkthrough(walkthrough());
    expect(spy.ranges.length).toBeGreaterThan(sliced);
    await cbz.close();
  });

  test.each([
    {
      rule: "a view using an unlisted page",
      path: "views.0.pages.0",
      problem: "not listed",
      mutate: (w: Walkthrough) => {
        w.views = [{ id: "v", pages: ["003.jpg"], cells: [] }];
      },
    },
    {
      rule: "a duplicate page file",
      path: "pages.1.file",
      problem: "already listed",
      mutate: (w: Walkthrough) => {
        w.pages = [w.pages[0]!, { ...w.pages[0]! }];
      },
    },
    {
      rule: "a duplicate id",
      path: "views.1.id",
      problem: "already used",
      mutate: (w: Walkthrough) => {
        w.views = [
          { id: "cover", pages: ["001.jpg"], cells: [] },
          { id: "cover", pages: ["002.png"], cells: [] },
        ];
      },
    },
  ])(
    "$rule rejects invalid-walkthrough before any page is read",
    async ({ mutate, path, problem }) => {
      const spy = new SpyBlob([await makeCbz(baseEntries)]);
      const cbz = await openWritableCbz(spy);
      const sliced = spy.ranges.length;
      const invalid = walkthrough();
      mutate(invalid);
      // Default fingerprints: a late failure would have hashed pages first.
      const error = await cbz
        .writeWalkthrough(invalid)
        .catch((e: unknown) => e);
      expect(error).toMatchObject({
        name: "CbzError",
        code: "invalid-walkthrough",
        cause: expect.anything() as unknown,
      } satisfies Partial<CbzError>);
      expect((error as CbzError).message).toContain(path);
      expect((error as CbzError).message).toContain(problem);
      expect(spy.ranges).toHaveLength(sliced);
      await cbz.close();
    },
  );

  describe("pageOrder", () => {
    const order = ["002.png", "001.jpg"];

    test("renames the pages and every reference to them", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      const input = walkthrough();
      const snapshot = structuredClone(input);
      const hash = await cbz.hashPage("001.jpg");
      const out = await cbz.writeWalkthrough(input, { pageOrder: order });
      expect(input).toEqual(snapshot);

      const { cbz: back, result } = await readBack(out);
      expect(back.pages.map((p) => p.path)).toEqual(["001.png", "002.jpg"]);
      if (!result?.ok) throw new Error("the walkthrough did not parse");
      expect(result.walkthrough.views[0]!.pages).toEqual(["002.jpg"]);
      expect(result.walkthrough.pages.map((p) => p.file)).toEqual([
        "002.jpg",
        "001.png",
      ]);
      expect(result.walkthrough.pages[0]!.sha256).toBe(hash);
      expect(await back.hashPage("002.jpg")).toBe(hash);
      expect(await back.fingerprint()).not.toBe(await cbz.fingerprint());
      expect([...cbz.pageRenames(input, order)]).toEqual([
        ["002.png", "001.png"],
        ["001.jpg", "002.jpg"],
      ]);
      await back.close();
      await cbz.close();
    });

    test("copies every entry raw, and the comment", async () => {
      const source = await makeCbz(baseEntries, { comment: "hi" });
      const cbz = await openWritableCbz(source);
      const out = await cbz.writeWalkthrough(walkthrough(), {
        pageOrder: order,
      });
      const before = await rawEntries(source);
      const after = await rawEntries(out);
      const renames = cbz.pageRenames(walkthrough(), order);
      expect(after.names).toHaveLength(before.names.length + 1);
      for (const name of before.names) {
        const now = renames.get(name) ?? name;
        expect(after.map.get(now), name).toEqual(before.map.get(name));
      }
      const reader = new ZipReader(new BlobReader(out), {
        useWebWorkers: false,
      });
      await reader.getEntries();
      expect(new TextDecoder().decode(reader.comment)).toBe("hi");
      await reader.close();
      await cbz.close();
    });

    test("changes no name when the order is the current one", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      const plain = await cbz.writeWalkthrough(walkthrough());
      const ordered = await cbz.writeWalkthrough(walkthrough(), {
        pageOrder: ["001.jpg", "002.png"],
      });
      expect((await rawEntries(ordered)).names).toEqual(
        (await rawEntries(plain)).names,
      );
      await cbz.close();
    });

    test("does not take the name of a listed file that is missing", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      const input = listing("001.jpg", "002.png", "002.jpg");
      const out = await cbz.writeWalkthrough(input, { pageOrder: order });
      const { cbz: back, result } = await readBack(out);
      expect(result?.ok).toBe(true);
      expect(back.pages.map((p) => p.path)).not.toContain("002.jpg");
      await back.close();
      await cbz.close();
    });

    test("does not use a reserved name", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      const reservedNames = ["002.jpg", "001.jpg"];
      const renames = cbz.pageRenames(walkthrough(), order, { reservedNames });
      expect([...renames.values()]).not.toContain("002.jpg");
      const out = await cbz.writeWalkthrough(walkthrough(), {
        pageOrder: order,
        reservedNames,
      });
      const { cbz: back } = await readBack(out);
      expect(back.pages.map((p) => p.path)).toEqual([...renames.values()]);
      await back.close();
      await cbz.close();
    });

    test("renames an encrypted page it cannot read", async () => {
      const source = await encryptEntry(await makeCbz(baseEntries), "002.png");
      const cbz = await openWritableCbz(source);
      const out = await cbz.writeWalkthrough(listing("001.jpg"), {
        pageOrder: order,
      });
      const { cbz: back } = await readBack(out);
      expect(back.pages.map((p) => p.path)).toEqual(["001.png", "002.jpg"]);
      await expect(back.readPage("001.png")).rejects.toMatchObject({
        code: "unsupported-page",
      });
      await back.close();
      await cbz.close();
    });

    test.each([
      ["a page is left out", ["001.jpg"]],
      ["a page is repeated", ["001.jpg", "001.jpg"]],
      ["a page is unknown", ["001.jpg", "003.jpg"]],
    ])("rejects when %s", async (_, pageOrder) => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      await expect(
        cbz.writeWalkthrough(walkthrough(), { pageOrder }),
      ).rejects.toThrow(RangeError);
      await cbz.close();
    });
  });

  describe("addedPages and removedPages", () => {
    const image = new Blob([new Uint8Array([1, 2, 3, 4])]);
    const addedPages = new Map([["001a.png", image]]);
    const withBlank = ["001.jpg", "001a.png", "002.png"];

    test("adds a page and keeps every other entry as it was", async () => {
      const source = await makeCbz(baseEntries);
      const cbz = await openWritableCbz(source);
      const out = await cbz.writeWalkthrough(
        listing("001.jpg", "001a.png", "002.png"),
        { pageOrder: withBlank, addedPages },
      );
      const before = await rawEntries(source);
      const after = await rawEntries(out);
      expect(after.names).toHaveLength(before.names.length + 2);
      for (const name of before.names) {
        expect(after.map.get(name), name).toEqual(before.map.get(name));
      }
      const { cbz: back, result } = await readBack(out);
      expect(back.pages.map((p) => p.path)).toEqual(withBlank);
      expect(await (await back.readPage("001a.png")).arrayBuffer()).toEqual(
        await image.arrayBuffer(),
      );
      if (!result?.ok) throw new Error("the walkthrough did not parse");
      expect(result.walkthrough.pages[1]!.sha256).toBe(await sha256Hex(image));
      await back.close();
      await cbz.close();
    });

    test("writes an added page so that streaming readers can read it", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      const out = await cbz.writeWalkthrough(walkthrough(), {
        pageOrder: withBlank,
        addedPages,
      });
      let checked = false;
      await patchHeaders(out, "001a.png", (view, at, central) => {
        if (central) return;
        checked = true;
        expect(view.getUint16(at + 6, true) & 8).toBe(0); // no data descriptor
        expect(view.getUint16(at + 8, true)).toBe(0); // stored
        expect(view.getUint32(at + 14, true)).toBe(
          crc32(new Uint8Array([1, 2, 3, 4])),
        );
        expect(view.getUint32(at + 18, true)).toBe(4);
        expect(view.getUint32(at + 22, true)).toBe(4);
      });
      expect(checked).toBe(true);
      await cbz.close();
    });

    test("renames an added page along with the others", async () => {
      const source = await makeCbz(baseEntries);
      const cbz = await openWritableCbz(source);
      const pageOrder = ["001a.png", "001.jpg", "002.png"];
      const input = listing("001a.png", "001.jpg", "002.png");
      const renames = cbz.pageRenames(input, pageOrder, { addedPages });
      const out = await cbz.writeWalkthrough(input, { pageOrder, addedPages });
      const { cbz: back, result } = await readBack(out);
      const paths = back.pages.map((p) => p.path);
      expect(paths).toEqual(pageOrder.map((p) => renames.get(p) ?? p));
      expect(await (await back.readPage(paths[0]!)).arrayBuffer()).toEqual(
        await image.arrayBuffer(),
      );
      expect(await back.hashPage(paths[1]!)).toBe(
        await cbz.hashPage("001.jpg"),
      );
      if (!result?.ok) throw new Error("the walkthrough did not parse");
      expect(result.walkthrough.pages.map((p) => p.file)).toEqual(paths);
      await back.close();
      await cbz.close();
    });

    test("removing an added page again gives the same pages", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      const saved = await openWritableCbz(
        await cbz.writeWalkthrough(walkthrough(), {
          pageOrder: withBlank,
          addedPages,
        }),
      );
      const out = await saved.writeWalkthrough(walkthrough(), {
        pageOrder: ["001.jpg", "002.png"],
        removedPages: ["001a.png"],
      });
      const { cbz: back } = await readBack(out);
      expect(await back.fingerprint()).toBe(await cbz.fingerprint());
      expect((await rawEntries(out)).names).toContain("ComicInfo.xml");
      await back.close();
      await saved.close();
      await cbz.close();
    });

    test("keeps a removed page the walkthrough lists as a missing file", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      const input = listing("001.jpg", "002.png");
      const out = await cbz.writeWalkthrough(input, {
        pageOrder: ["001a.png", "001.jpg"],
        addedPages,
        removedPages: ["002.png"],
      });
      const { cbz: back, result } = await readBack(out);
      expect(back.pages).toHaveLength(2);
      expect(back.pages.map((p) => p.path)).not.toContain("002.png");
      if (!result?.ok) throw new Error("the walkthrough did not parse");
      expect(result.walkthrough.pages[1]).toEqual(input.pages[1]);
      await back.close();
      await cbz.close();
    });

    test("can add a page under the name of a removed one's neighbor", async () => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      const pageOrder = ["001a.png", "001.jpg"];
      const input = listing("001.jpg");
      const out = await cbz.writeWalkthrough(input, {
        pageOrder,
        addedPages,
        removedPages: ["002.png"],
      });
      const { cbz: back } = await readBack(out);
      expect(back.pages).toHaveLength(2);
      expect(await back.hashPage(back.pages[1]!.path)).toBe(
        await cbz.hashPage("001.jpg"),
      );
      await back.close();
      await cbz.close();
    });

    test.each<[string, WriteWalkthroughOptions]>([
      ["an added page has no place", { addedPages }],
      ["a removed page has no order", { removedPages: ["002.png"] }],
      [
        "an added page is not in the order",
        { addedPages, pageOrder: ["001.jpg", "002.png"] },
      ],
      [
        "an added page is already there",
        {
          addedPages: new Map([["002.png", image]]),
          pageOrder: ["001.jpg", "002.png"],
        },
      ],
      [
        "an added file is not a page",
        {
          addedPages: new Map([["note.txt", image]]),
          pageOrder: ["001.jpg", "note.txt", "002.png"],
        },
      ],
      [
        "a removed page is still in the order",
        { removedPages: ["002.png"], pageOrder: ["001.jpg", "002.png"] },
      ],
      [
        "a removed file is not a page",
        {
          removedPages: ["ComicInfo.xml"],
          pageOrder: ["001.jpg", "002.png"],
        },
      ],
    ])("rejects when %s", async (_, options) => {
      const cbz = await openWritableCbz(await makeCbz(baseEntries));
      await expect(
        cbz.writeWalkthrough(walkthrough(), options),
      ).rejects.toThrow(RangeError);
      await cbz.close();
    });
  });

  describe("ComicInfo.xml", () => {
    const image = new Blob([new Uint8Array([1, 2, 3, 4])]);
    /** With an entry per page: its key, or null for a plain one. */
    const xml = (...keys: (string | null)[]) =>
      `<ComicInfo><Title>Zoé</Title><PageCount>${keys.length}</PageCount><Pages>` +
      keys
        .map((key, i) => `<Page Image="${i}"${key ? ` Key="${key}"` : ""}/>`)
        .join("") +
      "</Pages></ComicInfo>";
    const original = xml("1", "2", "3");

    const book = (data: string | Uint8Array, path = "ComicInfo.xml") =>
      makeCbz([
        { path: "001.jpg", data: new Uint8Array([1]) },
        { path: "002.jpg", data: new Uint8Array([2]) },
        { path: "003.jpg", data: new Uint8Array([3]) },
        { path, data },
      ]);

    async function save(source: Blob, options?: WriteWalkthroughOptions) {
      const cbz = await openWritableCbz(source);
      const out = await cbz.writeWalkthrough(listing("001.jpg"), options);
      await cbz.close();
      return rawEntries(out);
    }

    const reorder = { pageOrder: ["003.jpg", "001.jpg", "002.jpg"] };

    test.each<[string, WriteWalkthroughOptions, string]>([
      ["a reorder", reorder, xml("3", "1", "2")],
      [
        "an insert",
        {
          pageOrder: ["001.jpg", "001a.png", "002.jpg", "003.jpg"],
          addedPages: new Map([["001a.png", image]]),
        },
        xml("1", null, "2", "3"),
      ],
      [
        "deleting the last page, which renames nothing",
        { pageOrder: ["001.jpg", "002.jpg"], removedPages: ["003.jpg"] },
        xml("1", "2"),
      ],
      [
        "a reorder, an insert and a delete at once",
        {
          pageOrder: ["003.jpg", "001a.png", "001.jpg"],
          addedPages: new Map([["001a.png", image]]),
          removedPages: ["002.jpg"],
        },
        xml("3", null, "1"),
      ],
    ])("is updated after %s", async (_, options, expected) => {
      const { names, map } = await save(await book(original), options);
      expect(names.filter((name) => name === "ComicInfo.xml")).toHaveLength(1);
      expect(new TextDecoder().decode(map.get("ComicInfo.xml")!.data)).toBe(
        expected,
      );
    });

    test("is updated whatever the case of its name", async () => {
      const { map } = await save(
        await book(original, "comicinfo.XML"),
        reorder,
      );
      expect(new TextDecoder().decode(map.get("comicinfo.XML")!.data)).toBe(
        xml("3", "1", "2"),
      );
    });

    test.each<[string, WriteWalkthroughOptions | undefined]>([
      ["no page order", undefined],
      ["the current order", { pageOrder: ["001.jpg", "002.jpg", "003.jpg"] }],
    ])("is copied raw with %s", async (_, options) => {
      const source = await book(original);
      const { map } = await save(source, options);
      expect(map.get("ComicInfo.xml")).toEqual(
        (await rawEntries(source)).map.get("ComicInfo.xml"),
      );
    });

    const utf16 = new Uint8Array(new Uint16Array([0xfeff, 0x3c, 0x61]).buffer);
    test.each<[string, string | Uint8Array, string]>([
      ["malformed", original.slice(0, -3), "ComicInfo.xml"],
      ["not UTF-8", utf16, "ComicInfo.xml"],
      ["nested", original, "extras/ComicInfo.xml"],
    ])("is copied raw when %s", async (_, data, path) => {
      const source = await book(data, path);
      const { map } = await save(source, reorder);
      expect(map.get(path)).toEqual((await rawEntries(source)).map.get(path));
    });

    test("is copied raw if the CBZ has images that are not pages", async () => {
      const source = await makeCbz([
        { path: "000.bmp", data: "BM" },
        { path: "001.jpg", data: new Uint8Array([1]) },
        { path: "002.jpg", data: new Uint8Array([2]) },
        { path: "003.jpg", data: new Uint8Array([3]) },
        { path: "ComicInfo.xml", data: original },
      ]);
      const { map } = await save(source, reorder);
      expect(map.get("ComicInfo.xml")).toEqual(
        (await rawEntries(source)).map.get("ComicInfo.xml"),
      );
    });

    test("gets a removed page's entry back with the page", async () => {
      const cbz = await openWritableCbz(await book(original));
      const entries = await cbz.comicInfoEntries();
      expect(entries.get("002.jpg")).toBe('<Page Image="1" Key="2"/>');
      const without = await cbz.writeWalkthrough(listing("001.jpg"), {
        pageOrder: ["001.jpg", "003.jpg"],
        removedPages: ["002.jpg"],
      });
      const { map } = await save(without, {
        pageOrder: ["001.jpg", "002.jpg", "003.jpg"],
        addedPages: new Map([["002.jpg", image]]),
        addedPageEntries: entries,
      });
      expect(new TextDecoder().decode(map.get("ComicInfo.xml")!.data)).toBe(
        original,
      );
      await cbz.close();
    });

    test("does not fail the save when it can't be read", async () => {
      const source = await encryptEntry(await book(original), "ComicInfo.xml");
      const cbz = await openWritableCbz(source);
      const out = await cbz.writeWalkthrough(listing("001.jpg"), reorder);
      const reader = new ZipReader(new BlobReader(out), {
        useWebWorkers: false,
      });
      const entries = await reader.getEntries();
      const entry = entries.find((e) => e.filename === "ComicInfo.xml");
      expect(entry?.encrypted).toBe(true);
      await reader.close();
      await cbz.close();
    });
  });

  describe("duplicated filenames", () => {
    async function duplicated() {
      const first = new Uint8Array(3000).fill(1);
      const last = new Uint8Array(2500).fill(2);
      const blob = await makeCbz([
        { path: "001.jpg", data: first },
        { path: "001.jp_", data: last, store: true },
        { path: "002.png", data: new Uint8Array([9, 8, 7]) },
        { path: "ComicInfo.xml", data: "<ComicInfo>first</ComicInfo>" },
        { path: "ComicInfo.xm_", data: "<ComicInfo>last!</ComicInfo>" },
        { path: "extras/" },
        { path: "extra_/" },
      ]);
      let out = await renameEntry(blob, "001.jp_", "001.jpg");
      out = await renameEntry(out, "ComicInfo.xm_", "ComicInfo.xml");
      out = await renameEntry(out, "extra_/", "extras/");
      return { blob: out, first, last };
    }

    test("keeps only the last copy of each name", async () => {
      const { blob, last } = await duplicated();
      const source = await openWritableCbz(blob);
      expect(
        (await rawEntries(blob)).names.filter((n) => n === "001.jpg"),
      ).toHaveLength(2);
      const out = await source.writeWalkthrough(walkthrough());

      const after = await rawEntries(out);
      for (const name of ["001.jpg", "ComicInfo.xml", "extras/"]) {
        expect(
          after.names.filter((n) => n === name),
          name,
        ).toHaveLength(1);
      }
      // The surviving copy is the last one: raw bytes and decompressed bytes.
      const page = after.map.get("001.jpg")!;
      expect(page.data).toEqual(last);
      expect(page.raw).toEqual(last); // stored, so raw === data
      expect(
        new TextDecoder().decode(after.map.get("ComicInfo.xml")!.data),
      ).toBe("<ComicInfo>last!</ComicInfo>");

      const back = await openWritableCbz(out);
      expect(back.pages.map((p) => p.path)).toEqual(
        source.pages.map((p) => p.path),
      );
      for (const p of source.pages) {
        expect(
          new Uint8Array(await (await back.readPage(p.path)).arrayBuffer()),
        ).toEqual(
          new Uint8Array(await (await source.readPage(p.path)).arrayBuffer()),
        );
      }
      await source.close();
      await back.close();
    });
  });

  test("rejects closed after close()", async () => {
    const cbz = await openWritableCbz(await makeCbz(baseEntries));
    await cbz.close();
    await expect(cbz.writeWalkthrough(walkthrough())).rejects.toMatchObject({
      code: "closed",
    });
  });

  test("writing twice keeps one walkthrough and identical pages", async () => {
    const srcBlob = await makeCbz(baseEntries, { comment: "c" });
    const first = await openWritableCbz(srcBlob);
    const out1 = await first.writeWalkthrough(walkthrough());
    const second = await openWritableCbz(out1);
    const out2 = await second.writeWalkthrough(walkthrough());
    const before = await rawEntries(srcBlob);
    const after = await rawEntries(out2);
    expect(after.names.filter((n) => n === "walkthrough.json")).toHaveLength(1);
    for (const name of before.names) {
      expect(after.map.get(name), name).toEqual(before.map.get(name));
    }
    await first.close();
    await second.close();
  });
});
