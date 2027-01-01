import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUDGET_BYTES,
  checkBudget,
  measureBundle,
} from "./check-bundle-size.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bundle-size-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(rel: string, content: string) {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

describe("measureBundle", () => {
  it("sums only JS and CSS in dist/assets", () => {
    write("assets/index-a.js", "console.log(1);".repeat(100));
    write("assets/index-a.css", "a{color:red}".repeat(100));
    write("assets/logo.png", "x".repeat(5000));
    write("sw.js", "y".repeat(5000));
    write("workbox-1.js", "z".repeat(5000));
    write("index.html", "<html></html>");
    const m = measureBundle(dir);
    expect(m.files.map((f) => f.file)).toEqual(["index-a.css", "index-a.js"]);
    expect(m.total).toBe(m.files[0]!.bytes + m.files[1]!.bytes);
    expect(m.total).toBeGreaterThan(0);
  });

  it("throws when dist/assets is missing", () => {
    expect(() => measureBundle(dir)).toThrow(/does not exist/);
  });

  it("throws when assets has no JS", () => {
    write("assets/index-a.css", "a{}");
    expect(() => measureBundle(dir)).toThrow(/no \.js/);
  });
});

describe("checkBudget", () => {
  it("passes at or under budget", () => {
    expect(checkBudget(84_999, 85_000).ok).toBe(true);
    expect(checkBudget(85_000, 85_000).ok).toBe(true);
  });
  it("fails over budget", () => {
    const r = checkBudget(85_001, 85_000);
    expect(r.ok).toBe(false);
    expect(r.percent).toBeGreaterThan(100);
  });
  it("budget is 63.1 KB", () => {
    expect(BUDGET_BYTES).toBe(63_100);
  });
});
