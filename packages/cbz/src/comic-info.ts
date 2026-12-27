// `ComicInfo.xml` is edited as text, not parsed and rebuilt, so that whatever
// does not have to change stays exactly as its author's tool wrote it.

const NAME = String.raw`[^\s=<>"'/!?&]+`;
const ATTRIBUTE = String.raw`\s+${NAME}\s*=\s*(?:"[^"<]*"|'[^'<]*')`;
const START_TAG = new RegExp(`<(${NAME})((?:${ATTRIBUTE})*)\\s*(/?)>`, "y");
const END_TAG = new RegExp(`</(${NAME})\\s*>`, "y");

/** Markup that holds no elements, whatever it looks like inside. */
const OPAQUE = [
  ["<!--", "-->"],
  ["<![CDATA[", "]]>"],
  ["<?", "?>"],
] as const;

interface OpenElement {
  name: string;
  /** Where its start tag begins and ends. */
  start: number;
  contentStart: number;
}

/** Replace `start` to `end` with `text`. */
interface Edit {
  start: number;
  end: number;
  text: string;
}

/**
 * True for a `ComicInfo.xml` at the root of a CBZ, in any (ASCII) case. Nested
 * ones never match: which pages their positions count is unknown.
 */
export function isComicInfoPath(name: string): boolean {
  return /^comicinfo\.xml$/i.test(name);
}

/**
 * `xml` (a `ComicInfo.xml`) with its page positions changed to fit `newPages`,
 * or undefined if it needs no change or is not safe to change. Both lists hold
 * page paths in reading order; a page has the same path in both.
 *
 * Every `<Page Image="n">` keeps referring to the same page, and the entry of a
 * page that is gone is removed. `<PageCount>` is changed only if it was the old
 * number of pages. New pages get no entry, and entries are not sorted.
 *
 * It is all or nothing: if the XML is malformed or a page position is missing
 * or out of range, nothing is changed, because the other positions then can't
 * be trusted either.
 */
export function updateComicInfo(
  xml: string,
  oldPages: readonly string[],
  newPages: readonly string[],
): string | undefined {
  const newPositions = new Map(newPages.map((path, i) => [path, i]));
  const edits: Edit[] = [];
  const open: OpenElement[] = [];
  let hasRoot = false;

  /** Handle a complete element. False if its page position is not usable. */
  function visit(element: OpenElement, contentEnd: number, end: number) {
    const path = [...open.map((e) => e.name), element.name].join("/");
    if (path === "ComicInfo/PageCount") {
      const count = xml.slice(element.contentStart, contentEnd);
      if (/^\s*\d+\s*$/.test(count) && Number(count) === oldPages.length) {
        const start = element.contentStart + count.search(/\d/);
        const text = String(newPages.length);
        edits.push({ start, end: start + count.trim().length, text });
      }
    } else if (path === "ComicInfo/Pages/Page") {
      const image = findImage(xml, element);
      const page = image && oldPages[Number(image.text)];
      if (page === undefined) return false;
      const position = newPositions.get(page);
      if (position !== undefined) {
        edits.push({ ...image!, text: String(position) });
      } else {
        // With the whitespace before it, so that no blank line is left.
        const start = xml.slice(0, element.start).trimEnd().length;
        edits.push({ start, end, text: "" });
      }
    }
    return true;
  }

  let at = 0;
  while (at < xml.length) {
    if (xml[at] !== "<") {
      const next = xml.indexOf("<", at);
      const end = next < 0 ? xml.length : next;
      // `trim` also drops a byte order mark.
      if (open.length === 0 && xml.slice(at, end).trim()) return undefined;
      at = end;
      continue;
    }

    const opaque = OPAQUE.find(([start]) => xml.startsWith(start, at));
    if (opaque) {
      const [start, end] = opaque;
      const close = xml.indexOf(end, at + start.length);
      if (close < 0) return undefined;
      at = close + end.length;
      continue;
    }

    END_TAG.lastIndex = at;
    const endTag = END_TAG.exec(xml);
    if (endTag) {
      const element = open.pop();
      if (element?.name !== endTag[1]) return undefined;
      if (!visit(element!, at, END_TAG.lastIndex)) return undefined;
      at = END_TAG.lastIndex;
      continue;
    }

    // Anything else, such as a DOCTYPE, is not expected in a ComicInfo.xml.
    START_TAG.lastIndex = at;
    const startTag = START_TAG.exec(xml);
    if (!startTag) return undefined;
    if (open.length === 0) {
      if (hasRoot) return undefined;
      hasRoot = true;
    }
    const end = START_TAG.lastIndex;
    const element = { name: startTag[1]!, start: at, contentStart: end };
    if (!startTag[3]) open.push(element);
    else if (!visit(element, end, end)) return undefined;
    at = end;
  }
  if (open.length > 0) return undefined;

  let updated = "";
  let copied = 0;
  for (const { start, end, text } of edits.sort((a, b) => a.start - b.start)) {
    updated += xml.slice(copied, start) + text;
    copied = end;
  }
  updated += xml.slice(copied);
  return updated === xml ? undefined : updated;
}

/** The digits of a `<Page>`'s `Image` attribute, if it has exactly one. */
function findImage(xml: string, element: OpenElement): Edit | undefined {
  const tag = xml.slice(element.start, element.contentStart);
  // Matches every attribute, so a value that contains ` Image="1"` is skipped.
  const attributes = tag.matchAll(
    new RegExp(`\\s(${NAME})\\s*=\\s*("[^"]*"|'[^']*')`, "g"),
  );
  const images = [...attributes].filter((match) => match[1] === "Image");
  const match = images[0];
  if (!match || images.length > 1) return undefined;
  const text = match[2]!.slice(1, -1);
  if (!/^\d+$/.test(text)) return undefined;
  const end = element.start + match.index + match[0].length - 1;
  return { start: end - text.length, end, text };
}
