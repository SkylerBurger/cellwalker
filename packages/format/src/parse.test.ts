import { describe, expect, test } from "vitest";
import {
  FORMAT_VERSION,
  SUPPORTED_MAJOR,
  WalkthroughSchema,
  parseWalkthrough,
  serializeWalkthrough,
  type Issue,
} from "./index.js";
import { example1, example2 } from "./test-examples.js";

// Tests mutate deep paths of the example, so loose typing is intentional.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const clone = (value: unknown): Doc => structuredClone(value) as Doc;

/** Parse and assert the result is usable and satisfies the schema. */
function lenient(input: unknown) {
  const result = parseWalkthrough(input);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  expect(() => WalkthroughSchema.parse(result.walkthrough)).not.toThrow();
  return result;
}

function fatal(input: unknown): Issue[] {
  const result = parseWalkthrough(input);
  expect(result.ok).toBe(false);
  return result.issues;
}

const only = (issues: Issue[], code: string) =>
  issues.filter((i) => i.code === code);

describe("spec examples", () => {
  test.each([
    ["11.1", example1],
    ["11.2", example2],
  ])("example %s parses with no issues and is unchanged", (_n, example) => {
    const input = clone(example);
    const result = parseWalkthrough(input);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    if (result.ok) expect(result.walkthrough).toEqual(example);
    expect(input).toEqual(example); // input not mutated
  });
});

describe("input forms", () => {
  test("a string is parsed as JSON, an object is used as is", () => {
    const fromString = lenient(JSON.stringify(example1));
    const fromObject = lenient(clone(example1));
    expect(fromString.walkthrough).toEqual(fromObject.walkthrough);
  });

  test("a BOM is an error but the file is still parsed", () => {
    const result = lenient("﻿" + JSON.stringify(example1));
    expect(result.issues).toEqual([
      expect.objectContaining({ severity: "error", code: "bom", path: [] }),
    ]);
    expect(result.walkthrough).toEqual(example1);
  });
});

describe("fatal problems", () => {
  test("invalid JSON", () => {
    const issues = fatal("{ nope");
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      severity: "error",
      code: "invalid_json",
    });
  });

  test.each([[null], [[]], [42], ["42"]])("not an object: %j", (value) => {
    const issues = fatal(typeof value === "string" ? value : value);
    expect(issues[0]?.code).toBe("not_object");
  });

  test("wrong format", () => {
    const input = clone(example1);
    input.format = "other";
    expect(fatal(input)).toEqual([
      expect.objectContaining({ code: "wrong_format", path: ["format"] }),
    ]);
  });

  test("reads the legacy format name as the current one", () => {
    const input = clone(example1);
    input.format = "cellwalker-walkthrough";
    const result = parseWalkthrough(input);
    expect(result).toEqual(parseWalkthrough(example1));
    if (!result.ok) throw new Error("did not parse");
    expect(serializeWalkthrough(result.walkthrough)).toContain(
      '"format": "comic-walkthrough"',
    );
  });

  test.each(["version", "pages", "views"])("missing %s", (key) => {
    const input = clone(example1);
    delete input[key];
    expect(fatal(input)).toEqual([
      expect.objectContaining({ code: "missing_field", path: [key] }),
    ]);
  });

  test.each([
    ["version", 1],
    ["pages", {}],
    ["views", "x"],
  ])("wrong type for %s", (key, value) => {
    const input = clone(example1);
    input[key] = value;
    expect(fatal(input)).toEqual([
      expect.objectContaining({ code: "invalid_type", path: [key] }),
    ]);
  });

  test("malformed version", () => {
    const input = clone(example1);
    input.version = "1";
    expect(fatal(input)[0]).toMatchObject({
      code: "invalid_version",
      path: ["version"],
    });
  });

  test("newer major version is rejected", () => {
    const input = clone(example1);
    input.version = `${SUPPORTED_MAJOR + 1}.0`;
    expect(fatal(input)[0]).toMatchObject({
      code: "unsupported_version",
      severity: "error",
    });
  });

  test("newer minor version is accepted", () => {
    const input = clone(example1);
    input.version = `${SUPPORTED_MAJOR}.99`;
    const result = lenient(input);
    expect(result.issues).toEqual([]);
    expect(result.walkthrough.version).toBe(`${SUPPORTED_MAJOR}.99`);
  });

  test("SUPPORTED_MAJOR comes from FORMAT_VERSION", () => {
    expect(String(SUPPORTED_MAJOR)).toBe(FORMAT_VERSION.split(".")[0]);
  });
});

