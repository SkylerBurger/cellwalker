/// <reference types="node" />
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { FORMAT_VERSION } from "./constants.js";
import { example1, example2 } from "./test-examples.js";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const schemaPath = new URL(
  `../schema/walkthrough-${FORMAT_VERSION}.schema.json`,
  import.meta.url,
);
const committed = readFileSync(schemaPath, "utf8");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
const clone = <T>(value: T): T => structuredClone(value);

describe("committed JSON Schema", () => {
  test("is up to date with the Zod schema", () => {
    // Runs the real generator in --stdout mode, so this test and the
    // `generate:schema` command cannot disagree.
    const generated = execFileSync(
      "node",
      ["scripts/generate-schema.ts", "--stdout"],
      { cwd: packageDir, encoding: "utf8" },
    );
    expect(
      generated === committed,
      "schema/walkthrough-*.schema.json is out of date. Run `pnpm generate:schema` and commit the result.",
    ).toBe(true);
  });

  test("is exported from package.json under the current format version", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    );
    expect(pkg.exports["./schema.json"]).toBe(
      `./schema/walkthrough-${FORMAT_VERSION}.schema.json`,
    );
    expect(pkg.files).toContain("schema");
  });
});

describe("committed JSON Schema, validated with Ajv", () => {
  // strict: true (default) is kept; the generated schema compiles under it.
  // unicodeRegExp stays at its default (true, the "u" flag); the negative
  // lookahead pattern is valid under it.
  const ajv = new Ajv2020();
  const validate = ajv.compile(JSON.parse(committed));
  const ok = (doc: unknown) => validate(doc);
  const bounds = { x: 0, y: 0, w: 0.5, h: 0.5 };

  test("accepts both spec examples", () => {
    expect(ok(example1), JSON.stringify(validate.errors)).toBe(true);
    expect(ok(example2), JSON.stringify(validate.errors)).toBe(true);
  });

  test("future shape type needs bounds", () => {
    const withBounds = clone(example1) as Doc;
    withBounds.views[1].cells[0].shape = { type: "curve", bounds, d: "M0 0" };
    expect(ok(withBounds)).toBe(true);

    const without = clone(example1) as Doc;
    without.views[1].cells[0].shape = { type: "curve", d: "M0 0" };
    expect(ok(without)).toBe(false);
  });

  test("a rect missing w fails even with bounds", () => {
    const doc = clone(example1) as Doc;
    doc.views[1].cells[0].shape = { type: "rect", x: 0, y: 0, h: 0.5, bounds };
    expect(ok(doc)).toBe(false);
  });

  test("allows x- and unknown fields at every level", () => {
    const doc = clone(example1) as Doc;
    doc["x-top"] = 1;
    doc.future = { a: 1 };
    doc.defaults["x-defaults"] = true;
    doc.pages[0]["x-page"] = "p";
    doc.views[1]["x-view"] = "v";
    doc.views[1].cells[0]["x-cell"] = "c";
    doc.views[1].cells[0].shape["x-shape"] = "s";
    doc.views[1].cells[1].shape.extra = true;
    expect(ok(doc), JSON.stringify(validate.errors)).toBe(true);
  });

  const invalid: Array<[string, (doc: Doc) => void]> = [
    ["wrong format", (d) => (d.format = "other")],
    ["bad version", (d) => (d.version = "1")],
    ["view with 3 pages", (d) => (d.views[0].pages = ["a", "b", "c"])],
    [
      "2-point polygon",
      (d) =>
        (d.views[1].cells[0].shape = {
          type: "polygon",
          points: [
            [0, 0],
            [1, 1],
          ],
        }),
    ],
    ["bad color", (d) => (d.defaults.background = "#12345")],
    ["negative transitionMs", (d) => (d.defaults.transitionMs = -1)],
    [
      "uppercase sha256",
      (d) => (d.pages[0].sha256 = d.pages[0].sha256.toUpperCase()),
    ],
  ];
  test.each(invalid)("rejects %s", (_name, mutate) => {
    const doc = clone(example1) as Doc;
    mutate(doc);
    expect(ok(doc)).toBe(false);
  });
});
