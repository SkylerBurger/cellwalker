import type { ReaderBook } from "@cellwalker/player";

/** How long the cover stays up once shown, so it does not just flash by. */
export const MIN_COVER_MS = 500;

/** The part of an `<img>` the cover needs. */
export type CoverImage = Pick<
  HTMLImageElement,
  "src" | "hidden" | "decode" | "removeAttribute"
>;

export interface Cover {
  /** Shows the book's first page as soon as it is decoded. Never rejects. */
  show(book: ReaderBook): Promise<void>;
  /**
   * The page to read is ready: takes the cover down and calls `then`, at once
   * if the cover is not up yet, else when it has had its time.
   */
  finish(then: () => void): void;
  /** Takes the cover down now and forgets a `finish` still waiting. */
  reset(): void;
}

/** The cover shown on the splash while a book opens further in. */
export function createCover(image: CoverImage): Cover {
  /** Changes when whatever is in progress no longer counts. */
  let current = {};
  let url: string | null = null;
  let shownAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function reset(): void {
    current = {};
    clearTimeout(timer);
    shownAt = null;
    image.hidden = true;
    if (url === null) return;
    image.removeAttribute("src");
    URL.revokeObjectURL(url);
    url = null;
  }

  return {
    reset,
    async show(book) {
      reset();
      const mine = current;
      const first = book.pages[0];
      if (!first) return;
      try {
        const blob = await book.readPage(first.path);
        if (mine !== current) return;
        url = URL.createObjectURL(blob);
        image.src = url;
        await image.decode();
        if (mine !== current) return;
        image.hidden = false;
        shownAt = performance.now();
      } catch {
        // The cover is decoration: the plain splash stays up instead.
      }
    },
    finish(then) {
      const left =
        shownAt === null ? 0 : shownAt + MIN_COVER_MS - performance.now();
      const end = (): void => {
        reset();
        then();
      };
      clearTimeout(timer);
      if (left > 0) timer = setTimeout(end, left);
      else end();
    },
  };
}