describe("settings", () => {
  test("invalid readingDirection is dropped", () => {
    const input = clone(example1);
    input.readingDirection = "up";
    const result = lenient(input);
    expect(result.walkthrough.readingDirection).toBeUndefined();
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "setting_dropped",
        path: ["readingDirection"],
      }),
    ]);
  });

  test("each invalid defaults field is dropped on its own", () => {
    const input = clone(example1);
    input.defaults = {
      background: "#fff",
      transitionMs: -5,
      showFullPage: "after",
      "x-keep": 1,
    };
    const result = lenient(input);
    expect(result.walkthrough.defaults).toEqual({
      showFullPage: "after",
      "x-keep": 1,
    });
    expect(result.issues.map((i) => i.path)).toEqual([
      ["defaults", "background"],
      ["defaults", "transitionMs"],
    ]);
    expect(result.issues.every((i) => i.code === "setting_dropped")).toBe(true);
  });

  test("defaults that is not an object is dropped", () => {
    const input = clone(example1);
    input.defaults = 5;
    const result = lenient(input);
    expect(result.walkthrough.defaults).toBeUndefined();
    expect(result.issues[0]).toMatchObject({
      code: "setting_dropped",
      path: ["defaults"],
    });
  });

  test("invalid view overrides are dropped", () => {
    const input = clone(example1);
    Object.assign(input.views[1], {
      showFullPage: "always",
      background: 12,
      transitionMs: 1.5,
    });
    const result = lenient(input);
    expect(result.walkthrough.views[1]).not.toHaveProperty("showFullPage");
    expect(result.walkthrough.views[1]).not.toHaveProperty("background");
    expect(result.walkthrough.views[1]).not.toHaveProperty("transitionMs");
    expect(result.issues.map((i) => i.path)).toEqual([
      ["views", 1, "showFullPage"],
      ["views", 1, "background"],
      ["views", 1, "transitionMs"],
    ]);
  });

  test("invalid cell overrides are dropped, with the full path", () => {
    const input = clone(example1);
    input.views[1].cells[2].transitionMs = "slow";
    input.views[1].cells[2].background = "red";
    const result = lenient(input);
    expect(result.walkthrough.views[1]?.cells[2]).toEqual({
      id: "p2-reveal",
      shape: { type: "full" },
    });
    expect(result.issues.map((i) => i.path)).toEqual([
      ["views", 1, "cells", 2, "background"],
      ["views", 1, "cells", 2, "transitionMs"],
    ]);
  });
});

