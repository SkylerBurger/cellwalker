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

/** An element, from its start tag to the end of its end tag. */
interface Element {
  name: string;
  start: number;
  /** Where its content begins and ends. Equal if it closes itself. */
  contentStart: number;
  contentEnd: number;
  end: number;
}

/** Replace `start` to `end` with `text`. */
interface Edit {
  start: number;
  end: number;
  text: string;
}

/** The parts of a `ComicInfo.xml` that depend on the comic's pages. */
interface PageInfo {
  /** The `<Pages>` element, unless it is missing or closes itself. */
  list?: Element;
  /** Its `<Page>` elements, in the order of the file. */
  entries: { element: Element; page: string }[];
  /** The digits in `<PageCount>`. */
  count?: { start: number; end: number };
}

/**
 * True for a `ComicInfo.xml` at the root of a CBZ, in any (ASCII) case. Nested
 * ones never match: which pages their positions count is unknown.
 */
export function isComicInfoPath(name: string): boolean {
  return /^comicinfo\.xml$/i.test(name);
}

/**
 * `xml` (a `ComicInfo.xml`) changed to fit `newPages`, or undefined if it needs
 * no change or is not safe to change. Both lists hold page paths in reading
 * order; a page has the same path in both.
 *
 * Every `<Page Image="n">` keeps referring to the same page, and the entry of a
 * page that is gone is removed. The entries are put in page order, because
 * ComicRack reads their order as the reading order and `Image` only as the
 * file to show. A new page gets its entry from `newEntries` (see
 * `comicInfoEntries`), or else a plain one if every old page had one: ComicRack
 * would skip it otherwise, but a list with gaps should not gain entries.
 * `<PageCount>`, if there is one, becomes the number of pages.
 *
 * It is all or nothing: nothing is changed if the XML is malformed, if a page
 * position is missing or out of range, or if `<PageCount>` is not the old number
 * of pages. The positions may then count other pages than ours.
 */
export function updateComicInfo(
  xml: string,
  oldPages: readonly string[],
  newPages: readonly string[],
  newEntries: ReadonlyMap<string, string> = new Map(),
): string | undefined {
  const info = parse(xml, oldPages);
  if (!info) return undefined;

  const entriesOf = new Map<string, string[]>();
  for (const { element, page } of info.entries) {
    const entry = xml.slice(element.start, element.end);
    entriesOf.set(page, [...(entriesOf.get(page) ?? []), entry]);
  }
  const isComplete = oldPages.length > 0 && entriesOf.size === oldPages.length;
  const old = new Set(oldPages);
  const entries = newPages.flatMap((page, position) => {
    const added = old.has(page) ? undefined : newEntries.get(page);
    const own = added !== undefined ? [added] : (entriesOf.get(page) ?? []);
    const moved = own.flatMap((entry) => withPosition(entry, position) ?? []);
    if (moved.length > 0 || old.has(page) || !isComplete) return moved;
    return [`<Page Image="${position}"/>`];
  });

  // The new entries take the places of the old ones, so that whatever is
  // between those (line breaks, comments) stays.
  const edits: Edit[] = info.entries.map(({ element }, i) => {
    const { start, end } = element;
    const text = entries[i];
    return text === undefined
      ? { start: start - spaceBefore(xml, start).length, end, text: "" }
      : { start, end, text };
  });
  const more = entries.slice(info.entries.length);
  const last = info.entries.at(-1)?.element;
  if (last) {
    const space = spaceBefore(xml, last.start);
    edits.at(-1)!.text += more.map((entry) => space + entry).join("");
  } else if (info.list) {
    const at = info.list.contentStart;
    edits.push({ start: at, end: at, text: more.join("") });
  }
  if (info.count) edits.push({ ...info.count, text: String(newPages.length) });

  let updated = "";
  let copied = 0;
  for (const { start, end, text } of edits.sort((a, b) => a.start - b.start)) {
    updated += xml.slice(copied, start) + text;
    copied = end;
  }
  updated += xml.slice(copied);
  return updated === xml ? undefined : updated;
}

