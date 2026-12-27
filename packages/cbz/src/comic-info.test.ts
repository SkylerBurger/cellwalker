import { describe, expect, test } from "vitest";
import {
  comicInfoEntries,
  isComicInfoPath,
  updateComicInfo,
} from "./comic-info.js";

const pages = ["a", "b", "c", "d"];

const info = (entries: string, count = 4) =>
  `<?xml version="1.0"?>
<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Title>Tom &amp; Jo</Title>
  <PageCount>${count}</PageCount>
  <Pages>${entries}
  </Pages>
</ComicInfo>
`;

test("isComicInfoPath matches only the root, in any case", () => {
  expect(isComicInfoPath("ComicInfo.xml")).toBe(true);
  expect(isComicInfoPath("comicinfo.XML")).toBe(true);
  expect(isComicInfoPath("extras/ComicInfo.xml")).toBe(false);
  expect(isComicInfoPath("ComicInfo.xml.bak")).toBe(false);
});

describe("updateComicInfo", () => {
  test("renumbers and sorts after a reorder and changes nothing else", () => {
    const xml = info(`
    <Page Image="0" Type="FrontCover" />
    <Page  Bookmark='Two' Image='1'></Page>
    <Page Image = "3" ImageSize="3"/>`);
    expect(updateComicInfo(xml, pages, ["d", "a", "b", "c"])).toBe(
      info(`
    <Page Image = "0" ImageSize="3"/>
    <Page Image="1" Type="FrontCover" />
    <Page  Bookmark='Two' Image='2'></Page>`),
    );
  });

  test("drops the entries of deleted pages and fixes the count", () => {
    const xml = info(`
    <Page Image="0"/>
    <Page Image="1"><Extra>x</Extra></Page>
    <Page Image="2"/>
    <Page Image="3"/>`);
    expect(updateComicInfo(xml, pages, ["a", "c"])).toBe(
      info(
        `
    <Page Image="0"/>
    <Page Image="1"/>`,
        2,
      ),
    );
  });

  test("gives an inserted page no entry if other pages have none", () => {
    const xml = info(`<Page Image="0"/><Page Image="1"/>`);
    expect(updateComicInfo(xml, pages, ["a", "new", "b", "c", "d"])).toBe(
      info(`<Page Image="0"/><Page Image="2"/>`, 5),
    );
  });

  test("handles position changes past one digit", () => {
    const many = Array.from({ length: 12 }, (_, i) => `p${i}`);
    const xml = info(`<Page Image="0" Key="a"/><Page Image="11"/>`, 12);
    expect(updateComicInfo(xml, many, many.toReversed())).toBe(
      info(`<Page Image="0"/><Page Image="11" Key="a"/>`, 12),
    );
  });

  test("gives an inserted page an entry if all others have one", () => {
    const all = (...n: number[]) =>
      info(n.map((i) => `\n    <Page Image="${i}"/>`).join(""), n.length);
    expect(
      updateComicInfo(all(0, 1, 2, 3), pages, ["a", "x", "b", "c", "d", "y"]),
    ).toBe(all(0, 1, 2, 3, 4, 5));
  });

  test("sorts entries but keeps comments where they are", () => {
    const xml = info(
      `<!--1--><Page Image="0" Key="a"/><!--2--><Page Image="1"/>`,
    );
    expect(updateComicInfo(xml, pages, ["b", "a", "c", "d"])).toBe(
      info(`<!--1--><Page Image="0"/><!--2--><Page Image="1" Key="a"/>`),
    );
  });

  test.each([
    ["the only entry", `\n    <Page Image="1" Bookmark="B"><X/></Page>`],
    [
      "one of all",
      pages.map((_, i) => `<Page Image="${i}" Key="k${i}"/>`).join(""),
    ],
  ])("puts back a removed entry: %s", (_, list) => {
    const xml = info(list);
    const without = updateComicInfo(xml, pages, ["a", "c", "d"])!;
    const back = updateComicInfo(
      without,
      ["a", "c", "d"],
      pages,
      comicInfoEntries(xml, pages),
    )!;
    expect(comicInfoEntries(back, pages)).toEqual(comicInfoEntries(xml, pages));
  });

  test("ignores a given entry that would break the file", () => {
    const xml = info(`<Page Image="0"/>`);
    for (const bad of ["</Pages>", "x", `<Page Image="0"/><Page Image="0"/>`]) {
      expect(
        updateComicInfo(xml, pages, [...pages, "x"], new Map([["x", bad]])),
      ).toBe(info(`<Page Image="0"/>`, 5));
    }
  });

  test("is fast for deeply nested elements", () => {
    const n = 100_000;
    const xml = info(`<a>`.repeat(n) + `</a>`.repeat(n) + `<Page Image="0"/>`);
    const start = performance.now();
    expect(updateComicInfo(xml, pages, ["b", "a", "c", "d"])).toBeDefined();
    expect(performance.now() - start).toBeLessThan(2000);
  });

  test("ignores what only looks like a page entry", () => {
    const fake = `<!-- <Page Image="0"/> --><![CDATA[<Page Image="0"/>]]>`;
    const xml = info(`${fake}<Page Bookmark=' Image="0" > ' Image="0"/>`);
    expect(updateComicInfo(xml, pages, ["b", "a", "c", "d"])).toBe(
      info(`${fake}<Page Bookmark=' Image="0" > ' Image="1"/>`),
    );
    const elsewhere = `<ComicInfo><Page Image="0"/></ComicInfo>`;
    expect(updateComicInfo(elsewhere, pages, ["b", "a"])).toBeUndefined();
  });

  test("keeps a byte order mark and CRLF line ends", () => {
    const xml = "\uFEFF" + info(`\n<Page Image="0"/>`).replace(/\n/g, "\r\n");
    expect(updateComicInfo(xml, pages, ["b", "a", "c", "d"])).toBe(
      xml.replace('Image="0"', 'Image="1"'),
    );
  });

  test("is undefined when nothing has to change", () => {
    const xml = info(`<Page Image="0"/>`);
    expect(updateComicInfo(xml, pages, pages)).toBeUndefined();
    expect(updateComicInfo(xml, pages, ["a", "b", "d", "c"])).toBeUndefined();
    expect(updateComicInfo("<ComicInfo/>", pages, ["a"])).toBeUndefined();
  });

  const good = `<Page Image="0"/>`;
  test.each([
    ["empty", ""],
    ["not XML", "hello"],
    ["cut off", info(good).slice(0, -5)],
    ["wrongly nested", info(`${good}<A><B></A></B>`)],
    ["followed by another root", info(good) + "<ComicInfo/>"],
    ["followed by text", info(good) + "x"],
    ["in need of a DOCTYPE", "<!DOCTYPE x>" + info(good)],
    ["left with an open comment", info(`${good}<!-- `)],
    ["counting other pages", info(good, 9)],
    ["using a count that is not a number", info(good).replace("4<", "four<")],
    ["using a position that is out of range", info(`${good}<Page Image="4"/>`)],
    ["using a negative position", info(`${good}<Page Image="-1"/>`)],
    ["using a position that is not a number", info(`${good}<Page Image="x"/>`)],
    ["using an empty position", info(`${good}<Page Image=""/>`)],
    ["missing a position", info(`${good}<Page Type="Story"/>`)],
    ["repeating a position", info(`${good}<Page Image="1" Image="2"/>`)],
  ])("changes nothing if the file is %s", (_, xml) => {
    expect(updateComicInfo(xml, pages, ["d", "b", "a"])).toBeUndefined();
  });
});