describe("pages", () => {
  test("an invalid page is dropped and its views are skipped", () => {
    const input = clone(example1);
    delete input.pages[1].width;
    const result = lenient(input);
    expect(result.walkthrough.pages.map((p) => p.file)).toEqual(["001.jpg"]);
    expect(result.walkthrough.views.map((v) => v.id)).toEqual(["cover"]);
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "page_skipped",
        path: ["pages", 1, "width"],
      }),
      expect.objectContaining({
        severity: "error",
        code: "view_skipped",
        path: ["views", 1, "pages", 0],
      }),
    ]);
  });

  test.each([
    ["uppercase", "A".repeat(64)],
    ["short", "abc123"],
    ["not a string", 5],
  ])("a %s hash is dropped and the page is kept", (_name, sha256) => {
    const input = clone(example1);
    input.pages[1].sha256 = sha256;
    const result = lenient(input);
    expect(result.walkthrough.pages).toHaveLength(2);
    expect(result.walkthrough.pages[1]).not.toHaveProperty("sha256");
    expect(result.walkthrough.views.map((v) => v.id)).toEqual(
      example1.views.map((v) => v.id),
    );
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "hash_dropped",
        path: ["pages", 1, "sha256"],
        message: expect.stringMatching(/; the hash is ignored$/),
      }),
    ]);
  });

  test("a bad hash on a page that is dropped anyway reports only page_skipped", () => {
    const input = clone(example1);
    input.pages[1].sha256 = "bad";
    input.pages[1].width = 0;
    const result = lenient(input);
    expect(result.walkthrough.pages.map((p) => p.file)).toEqual(["001.jpg"]);
    expect(only(result.issues, "hash_dropped")).toEqual([]);
    expect(only(result.issues, "page_skipped")).toEqual([
      expect.objectContaining({ path: ["pages", 1, "width"] }),
    ]);
  });

  test("a page entry that is not an object is dropped", () => {
    const input = clone(example1);
    input.pages.push("003.jpg");
    const result = lenient(input);
    expect(result.walkthrough.pages).toHaveLength(2);
    expect(result.issues).toEqual([
      expect.objectContaining({ code: "page_skipped", path: ["pages", 2] }),
    ]);
  });

  test("duplicate file is a warning and both entries are kept", () => {
    const input = clone(example1);
    input.pages.push({ ...input.pages[0] });
    const result = lenient(input);
    expect(result.walkthrough.pages).toHaveLength(3);
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "duplicate_file",
        path: ["pages", 2, "file"],
      }),
    ]);
  });

  test("unreferenced page is a warning", () => {
    const input = clone(example1);
    input.pages.push({ file: "003.jpg", width: 10, height: 10 });
    const result = lenient(input);
    expect(result.walkthrough.pages).toHaveLength(3);
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "unreferenced_page",
        path: ["pages", 2],
      }),
    ]);
  });
});

describe("views", () => {
  test.each([
    ["missing pages", (v: Doc) => delete v.pages, ["pages"]],
    ["empty pages", (v: Doc) => (v.pages = []), ["pages"]],
    ["pages not an array", (v: Doc) => (v.pages = "002.jpg"), ["pages"]],
    [
      "three pages",
      (v: Doc) => (v.pages = ["001.jpg", "002.jpg", "002.jpg"]),
      ["pages"],
    ],
    ["page not a string", (v: Doc) => (v.pages = [7]), ["pages", 0]],
    ["unknown page", (v: Doc) => (v.pages = ["999.jpg"]), ["pages", 0]],
    ["missing cells", (v: Doc) => delete v.cells, ["cells"]],
    ["cells not an array", (v: Doc) => (v.cells = {}), ["cells"]],
  ])("skips a view with %s", (_name, mutate, subPath) => {
    const input = clone(example1);
    mutate(input.views[1]);
    const result = lenient(input);
    expect(result.walkthrough.views.map((v) => v.id)).toEqual(["cover"]);
    const skipped = only(result.issues, "view_skipped");
    expect(skipped.length).toBeGreaterThan(0);
    expect(skipped[0]).toMatchObject({
      severity: "error",
      path: ["views", 1, ...subPath],
    });
  });

  test("a view that is not an object is skipped", () => {
    const input = clone(example1);
    input.views.splice(1, 0, null);
    const result = lenient(input);
    expect(result.walkthrough.views.map((v) => v.id)).toEqual(["cover", "p2"]);
    expect(result.issues).toEqual([
      expect.objectContaining({ code: "view_skipped", path: ["views", 1] }),
    ]);
  });

  test("a non-string view id is dropped", () => {
    const input = clone(example1);
    input.views[0].id = 5;
    const result = lenient(input);
    expect(result.walkthrough.views[0]).not.toHaveProperty("id");
    expect(result.issues).toEqual([
      expect.objectContaining({ code: "id_dropped", path: ["views", 0, "id"] }),
    ]);
  });

  test("duplicate view ids and cell ids warn", () => {
    const input = clone(example1);
    input.views[1].id = "cover";
    input.views[1].cells[1].id = "p2-1";
    const result = lenient(input);
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "duplicate_id",
        path: ["views", 1, "id"],
      }),
      expect.objectContaining({
        severity: "warning",
        code: "duplicate_id",
        path: ["views", 1, "cells", 1, "id"],
      }),
    ]);
    expect(result.walkthrough.views).toHaveLength(2);
  });
});

