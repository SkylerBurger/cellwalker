import { CbzError, openWritableCbz, type WritableCbz } from "@panelwalker/cbz";
import { FORMAT_ID, FORMAT_VERSION } from "@panelwalker/format";
import { describe, expect, it, vi } from "vitest";
import { loadBook, type DecodeSize } from "./load-book.js";
import { describeLoadError } from "./messages.js";
import { makeZip, pngHeader, type TestEntry } from "./test-cbz.js";

const png = (path: string, w = 100, h = 200): TestEntry => ({
  path,
  data: pngHeader(w, h),
});

const walkthroughJson = (doc: object) => ({
  path: "walkthrough.json",
  data: JSON.stringify({ format: FORMAT_ID, version: FORMAT_VERSION, ...doc }),
});

const noDecode: DecodeSize = () => Promise.reject(new Error("no decoder"));

async function load(entries: TestEntry[], decodeSize: DecodeSize = noDecode) {
  return loadBook(makeZip(entries), "book.cbz", { decodeSize });
}

describe("loadBook without a walkthrough", () => {
  it("creates one single-page view per readable page, with no notice", async () => {
    const book = await load([png("1.png", 100, 200), png("2.png", 300, 400)]);
    expect(book.fileName).toBe("book.cbz");
    expect(book.walkthroughSource).toBe("new");
    expect(book.notices).toEqual([]);
    expect(book.pages.map((p) => p.path)).toEqual(["1.png", "2.png"]);
    expect(book.sizes.get("2.png")).toEqual({ width: 300, height: 400 });
    expect(book.walkthrough.pages).toEqual([
      { file: "1.png", width: 100, height: 200 },
      { file: "2.png", width: 300, height: 400 },
    ]);
    expect(book.walkthrough.views.map((v) => v.pages)).toEqual([
      ["1.png"],
      ["2.png"],
    ]);
    await book.cbz.close();
  });

  it("leaves out pages whose size cannot be read and says which", async () => {
    const book = await load([
      png("1.png"),
      { path: "2.png", data: "not an image" },
      { path: "3.png", data: "not an image" },
      png("4.png"),
      { path: "5.png", data: "x" },
      { path: "6.png", data: "x" },
    ]);
    expect(book.walkthrough.views.map((v) => v.pages)).toEqual([
      ["1.png"],
      ["4.png"],
    ]);
    expect(book.notices).toEqual([
      "4 pages could not be read and were left out of the new walkthrough: 2.png, 3.png, 5.png and 1 more.",
    ]);
    await book.cbz.close();
  });

  it("fails when no page can be read, and closes the CBZ", async () => {
    const close = vi.fn(() => Promise.resolve());
    const blob = makeZip([{ path: "1.png", data: "junk" }]);
    await expect(
      loadBook(blob, "b.cbz", {
        decodeSize: noDecode,
        openCbz: async (b) => {
          const real = await openWritableCbz(b);
          return Object.assign(Object.create(real), {
            pages: real.pages,
            readPageSize: real.readPageSize,
            readPage: real.readPage,
            readWalkthrough: real.readWalkthrough,
            close: async () => {
              close();
              await real.close();
            },
          }) as WritableCbz;
        },
      }),
    ).rejects.toThrow(/None of the pages/);
    expect(close).toHaveBeenCalledOnce();
  });

  it("falls back to decoding when the header is unknown, at most `concurrency` at once", async () => {
    let running = 0;
    let peak = 0;
    const decodeSize: DecodeSize = async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return { width: 10, height: 20 };
    };
    const entries = Array.from({ length: 12 }, (_, i) => ({
      path: `${String(i).padStart(2, "0")}.avif`,
      data: "avif",
    }));
    const book = await loadBook(makeZip(entries), "b.cbz", {
      decodeSize,
      concurrency: 3,
    });
    expect(peak).toBe(3);
    expect(book.sizes.size).toBe(12);
    expect(book.sizes.get("05.avif")).toEqual({ width: 10, height: 20 });
    await book.cbz.close();
  });

  it("rejects decoded sizes that are not positive integers", async () => {
    const book = await load(
      [png("1.png"), { path: "2.avif", data: "a" }],
      async () => ({ width: 0, height: 5 }),
    );
    expect(book.walkthrough.views.map((v) => v.pages)).toEqual([["1.png"]]);
    await book.cbz.close();
  });
});

