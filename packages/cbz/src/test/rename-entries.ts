/**
 * Rewrite an entry name inside a ZIP, in the local headers and the central
 * directory, so a test can build an archive with two entries of one name
 * (`ZipWriter` refuses to). `from` and `to` must be ASCII and the same
 * length, and `from` must not occur anywhere else in the archive bytes.
 */
export async function renameEntry(
  blob: Blob,
  from: string,
  to: string,
): Promise<Blob> {
  if (from.length !== to.length) throw new Error("names must match in length");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const a = new TextEncoder().encode(from);
  const b = new TextEncoder().encode(to);
  let hits = 0;
  for (let i = 0; i + a.length <= bytes.length; i++) {
    if (a.every((byte, j) => bytes[i + j] === byte)) {
      bytes.set(b, i);
      hits++;
    }
  }
  if (hits !== 2) throw new Error(`expected 2 occurrences, found ${hits}`);
  return new Blob([bytes], { type: blob.type });
}
