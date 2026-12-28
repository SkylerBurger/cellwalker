/** In public/. Not in the offline cache, so it needs a connection. */
const SAMPLE_FILE = "sample.cbz";
/** Shown as the book's name. Its credits are in public/sample-credits.txt. */
const SAMPLE_NAME = "The Fable of Daedalus & Icarus.cbz";

/** Downloads the sample comic. Rejects if it can't be had. */
export async function fetchSampleComic(
  load: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<File> {
  const response = await load(SAMPLE_FILE);
  if (!response.ok) throw new Error(`Sample comic: HTTP ${response.status}`);
  return new File([await response.blob()], SAMPLE_NAME);
}
