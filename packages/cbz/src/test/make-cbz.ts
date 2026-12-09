import { BlobWriter, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";

export interface MakeCbzEntry {
  path: string;
  data?: Uint8Array | string;
}

const DEFAULT_DATA = new Uint8Array([1, 2, 3, 4, 5]);

/** Build a ZIP in memory for tests. Paths ending in `/` become directories. */
export async function makeCbz(
  entries: MakeCbzEntry[],
  options: { compress?: boolean } = {},
): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter("application/zip"), {
    useWebWorkers: false,
    level: options.compress === false ? 0 : 6,
  });
  for (const { path, data } of entries) {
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
    });
  }
  return writer.close();
}
