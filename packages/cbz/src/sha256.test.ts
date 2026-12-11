import { describe, expect, test } from "vitest";
import { sha256Hex } from "./sha256.js";

const EMPTY =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const bytes = new TextEncoder().encode("abc");

describe("sha256Hex", () => {
  test("empty input", async () => {
    expect(await sha256Hex(new Uint8Array())).toBe(EMPTY);
  });

  test("abc from every input type", async () => {
    expect(await sha256Hex(bytes)).toBe(ABC);
    expect(await sha256Hex(new Blob([bytes]))).toBe(ABC);
    expect(await sha256Hex(bytes.buffer.slice(0) as ArrayBuffer)).toBe(ABC);
  });

  test("hashes only the view of a larger buffer", async () => {
    const padded = new Uint8Array([9, 9, ...bytes, 9]);
    expect(await sha256Hex(padded.subarray(2, 5))).toBe(ABC);
  });
});
