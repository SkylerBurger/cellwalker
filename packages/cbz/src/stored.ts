export interface StoredEntryInfo {
  offset: number;
  compressionMethod: number;
  compressedSize: number;
  /**
   * Central-directory general purpose bit flag. Optional only because
   * zip.js's typings say so; when absent the entry cannot be verified.
   */
  rawBitFlag?: number | undefined;
  /** Central-directory CRC-32 (zip.js calls it `signature`). */
  signature?: number | undefined;
  /** Central-directory uncompressed size. */
  uncompressedSize: number;
}

export interface StoredData {
  /** Absolute offset in the archive where the entry's data begins. */
  dataStart: number;
  /**
   * Leading data bytes (up to `prefetch`, capped at the entry size). May be a
   * view into the read that also holds the header, so that a whole page is not
   * copied.
   */
  head: Uint8Array;
}

const LOCAL_HEADER_SIZE = 30;
/**
 * Flag bits that must agree between the local and central headers: encrypted,
 * data descriptor, strong encryption, UTF-8. Mirrors zip.js's
 * BITFLAG_AMBIGUITY_MASK.
 */
const FLAG_AMBIGUITY_MASK = 0x1 | 0x8 | 0x40 | 0x800;
const FLAG_DATA_DESCRIPTOR = 0x8;

/**
 * Locate the data of a stored (method 0) entry by reading its local file
 * header straight from the archive Blob, in one combined read that also
 * prefetches the first `prefetch` data bytes. This avoids zip.js's chunked
 * 256 KiB reads for stored entries. Returns undefined, never throws, when the
 * entry is not a plain stored one or anything looks off; callers then fall
 * back to the zip.js path. It mirrors zip.js's local/central consistency
 * checks (flags, CRC-32, sizes) so the fast path never accepts what zip.js
 * rejects as an ambiguous archive.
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
    const localFlags = view.getUint16(6, true);
    if (localFlags & 1) return undefined;
    if (view.getUint16(8, true) !== 0) return undefined;
    if (
      entry.rawBitFlag === undefined ||
      (localFlags & FLAG_AMBIGUITY_MASK) !==
        (entry.rawBitFlag & FLAG_AMBIGUITY_MASK)
    ) {
      return undefined;
    }
    const localCrc = view.getUint32(14, true);
    const localCompressed = view.getUint32(18, true);
    const localUncompressed = view.getUint32(22, true);
    // ZIP64 local header: leave it to zip.js.
    if (localCompressed === 0xffffffff || localUncompressed === 0xffffffff) {
      return undefined;
    }
    if (
      !(localFlags & FLAG_DATA_DESCRIPTOR) &&
      (localCrc !== 0 || localCompressed !== 0 || localUncompressed !== 0) &&
      (entry.signature === undefined ||
        localCrc !== entry.signature >>> 0 ||
        localCompressed !== compressedSize ||
        localUncompressed !== entry.uncompressedSize)
    ) {
      return undefined;
    }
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
      head = first.subarray(rel, rel + headLength);
    }
    return { dataStart, head };
  } catch {
    return undefined;
  }
}