describe("cells and shapes", () => {
  const cellPath = ["views", 1, "cells", 0];
  const run = (shape: unknown) => {
    const input = clone(example1);
    if (shape === undefined) delete input.views[1].cells[0].shape;
    else input.views[1].cells[0].shape = shape;
    return lenient(input);
  };

  test("a cell that is not an object is skipped", () => {
    const input = clone(example1);
    input.views[1].cells[0] = "nope";
    const result = lenient(input);
    expect(result.walkthrough.views[1]?.cells).toHaveLength(3);
    expect(result.issues).toEqual([
      expect.objectContaining({ code: "cell_skipped", path: cellPath }),
    ]);
  });

  test("a cell without a shape is skipped", () => {
    const result = run(undefined);
    expect(result.walkthrough.views[1]?.cells).toHaveLength(3);
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "cell_skipped",
        path: [...cellPath, "shape"],
      }),
    ]);
  });

  test("a shape that is not an object skips the cell", () => {
    expect(run("rect").issues[0]).toMatchObject({
      code: "cell_skipped",
      path: [...cellPath, "shape"],
    });
  });

  test.each([[undefined], [5]])("a shape type of %j skips the cell", (type) => {
    const result = run({ type, x: 0, y: 0, w: 1, h: 1 });
    expect(result.walkthrough.views[1]?.cells).toHaveLength(3);
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: "cell_skipped",
        path: [...cellPath, "shape", "type"],
      }),
    ]);
  });

  test("a rect with zero width reports the field", () => {
    const result = run({ type: "rect", x: 0, y: 0, w: 0, h: 1 });
    expect(result.walkthrough.views[1]?.cells).toHaveLength(3);
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "cell_skipped",
        path: [...cellPath, "shape", "w"],
        message: expect.stringContaining("views.1.cells.0.shape.w"),
      }),
    ]);
  });

  test("a polygon with two points reports the points", () => {
    const result = run({
      type: "polygon",
      points: [
        [0, 0],
        [1, 1],
      ],
    });
    expect(result.issues[0]).toMatchObject({
      code: "cell_skipped",
      path: [...cellPath, "shape", "points"],
    });
  });

  test("a polygon with a bad point reports the coordinate", () => {
    const result = run({
      type: "polygon",
      points: [
        [0, 0],
        [1, "x"],
        [1, 0],
      ],
    });
    expect(result.issues[0]).toMatchObject({
      code: "cell_skipped",
      path: [...cellPath, "shape", "points", 1, 1],
    });
  });

  test("an unknown shape type with bounds is kept", () => {
    const shape = {
      type: "curve",
      bounds: { x: 0, y: 0, w: 0.5, h: 0.5 },
      d: "M0 0",
    };
    const result = run(shape);
    expect(result.issues).toEqual([]);
    expect(result.walkthrough.views[1]?.cells[0]?.shape).toEqual(shape);
  });

  test("an unknown shape type without bounds skips the cell", () => {
    const result = run({ type: "curve" });
    expect(result.walkthrough.views[1]?.cells).toHaveLength(3);
    expect(result.issues[0]).toMatchObject({
      code: "cell_skipped",
      path: [...cellPath, "shape", "bounds"],
    });
  });

  test("a broken rect with bounds is not treated as unknown", () => {
    const result = run({
      type: "rect",
      bounds: { x: 0, y: 0, w: 1, h: 1 },
    });
    expect(result.walkthrough.views[1]?.cells).toHaveLength(3);
    expect(result.issues.map((i) => i.path)).toContainEqual([
      ...cellPath,
      "shape",
      "x",
    ]);
  });

  test("invalid bounds on a known shape are dropped, the cell is kept", () => {
    const result = run({
      type: "rect",
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      bounds: { x: 0, y: 0, w: -1, h: 1 },
    });
    expect(result.walkthrough.views[1]?.cells[0]?.shape).toEqual({
      type: "rect",
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    });
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "bounds_dropped",
        path: [...cellPath, "shape", "bounds", "w"],
      }),
    ]);
  });

  test("a polygon repeating its first point warns and is kept", () => {
    const points = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ];
    const result = run({ type: "polygon", points });
    expect(result.walkthrough.views[1]?.cells[0]?.shape).toEqual({
      type: "polygon",
      points,
    });
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "repeated_first_point",
        path: [...cellPath, "shape", "points"],
      }),
    ]);
  });
});

