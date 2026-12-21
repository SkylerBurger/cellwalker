import { describe, expect, test } from "vitest";
import { openCbz } from "./cbz.js";
import type { CbzError } from "./cbz.js";
import { makeCbz } from "./test/make-cbz.js";

const valid = {
  format: "cellwalker-walkthrough",
  version: "0.1",
  pages: [
    {
      file: "001.jpg",
      width: 100,
      height: 200,
      sha256:
        "3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b8550",
    },
  ],
  views: [{ id: "cover", pages: ["001.jpg"], cells: [] }],
};

const validText = JSON.stringify(valid);

describe("walkthrough entry", () => {
  test("no entry", async () => {
    const cbz = await openCbz(await makeCbz([{ path: "001.jpg" }]));
    expect(cbz.hasWalkthrough()).toBe(false);
    expect(await cbz.readWalkthrough()).toBeUndefined();
    await cbz.close();
  });

  test("valid entry parses", async () => {
    const cbz = await openCbz(
      await makeCbz([
        { path: "001.jpg" },
        { path: "walkthrough.json", data: validText },
      ]),
    );
    expect(cbz.hasWalkthrough()).toBe(true);
    const result = await cbz.readWalkthrough();
    expect(result?.ok).toBe(true);
    if (result?.ok) {
      expect(result.walkthrough.pages[0]?.file).toBe("001.jpg");
      expect(result.walkthrough.views[0]?.id).toBe("cover");
    }
    await cbz.close();
  });

  test("a stored entry parses", async () => {
    const cbz = await openCbz(
      await makeCbz(
        [{ path: "001.jpg" }, { path: "walkthrough.json", data: validText }],
        { compress: false },
      ),
    );
    const result = await cbz.readWalkthrough();
    expect(result?.ok).toBe(true);
    await cbz.close();
  });

  test("invalid JSON gives a failure result", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "walkthrough.json", data: "{ nope" }]),
    );
    const result = await cbz.readWalkthrough();
    expect(result?.ok).toBe(false);
    expect(result?.issues[0]?.code).toBe("invalid_json");
    await cbz.close();
  });

  test("schema-invalid JSON gives a failure result", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "walkthrough.json", data: '{"a":1}' }]),
    );
    const result = await cbz.readWalkthrough();
    expect(result?.ok).toBe(false);
    expect(result?.issues.length).toBeGreaterThan(0);
    await cbz.close();
  });

  test("a byte-order mark is reported, not swallowed", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "walkthrough.json", data: "﻿" + validText }]),
    );
    const result = await cbz.readWalkthrough();
    expect(result?.issues.some((i) => i.code === "bom")).toBe(true);
    await cbz.close();
  });

  test("a root entry is matched case-insensitively", async () => {
    const cbz = await openCbz(
      await makeCbz([
        { path: "001.jpg" },
        { path: "Walkthrough.JSON", data: validText },
      ]),
    );
    expect(cbz.hasWalkthrough()).toBe(true);
    const result = await cbz.readWalkthrough();
    expect(result?.ok).toBe(true);
    expect(cbz.pages.map((p) => p.path)).toEqual(["001.jpg"]);
    await cbz.close();
  });

  test.each(["extras/walkthrough.json", "Extras/Walkthrough.JSON"])(
    "nested %s is ignored",
    async (path) => {
      const cbz = await openCbz(
        await makeCbz([{ path: "001.jpg" }, { path, data: validText }]),
      );
      expect(cbz.hasWalkthrough()).toBe(false);
      expect(await cbz.readWalkthrough()).toBeUndefined();
      await cbz.close();
    },
  );

  test("the exact name wins over a root case-variant", async () => {
    for (const order of [
      ["WALKTHROUGH.json", "walkthrough.json"],
      ["walkthrough.json", "WALKTHROUGH.json"],
    ]) {
      const cbz = await openCbz(
        await makeCbz(
          order.map((path) => ({
            path,
            data: path === "walkthrough.json" ? validText : "{ nope",
          })),
        ),
      );
      const result = await cbz.readWalkthrough();
      expect(result?.ok).toBe(true);
      await cbz.close();
    }
  });

  test("without the exact name the first root variant is used", async () => {
    const cbz = await openCbz(
      await makeCbz([
        { path: "Walkthrough.json", data: validText },
        { path: "WALKTHROUGH.JSON", data: "{ nope" },
      ]),
    );
    const result = await cbz.readWalkthrough();
    expect(result?.ok).toBe(true);
    await cbz.close();
  });

  test("a directory named walkthrough.json does not count", async () => {
    const cbz = await openCbz(await makeCbz([{ path: "walkthrough.json/" }]));
    expect(cbz.hasWalkthrough()).toBe(false);
    await cbz.close();
  });

  test("is not listed as a page", async () => {
    const cbz = await openCbz(
      await makeCbz([
        { path: "001.jpg" },
        { path: "walkthrough.json", data: validText },
      ]),
    );
    expect(cbz.pages.map((p) => p.path)).toEqual(["001.jpg"]);
    await cbz.close();
  });

  test("readWalkthrough rejects after close", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "walkthrough.json", data: validText }]),
    );
    await cbz.close();
    await expect(cbz.readWalkthrough()).rejects.toMatchObject({
      name: "CbzError",
      code: "closed",
    } satisfies Partial<CbzError>);
  });

  test("oversized entry rejects page-too-large", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "walkthrough.json", data: validText }]),
      { maxPageBytes: 10 },
    );
    await expect(cbz.readWalkthrough()).rejects.toMatchObject({
      code: "page-too-large",
    });
    await cbz.close();
  });
});
