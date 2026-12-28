// A minimal ZIP writer, so the generator needs no dependencies. No ZIP64:
// archives must stay under 4 GB and 65,535 entries.
import { crc32, deflateRawSync } from "node:zlib";

export interface ZipEntry {
  name: string;
  data: Buffer;
}

/** 1980-01-01, the earliest date a ZIP can hold, so output is repeatable. */
const DOS_DATE = 0x21;
const UTF8_NAMES = 0x800;

export function makeZip(entries: ZipEntry[], compress: boolean): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const body = compress ? deflateRawSync(data, { level: 1 }) : data;

    // The fields that the local and central headers share.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0); // version needed
    shared.writeUInt16LE(UTF8_NAMES, 2);
    shared.writeUInt16LE(compress ? 8 : 0, 4);
    shared.writeUInt16LE(DOS_DATE, 8);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(body.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(nameBytes.length, 22);

    const local = Buffer.from([0x50, 0x4b, 3, 4]);
    parts.push(local, shared, nameBytes, body);

    const central = Buffer.from([0x50, 0x4b, 1, 2, 20, 0]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(central, shared, tail, nameBytes);

    offset += local.length + shared.length + nameBytes.length + body.length;
  }

  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directoryBytes, end]);
}
