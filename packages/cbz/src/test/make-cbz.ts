import { BlobWriter, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";

export interface MakeCbzEntry {
  path: string;
  data?: Uint8Array | string;
  /** Store this entry uncompressed, whatever the archive-wide level. */
  store?: boolean;
  /** Length of an extra field to put in this entry's headers. */
  extraLength?: number;
  /** Put the sizes in a ZIP64 extra field, as some tools do for any size. */
  zip64?: boolean;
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
  for (const { path, data, store, extraLength, zip64 } of entries) {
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
      ...(zip64 ? { zip64, dataDescriptor: false } : {}),
      ...(extraLength
        ? { extraField: new Map([[0x7777, new Uint8Array(extraLength)]]) }
        : {}),
    });
  }
  return writer.close(
    options.comment === undefined
      ? undefined
      : new TextEncoder().encode(options.comment),
  );
}
