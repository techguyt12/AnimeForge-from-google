import { zipCrc32 } from "./logic";

export interface StoredZipInput {
  name: string;
  blob: Blob;
}

const LOCAL_FILE_HEADER = 0x04034b50;
const CENTRAL_FILE_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const MAX_ZIP_ENTRIES = 4096;

function writeU16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}

function writeU32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

function validateArchivePath(name: string): void {
  if (
    !name ||
    name.length > 1024 ||
    name.startsWith("/") ||
    name.includes("\\") ||
    name.includes("\0") ||
    /^[a-zA-Z]:/.test(name) ||
    name.split("/").some((part) => part === ".." || part === "." || part === "")
  ) {
    throw new Error("The project archive contains an unsafe file path.");
  }
}

export async function createStoredZip(
  entries: StoredZipInput[],
  maxUncompressedBytes = 256 * 1024 * 1024
): Promise<Blob> {
  if (!entries.length || entries.length > MAX_ZIP_ENTRIES) {
    throw new Error("The archive contains an invalid number of files.");
  }

  const names = new Set<string>();
  const localParts: BlobPart[] = [];
  const centralParts: BlobPart[] = [];
  let localOffset = 0;
  let centralSize = 0;
  let totalBytes = 0;

  for (const entry of entries) {
    validateArchivePath(entry.name);
    if (names.has(entry.name)) throw new Error("The archive contains duplicate file paths.");
    names.add(entry.name);

    const nameBytes = new TextEncoder().encode(entry.name);
    const size = entry.blob.size;
    totalBytes += size;
    if (size > 0xffffffff || totalBytes > maxUncompressedBytes) {
      throw new Error("The archive exceeds its uncompressed size limit.");
    }

    const bytes = new Uint8Array(await entry.blob.arrayBuffer());
    const crc = zipCrc32(bytes);

    const local = new Uint8Array(30);
    const localView = new DataView(local.buffer);
    writeU32(localView, 0, LOCAL_FILE_HEADER);
    writeU16(localView, 4, 20);
    writeU16(localView, 6, 0x0800);
    writeU16(localView, 8, 0);
    writeU16(localView, 10, 0);
    writeU16(localView, 12, 0x21);
    writeU32(localView, 14, crc);
    writeU32(localView, 18, size);
    writeU32(localView, 22, size);
    writeU16(localView, 26, nameBytes.length);
    writeU16(localView, 28, 0);
    localParts.push(local.buffer as ArrayBuffer, nameBytes.buffer as ArrayBuffer, entry.blob);

    const central = new Uint8Array(46);
    const centralView = new DataView(central.buffer);
    writeU32(centralView, 0, CENTRAL_FILE_HEADER);
    writeU16(centralView, 4, 20);
    writeU16(centralView, 6, 20);
    writeU16(centralView, 8, 0x0800);
    writeU16(centralView, 10, 0);
    writeU16(centralView, 12, 0);
    writeU16(centralView, 14, 0x21);
    writeU32(centralView, 16, crc);
    writeU32(centralView, 20, size);
    writeU32(centralView, 24, size);
    writeU16(centralView, 28, nameBytes.length);
    writeU16(centralView, 30, 0);
    writeU16(centralView, 32, 0);
    writeU16(centralView, 34, 0);
    writeU16(centralView, 36, 0);
    writeU32(centralView, 38, 0);
    writeU32(centralView, 42, localOffset);
    centralParts.push(central.buffer as ArrayBuffer, nameBytes.buffer as ArrayBuffer);
    localOffset += 30 + nameBytes.length + size;
    centralSize += 46 + nameBytes.length;
  }

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  writeU32(endView, 0, END_OF_CENTRAL_DIRECTORY);
  writeU16(endView, 4, 0);
  writeU16(endView, 6, 0);
  writeU16(endView, 8, entries.length);
  writeU16(endView, 10, entries.length);
  writeU32(endView, 12, centralSize);
  writeU32(endView, 16, localOffset);
  writeU16(endView, 20, 0);
  return new Blob([...localParts, ...centralParts, end.buffer as ArrayBuffer], { type: "application/zip" });
}

