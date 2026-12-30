import type { ReaderBook } from "@panelwalker/player";

/** How long the cover stays up once shown, before it slides off. */
export const MIN_COVER_MS = 500;
/** How long the cover takes to slide off. */
export const COVER_SLIDE_MS = 500;

/** The part of an `<img>` the cover needs. */
export type CoverImage = Pick<
  HTMLImageElement,
  "src" | "hidden" | "decode" | "removeAttribute"
>;

/** A running slide, as `Element.animate` returns it. */
export type CoverSlide = Pick<Animation, "finished" | "cancel">;

export interface Cover {
  /** Shows the book's first page as soon as it is decoded. Never rejects. */
  show(book: ReaderBook): Promise<void>;
  /**
   * The page to read is ready. If the cover is up, it has its time, then
   * `reveal` is called and it slides off. `done` is called when it is gone, or
   * at once if it was not up yet.
   */
  finish(reveal: () => void, done: () => void): void;
  /** Takes the cover down now and forgets a `finish` still waiting. */
  reset(): void;
}

/**
 * The cover shown on the splash while a book opens further in. `slideOff`
 * starts moving it off the screen; null takes it away without a slide.
 */
export function createCover(
  image: CoverImage,
  slideOff: () => CoverSlide | null,
): Cover {
  /** Changes when whatever is in progress no longer counts. */
  let current = {};
  let url: string | null = null;
  let shownAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let slide: CoverSlide | null = null;

  function reset(): void {
    current = {};
    clearTimeout(timer);
    slide?.cancel();
    slide = null;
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
    finish(reveal, done) {
      const end = (): void => {
        reset();
        done();
      };
      if (shownAt === null) {
        end();
        return;
      }
      const leave = (): void => {
        reveal();
        slide = slideOff();
        if (!slide) {
          end();
          return;
        }
        const mine = current;
        slide.finished.then(
          () => {
            if (mine === current) end();
          },
          () => {
            // Cancelled by `reset`.
          },
        );
      };
      clearTimeout(timer);
      const left = shownAt + MIN_COVER_MS - performance.now();
      if (left > 0) timer = setTimeout(leave, left);
      else leave();
    },
  };
}