/**
 * The `<Page>` element of every page that has one, as written, by page path.
 * Empty if `updateComicInfo` would not change the file.
 */
export function comicInfoEntries(
  xml: string,
  pages: readonly string[],
): Map<string, string> {
  return new Map(
    parse(xml, pages)?.entries.map(({ element, page }) => [
      page,
      xml.slice(element.start, element.end),
    ]),
  );
}

/** What `xml` says about `pages`, or undefined if it is not safe to change. */
function parse(xml: string, pages: readonly string[]): PageInfo | undefined {
  const elements = findElements(xml);
  if (!elements || elements.lists.length > 1 || elements.counts.length > 1) {
    return undefined;
  }
  const info: PageInfo = { entries: [] };
  const [list] = elements.lists;
  if (list && list.contentStart < list.end) info.list = list;

  const [count] = elements.counts;
  const digits = count && xml.slice(count.contentStart, count.contentEnd);
  if (count && digits?.trim()) {
    if (!/^\s*\d+\s*$/.test(digits)) return undefined;
    if (Number(digits) !== pages.length) return undefined;
    const start = count.contentStart + digits.search(/\d/);
    info.count = { start, end: start + digits.trim().length };
  }

  for (const element of elements.entries) {
    const image = findImage(xml.slice(element.start, element.contentStart));
    const page = image && pages[Number(image.text)];
    if (page === undefined) return undefined;
    info.entries.push({ element, page });
  }
  return info;
}

/** The elements that matter here, or undefined if the XML is malformed. */
function findElements(xml: string) {
  const lists: Element[] = [];
  const entries: Element[] = [];
  const counts: Element[] = [];
  const open: Omit<Element, "contentEnd" | "end">[] = [];
  let hasRoot = false;

  /** Keep a complete element if it matters. `open` holds its ancestors. */
  function visit(element: Element) {
    if (open.length > 2 || open[0]?.name !== "ComicInfo") return;
    if (open.length === 2) {
      if (open[1]!.name === "Pages" && element.name === "Page") {
        entries.push(element);
      }
    } else if (element.name === "Pages") lists.push(element);
    else if (element.name === "PageCount") counts.push(element);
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
      if (!element || element.name !== endTag[1]) return undefined;
      visit({ ...element, contentEnd: at, end: END_TAG.lastIndex });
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
    if (startTag[3]) visit({ ...element, contentEnd: end, end });
    else open.push(element);
    at = end;
  }
  return hasRoot && open.length === 0 ? { lists, entries, counts } : undefined;
}

/** A `<Page>` element with another `Image`; undefined if it is not one. */
function withPosition(entry: string, position: number): string | undefined {
  // An entry from outside must not be able to break the file.
  const found = findElements(`<ComicInfo><Pages>${entry}</Pages></ComicInfo>`);
  if (found?.entries.length !== 1) return undefined;
  START_TAG.lastIndex = 0;
  const image = findImage(START_TAG.exec(entry)?.[0] ?? "");
  if (!image) return undefined;
  return entry.slice(0, image.start) + position + entry.slice(image.end);
}

/** The digits of a `<Page>` tag's `Image` attribute, if it has exactly one. */
function findImage(tag: string): Edit | undefined {
  // Matches every attribute, so a value that contains ` Image="1"` is skipped.
  const attributes = tag.matchAll(
    new RegExp(`\\s(${NAME})\\s*=\\s*("[^"]*"|'[^']*')`, "g"),
  );
  const images = [...attributes].filter((match) => match[1] === "Image");
  const match = images[0];
  if (!match || images.length > 1) return undefined;
  const text = match[2]!.slice(1, -1);
  if (!/^\d+$/.test(text)) return undefined;
  const end = match.index + match[0].length - 1;
  return { start: end - text.length, end, text };
}

/** The whitespace that ends at `at`. */
function spaceBefore(xml: string, at: number): string {
  const before = xml.slice(0, at);
  return before.slice(before.trimEnd().length);
}