describe("saving a loaded book", () => {
  it("writes a CBZ that loads with the edited walkthrough", async () => {
    const book = await load([png("1.png"), png("2.png")]);
    const edited = {
      ...book.walkthrough,
      defaults: { background: "#112233" },
      views: [{ pages: ["1.png", "2.png"], cells: [] }],
    };
    const saved = await book.cbz.writeWalkthrough(edited);
    await book.cbz.close();

    const back = await loadBook(saved, "book.cbz", { decodeSize: noDecode });
    expect(back.walkthroughSource).toBe("archive");
    expect(back.notices).toEqual([]);
    expect(back.pages.map((p) => p.path)).toEqual(["1.png", "2.png"]);
    expect(back.walkthrough.defaults).toEqual(edited.defaults);
    expect(back.walkthrough.views).toEqual(edited.views);
    await back.cbz.close();
  });
});

describe("loadBook errors", () => {
  it("rejects an archive with no pages", async () => {
    await expect(load([{ path: "notes.txt", data: "hi" }])).rejects.toThrow(
      /no page images/,
    );
  });

  it("rejects a file that is not a ZIP, with a friendly message", async () => {
    const error = await loadBook(new Blob(["nope"]), "x.cbz").catch((e) => e);
    expect(error).toBeInstanceOf(CbzError);
    expect(describeLoadError(error)).toMatch(/not a valid CBZ or ZIP/);
  });

  it("closes the CBZ when loading fails after it was opened", async () => {
    const real = await openWritableCbz(makeZip([png("1.png")]));
    const close = vi.fn(() => real.close());
    const cbz = {
      pages: real.pages,
      readPageSize: real.readPageSize,
      readPage: real.readPage,
      readWalkthrough: () => Promise.reject(new CbzError("closed", "gone")),
      close,
    } as unknown as WritableCbz;
    await expect(
      loadBook(new Blob([]), "b.cbz", { openCbz: async () => cbz }),
    ).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });

  it("stops and closes the CBZ when aborted", async () => {
    const controller = new AbortController();
    const close = vi.fn();
    const real = await openWritableCbz(makeZip([png("1.png"), png("2.png")]));
    const cbz = {
      pages: real.pages,
      readPageSize: async (p: string) => {
        controller.abort(new Error("stale"));
        return real.readPageSize(p);
      },
      close: async () => {
        close();
        await real.close();
      },
    } as unknown as WritableCbz;
    await expect(
      loadBook(new Blob([]), "b.cbz", {
        openCbz: async () => cbz,
        signal: controller.signal,
        concurrency: 1,
      }),
    ).rejects.toThrow("stale");
    expect(close).toHaveBeenCalledOnce();
  });

  it("maps each error code to a message, with a generic fallback", () => {
    for (const code of [
      "invalid-zip",
      "page-too-large",
      "corrupt-page",
      "unsupported-page",
      "page-not-found",
      "closed",
    ] as const) {
      expect(describeLoadError(new CbzError(code, "raw"))).not.toContain("raw");
    }
    expect(describeLoadError(new CbzError("write-failed", "raw"))).toMatch(
      /Something went wrong/,
    );
    expect(describeLoadError(new TypeError("x"))).toMatch(
      /Something went wrong/,
    );
  });
});

