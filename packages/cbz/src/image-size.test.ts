import { describe, expect, test } from "vitest";
import { parseImageSize } from "./image-size.js";
import {
  gif,
  jpeg,
  png,
  webpExtended,
  webpLossless,
  webpLossy,
} from "./test/image-bytes.js";

describe("parseImageSize sizes", () => {
  test.each([
    ["png", png(640, 480), 640, 480],
    ["png large", png(70000, 123456), 70000, 123456],
    ["gif", gif(320, 200), 320, 200],
    ["webp lossy", webpLossy(800, 1200), 800, 1200],
    ["webp lossless", webpLossless(300, 500), 300, 500],
    ["webp lossless max", webpLossless(16383, 16383), 16383, 16383],
    ["webp extended", webpExtended(20000, 1), 20000, 1],
    ["webp extended big", webpExtended(1 << 24, 4097), 1 << 24, 4097],
    ["jpeg baseline", jpeg(1000, 1500), 1000, 1500],
    ["jpeg progressive", jpeg(2000, 3000, { progressive: true }), 2000, 3000],
  ])("%s", (_n, bytes, width, height) => {
    expect(parseImageSize(bytes)).toEqual({ width, height });
  });

  test("trailing bytes are ignored", () => {
    const padded = new Uint8Array([...png(10, 20), ...new Array(100).fill(7)]);
    expect(parseImageSize(padded)).toEqual({ width: 10, height: 20 });
  });
});

describe("jpeg EXIF orientation", () => {
  test.each(["II", "MM"] as const)("byte order %s", (byteOrder) => {
    for (const orientation of [5, 6, 7, 8]) {
      expect(parseImageSize(jpeg(100, 50, { orientation, byteOrder }))).toEqual(
        { width: 50, height: 100 },
      );
    }
    for (const orientation of [1, 2, 3, 4]) {
      expect(parseImageSize(jpeg(100, 50, { orientation, byteOrder }))).toEqual(
        { width: 100, height: 50 },
      );
    }
  });

  test("malformed EXIF is ignored", () => {
    expect(
      parseImageSize(jpeg(100, 50, { orientation: 6, malformedExif: true })),
    ).toEqual({ width: 100, height: 50 });
  });

  test("EXIF with a bad IFD offset is ignored", () => {
    const bytes = jpeg(100, 50, { orientation: 6, byteOrder: "MM" });
    const at = bytes.indexOf(0x4d) + 4; // IFD0 offset after "MM" + 42
    bytes[at + 3] = 0xf0;
    expect(parseImageSize(bytes)).toEqual({ width: 100, height: 50 });
  });
});

describe("truncation", () => {
  test.each([
    ["png", png(640, 480)],
    ["gif", gif(320, 200)],
    ["webp lossy", webpLossy(800, 1200)],
    ["webp lossless", webpLossless(300, 500)],
    ["webp extended", webpExtended(2000, 100)],
    ["jpeg", jpeg(1000, 1500)],
    ["jpeg exif", jpeg(1000, 1500, { orientation: 6, byteOrder: "MM" })],
  ])("%s needs more until the size is complete", (_n, bytes) => {
    const full = parseImageSize(bytes);
    expect(full).toMatchObject({ width: expect.any(Number) });
    // Every strict prefix that is shorter than the needed header is "need-more".
    let firstDecided = bytes.length;
    for (let n = bytes.length; n >= 0; n--) {
      if (parseImageSize(bytes.subarray(0, n)) === "need-more") break;
      firstDecided = n;
    }
    expect(firstDecided).toBeGreaterThan(8);
    for (let n = 0; n < firstDecided; n++) {
      expect(parseImageSize(bytes.subarray(0, n))).toBe("need-more");
    }
  });

  test("a prefix never throws", () => {
    for (const bytes of [png(1, 1), jpeg(1, 1, { orientation: 6 })]) {
      for (let n = 0; n <= bytes.length; n++) {
        expect(() => parseImageSize(bytes.subarray(0, n))).not.toThrow();
      }
    }
  });
});

describe("undefined", () => {
  const ascii = (s: string) =>
    new Uint8Array([...s].map((c) => c.charCodeAt(0)));

  test("garbage", () => {
    expect(parseImageSize(ascii("hello world, not an image"))).toBeUndefined();
    expect(parseImageSize(new Uint8Array(64))).toBeUndefined();
  });

  test("AVIF is unsupported", () => {
    const avif = new Uint8Array([
      0,
      0,
      0,
      0x1c,
      ...ascii("ftypavif"),
      ...new Array(32).fill(0),
    ]);
    expect(parseImageSize(avif)).toBeUndefined();
  });

  test("zero width or height", () => {
    expect(parseImageSize(png(0, 10))).toBeUndefined();
    expect(parseImageSize(gif(10, 0))).toBeUndefined();
    expect(parseImageSize(webpLossy(0, 10))).toBeUndefined();
    expect(parseImageSize(jpeg(0, 10))).toBeUndefined();
  });

  test("bad PNG chunk type, bad WebP chunk, JPEG scan before frame", () => {
    const badPng = png(10, 10);
    badPng[12] = 0x58;
    expect(parseImageSize(badPng)).toBeUndefined();
    const badWebp = webpLossy(10, 10);
    badWebp[12] = 0x5a;
    expect(parseImageSize(badWebp)).toBeUndefined();
    expect(
      parseImageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2])),
    ).toBeUndefined();
    expect(
      parseImageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
    ).toBeUndefined();
  });
});
