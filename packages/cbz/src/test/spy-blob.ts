/**
 * A Blob that records every byte range sliced from it.
 *
 * - `sliced` is the total of all requested ranges: an upper bound on the
 *   bytes read. zip.js slices the ZIP tail, the central directory and each
 *   entry's data range this way.
 * - `read` counts bytes delivered by `slice(...).arrayBuffer()`.
 * - `streamed` counts bytes actually pulled when a slice is consumed via
 *   `stream()`. zip.js streams entry data (getData) through such a slice,
 *   but reads the tail and central directory with `arrayBuffer()`, which
 *   this counter does not see.
 */
export class SpyBlob extends Blob {
  streamed = 0;
  /** Bytes delivered by `arrayBuffer()` on slices (not by `stream()`). */
  read = 0;
  readonly ranges: [number, number][] = [];
  constructor(parts: BlobPart[]) {
    super(parts);
  }
  get sliced(): number {
    return this.ranges.reduce((sum, [a, b]) => sum + (b - a), 0);
  }
  /**
   * Node's in-memory Blob streams hand over everything in one chunk; browsers
   * stream files in smaller pieces. Emit 64 KiB pulls and count them.
   */
  private chunkedStream(blob: Blob): ReadableStream<Uint8Array> {
    const CHUNK = 64 * 1024;
    let pos = 0;
    return new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        if (pos >= blob.size) {
          controller.close();
          return;
        }
        const part = new Uint8Array(
          await blob.slice(pos, pos + CHUNK).arrayBuffer(),
        );
        pos += CHUNK;
        this.streamed += part.byteLength;
        controller.enqueue(part);
      },
    });
  }

  override slice(start?: number, end?: number, type?: string): Blob {
    const s = start ?? 0;
    const e = Math.min(end ?? this.size, this.size);
    this.ranges.push([s, e]);
    const slice = super.slice(start, end, type);
    return new Proxy(slice, {
      get: (target, prop) => {
        if (prop === "stream") {
          return () => this.chunkedStream(target);
        }
        if (prop === "arrayBuffer") {
          return async () => {
            const buf = await target.arrayBuffer();
            this.read += buf.byteLength;
            return buf;
          };
        }
        const value: unknown = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(length));
  for (let offset = 0; offset < length; offset += 65536) {
    crypto.getRandomValues(out.subarray(offset, offset + 65536));
  }
  return out;
}
