import { describe, expect, test } from "vitest";
import { isComicInfoPath, updateComicInfo } from "./comic-info.js";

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
  test("renumbers after a reorder and changes nothing else", () => {
    const xml = info(`
    <Page Image="0" Type="FrontCover" />
    <Page  Bookmark='Two' Image='1'></Page>
    <Page Image = "3" ImageSize="3"/>`);
    expect(updateComicInfo(xml, pages, ["d", "a", "b", "c"])).toBe(
      info(`
    <Page Image="1" Type="FrontCover" />
    <Page  Bookmark='Two' Image='2'></Page>
    <Page Image = "0" ImageSize="3"/>`),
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

  test("shifts pages after an inserted one, which gets no entry", () => {
    const xml = info(`<Page Image="0"/><Page Image="1"/>`);
    expect(updateComicInfo(xml, pages, ["a", "new", "b", "c", "d"])).toBe(
      info(`<Page Image="0"/><Page Image="2"/>`, 5),
    );
  });

  test("handles position changes past one digit", () => {
    const many = Array.from({ length: 12 }, (_, i) => `p${i}`);
    const xml = info(`<Page Image="0"/><Page Image="11"/>`, 12);
    expect(updateComicInfo(xml, many, many.toReversed())).toBe(
      info(`<Page Image="11"/><Page Image="0"/>`, 12),
    );
  });

  test("leaves a count alone that was not the number of pages", () => {
    const xml = info(`<Page Image="3"/>`, 9);
    expect(updateComicInfo(xml, pages, ["b", "c", "d"])).toBe(
      info(`<Page Image="2"/>`, 9),
    );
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