export async function readStoredZip(
  archive: Blob,
  maxUncompressedBytes = 256 * 1024 * 1024,
  maxEntries = 128
): Promise<Map<string, Uint8Array>> {
  if (archive.size < 22 || archive.size > maxUncompressedBytes) {
    throw new Error("The project package is empty or exceeds the 256 MiB size limit.");
  }

  const bytes = new Uint8Array(await archive.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEnd = Math.max(0, bytes.length - 22 - 0xffff);
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= minEnd; offset--) {
    if (view.getUint32(offset, true) === END_OF_CENTRAL_DIRECTORY) {
      const commentLength = view.getUint16(offset + 20, true);
      if (offset + 22 + commentLength === bytes.length) {
        endOffset = offset;
        break;
      }
    }
  }
  if (endOffset < 0) throw new Error("This is not a valid AnimeForge project package.");

  const disk = view.getUint16(endOffset + 4, true);
  const centralDisk = view.getUint16(endOffset + 6, true);
  const entriesOnDisk = view.getUint16(endOffset + 8, true);
  const entryCount = view.getUint16(endOffset + 10, true);
  const centralSize = view.getUint32(endOffset + 12, true);
  const centralOffset = view.getUint32(endOffset + 16, true);
  if (
    disk !== 0 ||
    centralDisk !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount === 0 ||
    entryCount > maxEntries ||
    entryCount === 0xffff ||
    centralOffset === 0xffffffff ||
    centralSize === 0xffffffff ||
    centralOffset + centralSize > endOffset
  ) {
    throw new Error("The project package uses an unsupported or invalid ZIP layout.");
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const entries = new Map<string, Uint8Array>();
  let cursor = centralOffset;
  let totalUncompressed = 0;

  for (let index = 0; index < entryCount; index++) {
    if (cursor + 46 > centralOffset + centralSize || view.getUint32(cursor, true) !== CENTRAL_FILE_HEADER) {
      throw new Error("The project package has a damaged central directory.");
    }

    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const diskStart = view.getUint16(cursor + 34, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const headerEnd = cursor + 46 + nameLength + extraLength + commentLength;
    if (
      headerEnd > centralOffset + centralSize ||
      diskStart !== 0 ||
      (flags & 0x0009) !== 0 ||
      (flags & ~0x0800) !== 0 ||
      method !== 0 ||
      compressedSize !== uncompressedSize ||
      compressedSize === 0xffffffff ||
      localOffset === 0xffffffff
    ) {
      throw new Error("The project package contains an unsupported or invalid ZIP entry.");
    }

    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    validateArchivePath(name);
    if (entries.has(name)) throw new Error("The project package contains duplicate file paths.");
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > maxUncompressedBytes) {
      throw new Error("The project package expands beyond the 256 MiB safety limit.");
    }

    if (localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== LOCAL_FILE_HEADER) {
      throw new Error("The project package contains a damaged file header.");
    }
    const localFlags = view.getUint16(localOffset + 6, true);
    const localMethod = view.getUint16(localOffset + 8, true);
    const localCrc = view.getUint32(localOffset + 14, true);
    const localCompressedSize = view.getUint32(localOffset + 18, true);
    const localUncompressedSize = view.getUint32(localOffset + 22, true);
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const localNameStart = localOffset + 30;
    const dataStart = localNameStart + localNameLength + localExtraLength;
    const dataEnd = dataStart + uncompressedSize;
    const localName = decoder.decode(bytes.subarray(localNameStart, localNameStart + localNameLength));

    if (
      localFlags !== flags ||
      localMethod !== method ||
      localCrc !== crc ||
      localCompressedSize !== compressedSize ||
      localUncompressedSize !== uncompressedSize ||
      localName !== name ||
      dataEnd > centralOffset
    ) {
      throw new Error("The project package contains inconsistent file metadata.");
    }

    const data = bytes.slice(dataStart, dataEnd);
    if (zipCrc32(data) !== crc) throw new Error(`The project package file "${name}" failed its CRC check.`);
    entries.set(name, data);
    cursor = headerEnd;
  }

  if (cursor !== centralOffset + centralSize) {
    throw new Error("The project package contains unexpected central-directory data.");
  }
  return entries;
}