describe("loadBook with a walkthrough", () => {
  const pagesEntry = (file: string, w = 100, h = 200) => ({
    file,
    width: w,
    height: h,
  });
  const view = (file: string) => ({ pages: [file], cells: [] });

  it("uses a clean walkthrough as is, with no notice", async () => {
    const book = await load([
      png("1.png"),
      png("2.png"),
      png("3.png"), // unreferenced: no notice
      walkthroughJson({
        pages: [pagesEntry("1.png"), pagesEntry("2.png")],
        views: [view("1.png"), view("2.png")],
      }),
    ]);
    expect(book.walkthroughSource).toBe("archive");
    expect(book.walkthrough.views).toHaveLength(2);
    expect(book.notices).toEqual([]);
    await book.cbz.close();
  });

  it("groups notices: ignored parts, duplicates, missing and resized pages", async () => {
    const book = await load([
      png("1.png", 100, 200),
      png("2.png", 100, 200),
      walkthroughJson({
        pages: [
          pagesEntry("1.png", 999, 999), // resized
          pagesEntry("2.png"),
          pagesEntry("gone.png"), // missing
          pagesEntry("gone2.png"), // missing
        ],
        views: [
          { id: "a", pages: ["1.png"], cells: [] },
          { id: "a", pages: ["2.png"], cells: [] }, // duplicate id
          { pages: ["nowhere.png"], cells: [] }, // dropped view
        ],
      }),
    ]);
    expect(book.walkthrough.views).toHaveLength(2);
    expect(book.notices).toEqual([
      "1 part of the walkthrough in this file could not be used and was ignored. Saving will drop it.",
      "The walkthrough in this file repeated 1 id or page. It was repaired.",
      "2 pages listed in the walkthrough are missing from this file. Views that use them cannot be shown correctly.",
      "1 page has a different size from the walkthrough, so cells may be misaligned.",
    ]);
    await book.cbz.close();
  });

  it("counts dropped items, not the issues each one raises", async () => {
    const book = await load([
      png("1.png"),
      walkthroughJson({
        pages: [
          pagesEntry("1.png"),
          { file: "bad.png", width: "x", height: -1 }, // two bad fields
        ],
        views: [
          {
            pages: ["1.png"],
            cells: [
              { shape: { type: "rect", x: "oops" } }, // four bad fields
              { shape: { type: "rect" } }, // four bad fields
            ],
          },
          { pages: ["no.png", "nope.png"], cells: [] }, // two unknown pages
        ],
      }),
    ]);
    expect(book.notices).toEqual([
      "4 parts of the walkthrough in this file could not be used and were ignored. Saving will drop them.",
    ]);
    await book.cbz.close();
  });

  it("starts a new walkthrough when the existing one is not valid", async () => {
    const book = await load([
      png("1.png"),
      { path: "walkthrough.json", data: "{ not json" },
    ]);
    expect(book.walkthroughSource).toBe("replaced");
    expect(book.walkthrough.views).toHaveLength(1);
    expect(book.notices).toEqual([
      "The walkthrough in this file can't be used (it is not a valid walkthrough). A new one was started, and saving will replace the old one.",
    ]);
    await book.cbz.close();
  });

  it("mentions a newer app version for an unsupported format version", async () => {
    const book = await load([
      png("1.png"),
      {
        path: "walkthrough.json",
        data: JSON.stringify({
          format: FORMAT_ID,
          version: "99.0",
          pages: [],
          views: [],
        }),
      },
    ]);
    expect(book.walkthroughSource).toBe("replaced");
    expect(book.notices[0]).toMatch(
      /newer version of the format.*newer version of this app/,
    );
    expect(book.notices[0]).toMatch(/saving will replace/);
    await book.cbz.close();
  });

  it("starts a new walkthrough when the entry is too large", async () => {
    const real = await openWritableCbz(
      makeZip([png("1.png"), walkthroughJson({})]),
      {
        maxPageBytes: 40,
      },
    );
    const book = await loadBook(new Blob([]), "b.cbz", {
      openCbz: async () => real,
      decodeSize: noDecode,
    });
    expect(book.walkthroughSource).toBe("replaced");
    expect(book.notices[0]).toMatch(/it is too large/);
    await real.close();
  });
});
