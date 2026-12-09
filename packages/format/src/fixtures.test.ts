/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { FORMAT_VERSION } from "./constants.js";
import { parseWalkthrough, type IssueCode } from "./parse.js";
import { serializeWalkthrough } from "./serialize.js";

// Table-driven tests over packages/format/fixtures. Files are discovered by
// reading the directories, so a new fixture is picked up automatically.
//
//   valid/<name>.json              must parse with no issues, re-serialize to
//                                  the same bytes, and validate with Ajv
//   invalid/<name>.json | .bin     hand-written input
//   invalid/<name>.expected.json   { ok, issues: [{ severity, code, path }],
//                                    ajv?: "valid" | "invalid" }
//
// The fixture bytes are exact on purpose (see .prettierignore and
// .gitattributes). `bom.bin` has a real UTF-8 byte-order mark; it uses
// `.bin` so editors and tools that handle `.json` do not strip it.

const validDir = new URL("../fixtures/valid/", import.meta.url);
const invalidDir = new URL("../fixtures/invalid/", import.meta.url);
const schema = JSON.parse(
  readFileSync(
    new URL(
      `../schema/walkthrough-${FORMAT_VERSION}.schema.json`,
      import.meta.url,
    ),
    "utf8",
  ),
) as object;
const validateSchema = new Ajv2020().compile(schema);

// Every IssueCode must be listed here, so a new code fails to compile until
// it is covered by a fixture (or intentionally excluded).
const CODES = {
  invalid_json: "fixture",
  bom: "fixture",
  not_object: "fixture",
  wrong_format: "fixture",
  missing_field: "fixture",
  invalid_type: "fixture",
  invalid_version: "fixture",
  unsupported_version: "fixture",
  // Intentionally uncovered: an unreachable safety net that fires only if the
  // cleaning passes disagree with WalkthroughSchema.
  invalid_document: "uncovered",
  page_skipped: "fixture",
  view_skipped: "fixture",
  cell_skipped: "fixture",
  setting_dropped: "fixture",
  hash_dropped: "fixture",
  id_dropped: "fixture",
  bounds_dropped: "fixture",
  duplicate_file: "fixture",
  duplicate_id: "fixture",
  repeated_first_point: "fixture",
  unreferenced_page: "fixture",
} satisfies Record<IssueCode, "fixture" | "uncovered">;

interface Expected {
  ok: boolean;
  issues: { severity: string; code: IssueCode; path: (string | number)[] }[];
  ajv?: "valid" | "invalid";
}

const list = (dir: URL): string[] => readdirSync(dir).sort();
const decode = (bytes: Uint8Array): string =>
  new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(bytes);

const validFiles = list(validDir);
const invalidFiles = list(invalidDir);
const isExpected = (f: string) => f.endsWith(".expected.json");
const inputs = invalidFiles.filter((f) => !isExpected(f));
const expectedFor = (f: string) => f.replace(/\.(json|bin)$/, ".expected.json");

describe("fixture folders", () => {
  test("have fixtures", () => {
    expect(validFiles.length).toBeGreaterThan(0);
    expect(inputs.length).toBeGreaterThan(0);
  });

  test("valid/ holds only .json files", () => {
    expect(validFiles.filter((f) => !f.endsWith(".json"))).toEqual([]);
  });

  test("invalid/ holds only .json and .bin files", () => {
    expect(invalidFiles.filter((f) => !/\.(json|bin)$/.test(f))).toEqual([]);
  });

  test("every invalid input has an .expected.json", () => {
    const missing = inputs.filter(
      (f) => !invalidFiles.includes(expectedFor(f)),
    );
    expect(missing, "missing .expected.json for these fixtures").toEqual([]);
  });

  test("every .expected.json has an input", () => {
    const orphans = invalidFiles
      .filter(isExpected)
      .filter((f) => !inputs.some((i) => expectedFor(i) === f));
    expect(orphans, "orphan .expected.json files").toEqual([]);
  });
});

describe.each(validFiles)("valid/%s", (file) => {
  const text = decode(readFileSync(new URL(file, validDir)));

  test("parses with no issues", () => {
    const result = parseWalkthrough(text);
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  test("re-serializes to the same bytes", () => {
    const result = parseWalkthrough(text);
    if (!result.ok) throw new Error("fixture did not parse");
    expect(serializeWalkthrough(result.walkthrough) === text).toBe(true);
  });

  test("validates against the JSON Schema", () => {
    const valid = validateSchema(JSON.parse(text));
    expect(valid, JSON.stringify(validateSchema.errors)).toBe(true);
  });
});

describe.each(inputs)("invalid/%s", (file) => {
  const bytes = readFileSync(new URL(file, invalidDir));
  const expected = JSON.parse(
    readFileSync(new URL(expectedFor(file), invalidDir), "utf8"),
  ) as Expected;

  test("gives exactly the expected issues", () => {
    const result = parseWalkthrough(decode(bytes));
    expect(result.ok).toBe(expected.ok);
    expect(
      result.issues.map(({ severity, code, path }) => ({
        severity,
        code,
        path,
      })),
    ).toEqual(expected.issues);
  });

  test.runIf(expected.ajv !== undefined)("JSON Schema verdict", () => {
    const valid = validateSchema(JSON.parse(decode(bytes)));
    expect(valid ? "valid" : "invalid").toBe(expected.ajv);
  });
});

describe("bom.bin", () => {
  test("starts with the UTF-8 BOM bytes EF BB BF", () => {
    const bytes = readFileSync(new URL("bom.bin", invalidDir));
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  test("decodes with the BOM kept and parses with one bom error", () => {
    const text = decode(readFileSync(new URL("bom.bin", invalidDir)));
    expect(text.startsWith("﻿")).toBe(true);
    const result = parseWalkthrough(text);
    expect(result.ok).toBe(true);
    expect(result.issues.map((i) => [i.severity, i.code])).toEqual([
      ["error", "bom"],
    ]);
  });
});

describe("issue code coverage", () => {
  const covered = new Set<string>();
  for (const f of inputs) {
    const expected = JSON.parse(
      readFileSync(new URL(expectedFor(f), invalidDir), "utf8"),
    ) as Expected;
    for (const issue of expected.issues) covered.add(issue.code);
  }

  test.each(Object.entries(CODES))("%s", (code, status) => {
    if (status === "uncovered") {
      expect(covered.has(code), `${code} is listed as uncovered`).toBe(false);
    } else {
      expect(covered.has(code), `no fixture produces ${code}`).toBe(true);
    }
  });

  test("a newer minor version is accepted with no issues", () => {
    expect(validFiles).toContain("newer-minor-version.json");
  });
});
