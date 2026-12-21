export interface StoredEntryInfo {
  offset: number;
  compressionMethod: number;
  compressedSize: number;
}

export interface StoredData {
  /** Absolute offset in the archive where the entry's data begins. */
  dataStart: number;
  /** Leading data bytes (up to `prefetch`, capped at the entry size). */
  head: Uint8Array;
}

const LOCAL_HEADER_SIZE = 30;

/**
 * Locate the data of a stored (method 0) entry by reading its local file
 * header straight from the archive Blob, in one combined read that also
 * prefetches the first `prefetch` data bytes. This avoids zip.js's chunked
 * 256 KiB reads for stored entries. Returns undefined, never throws, when the
 * entry is not a plain stored one or anything looks off; callers then fall
 * back to the zip.js path.
 */
export async function locateStoredData(
  blob: Blob,
  entry: StoredEntryInfo,
  prefetch = 4096,
): Promise<StoredData | undefined> {
  const { offset, compressionMethod, compressedSize } = entry;
  if (compressionMethod !== 0 || !Number.isSafeInteger(offset) || offset < 0) {
    return undefined;
  }
  try {
    const first = new Uint8Array(
      await blob
        .slice(offset, offset + LOCAL_HEADER_SIZE + prefetch)
        .arrayBuffer(),
    );
    if (first.length < LOCAL_HEADER_SIZE) return undefined;
    const view = new DataView(first.buffer, first.byteOffset, first.byteLength);
    if (view.getUint32(0, true) !== 0x04034b50) return undefined;
    if (view.getUint16(6, true) & 1) return undefined;
    if (view.getUint16(8, true) !== 0) return undefined;
    const dataStart =
      offset +
      LOCAL_HEADER_SIZE +
      view.getUint16(26, true) +
      view.getUint16(28, true);
    if (dataStart + compressedSize > blob.size) return undefined;

    const headLength = Math.min(prefetch, compressedSize);
    const rel = dataStart - offset;
    let head: Uint8Array;
    if (rel >= first.length) {
      head =
        headLength === 0
          ? new Uint8Array(0)
          : new Uint8Array(
              await blob.slice(dataStart, dataStart + headLength).arrayBuffer(),
            );
    } else {
      head = first.slice(rel, rel + headLength);
    }
    return { dataStart, head };
  } catch {
    return undefined;
  }
}
