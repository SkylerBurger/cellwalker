import { BlobWriter, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";

export interface MakeCbzEntry {
  path: string;
  data?: Uint8Array | string;
  /** Store this entry uncompressed, whatever the archive-wide level. */
  store?: boolean;
}

const DEFAULT_DATA = new Uint8Array([1, 2, 3, 4, 5]);

/** Build a ZIP in memory for tests. Paths ending in `/` become directories. */
export async function makeCbz(
  entries: MakeCbzEntry[],
  options: { compress?: boolean; comment?: string } = {},
): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter("application/zip"), {
    useWebWorkers: false,
    level: options.compress === false ? 0 : 6,
  });
  for (const { path, data, store } of entries) {
    if (path.endsWith("/")) {
      await writer.add(path, undefined, { directory: true });
      continue;
    }
    const bytes =
      typeof data === "string"
        ? new TextEncoder().encode(data)
        : (data ?? DEFAULT_DATA);
    await writer.add(path, new Uint8ArrayReader(bytes), {
      useWebWorkers: false,
      ...(store ? { level: 0 } : {}),
    });
  }
  return writer.close(
    options.comment === undefined
      ? undefined
      : new TextEncoder().encode(options.comment),
  );
}
