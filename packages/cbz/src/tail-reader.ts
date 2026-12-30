import { BlobReader } from "@zip.js/zip.js/lib/zip-core-custom.js";

/**
 * A `BlobReader` that keeps the end of the file while an archive is opened.
 * zip.js first reads the last 64 KiB to find the end of the central directory,
 * then reads the directory, which is nearly always in those bytes already. On
 * Android each read is slow however small it is, so the second one is answered
 * from memory. Anything not wholly inside the kept bytes is read as usual.
 */
export class TailReader extends BlobReader {
  #tail: { start: number; bytes: Uint8Array } | undefined;
  #opened = false;

  override async readUint8Array(
    offset: number,
    length: number,
  ): Promise<Uint8Array> {
    if (this.#tail) {
      const { start, bytes } = this.#tail;
      const from = offset - start;
      // A copy, so what zip.js keeps of the directory does not hold on to the
      // whole tail.
      if (from >= 0 && from + length <= bytes.length) {
        return new Uint8Array(bytes.subarray(from, from + length));
      }
    }
    const bytes = await super.readUint8Array(offset, length);
    if (!this.#opened && offset + length >= this.size) {
      this.#tail = { start: offset, bytes };
    }
    return bytes;
  }

  /** Drops the kept bytes, and keeps no more. Call once the archive is open. */
  release(): void {
    this.#opened = true;
    this.#tail = undefined;
  }
}