describe("extension fields", () => {
  test("unknown and x- fields survive at every level", () => {
    const input = clone(example1);
    input["x-top"] = 1;
    input.future = { a: 1 };
    input.defaults["x-defaults"] = "d";
    input.pages[0]["x-page"] = "p";
    input.views[1]["x-view"] = "v";
    input.views[1].cells[0]["x-cell"] = "c";
    input.views[1].cells[0].shape["x-shape"] = "s";
    input.views[1].cells[0].shape.bounds = { x: 0, y: 0, w: 1, h: 1, "x-b": 1 };
    const result = lenient(input);
    expect(result.issues).toEqual([]);
    expect(result.walkthrough).toEqual(input);
  });

  test("x- fields survive next to dropped settings", () => {
    const input = clone(example1);
    input.views[1]["x-view"] = "v";
    input.views[1].background = "bad";
    input.views[1].cells[0]["x-cell"] = "c";
    input.views[1].cells[0].transitionMs = -1;
    const result = lenient(input);
    expect(result.walkthrough.views[1]).toHaveProperty("x-view", "v");
    expect(result.walkthrough.views[1]?.cells[0]).toHaveProperty("x-cell", "c");
  });
});

describe("fatal codes", () => {
  const fatalCodes = [
    "missing_field",
    "invalid_type",
    "invalid_json",
    "not_object",
    "wrong_format",
    "invalid_version",
    "unsupported_version",
  ];
  const withField = (key: string, value: unknown) => ({
    ...clone(example1),
    [key]: value,
  });
  const inputs: [string, unknown][] = [
    ["invalid JSON", "{"],
    ["not an object", "[]"],
    ["wrong format", withField("format", "other")],
    [
      "missing pages",
      (() => {
        const d = clone(example1);
        delete d.pages;
        return d;
      })(),
    ],
    ["views of the wrong type", withField("views", 5)],
    ["invalid version", withField("version", "x")],
    ["unsupported version", withField("version", "99.0")],
    // Skipped cells and pages must not use the fatal codes.
    [
      "cell without shape",
      (() => {
        const d = clone(example1);
        delete d.views[1].cells[0].shape;
        return d;
      })(),
    ],
    [
      "shape type of wrong type",
      (() => {
        const d = clone(example1);
        d.views[1].cells[0].shape = { type: 5 };
        return d;
      })(),
    ],
    [
      "shape that is not an object",
      (() => {
        const d = clone(example1);
        d.views[1].cells[0].shape = "rect";
        return d;
      })(),
    ],
  ];

  test.each(inputs)(
    "%s: fatal codes only appear when ok is false",
    (_n, input) => {
      const result = parseWalkthrough(input);
      for (const issue of result.issues) {
        if (fatalCodes.includes(issue.code)) expect(result.ok).toBe(false);
      }
    },
  );
});
