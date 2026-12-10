// Lightweight, zero-dependency Animated GIF89a encoder with LZW compression.

export interface GifFrameInput {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  delayCs: number; // Delay in 1/100ths of a second (centiseconds)
}

function writeU16(out: number[], val: number): void {
  out.push(val & 0xff, (val >> 8) & 0xff);
}

// Build a fixed 256-color global palette: 6x6x6 RGB cube (216 colors) + 40 grayscale ramp entries.
function buildStandardPalette(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        pal[idx++] = Math.round((r * 255) / 5);
        pal[idx++] = Math.round((g * 255) / 5);
        pal[idx++] = Math.round((b * 255) / 5);
      }
    }
  }
  for (let i = 0; i < 40; i++) {
    const v = Math.round((i * 255) / 39);
    pal[idx++] = v;
    pal[idx++] = v;
    pal[idx++] = v;
  }
  return pal;
}

const STANDARD_PALETTE = buildStandardPalette();

function mapRgbaToIndices(rgba: Uint8ClampedArray, pixelCount: number): Uint8Array {
  const indices = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    const a = rgba[o + 3];
    const r = a < 128 ? 255 : rgba[o];
    const g = a < 128 ? 255 : rgba[o + 1];
    const b = a < 128 ? 255 : rgba[o + 2];

    // Check near-neutral gray to use the smooth 40-step gray ramp (indices 216..255)
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    if (maxC - minC <= 10) {
      const lum = Math.round((r * 0.299 + g * 0.587 + b * 0.114));
      indices[i] = 216 + Math.min(39, Math.max(0, Math.round((lum * 39) / 255)));
    } else {
      const ri = Math.min(5, Math.max(0, Math.round((r * 5) / 255)));
      const gi = Math.min(5, Math.max(0, Math.round((g * 5) / 255)));
      const bi = Math.min(5, Math.max(0, Math.round((b * 5) / 255)));
      indices[i] = ri * 36 + gi * 6 + bi;
    }
  }
  return indices;
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;

  // Hash table for (prefix << 8) | suffix -> code
  const tableSize = 5003;
  const keys = new Int32Array(tableSize);
  const vals = new Int16Array(tableSize);
  keys.fill(-1);

  const resetTable = () => {
    keys.fill(-1);
    codeSize = minCodeSize + 1;
    nextCode = endCode + 1;
  };

  const outBytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emitCode = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      outBytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  emitCode(clearCode);
  let prefix = indices.length ? indices[0] : 0;

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const combo = (prefix << 8) | k;
    let h = ((combo * 2654435761) >>> 0) % tableSize;
    let found = -1;
    while (keys[h] !== -1) {
      if (keys[h] === combo) {
        found = vals[h];
        break;
      }
      h = (h + 1) % tableSize;
    }
    if (found !== -1) {
      prefix = found;
    } else {
      emitCode(prefix);
      if (nextCode < 4096) {
        keys[h] = combo;
        vals[h] = nextCode++;
        if (nextCode > 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      } else {
        emitCode(clearCode);
        resetTable();
      }
      prefix = k;
    }
  }

  if (indices.length) {
    emitCode(prefix);
  }
  emitCode(endCode);
  if (bitCount > 0) {
    outBytes.push(bitBuf & 0xff);
  }

  return new Uint8Array(outBytes);
}

export function encodeAnimatedGif(frames: GifFrameInput[], loopCount = 0): Uint8Array {
  if (!frames.length) {
    throw new Error("At least one frame is required to encode GIF");
  }
  const width = Math.max(1, Math.round(frames[0].width));
  const height = Math.max(1, Math.round(frames[0].height));
  const out: number[] = [];

  // Header: GIF89a
  out.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);

  // Logical Screen Descriptor
  writeU16(out, width);
  writeU16(out, height);
  // Global Color Table Flag (1), Color Resolution (7 -> 8-bit), Sort (0), Size of GCT (7 -> 256 colors)
  out.push(0xf7, 0x00, 0x00);

  // Global Color Table (256 * 3 bytes)
  for (let i = 0; i < STANDARD_PALETTE.length; i++) {
    out.push(STANDARD_PALETTE[i]);
  }

  // Netscape 2.0 Application Extension for looping
  if (frames.length > 1) {
    out.push(0x21, 0xff, 0x0b);
    const appId = "NETSCAPE2.0";
    for (let i = 0; i < appId.length; i++) out.push(appId.charCodeAt(i));
    out.push(0x03, 0x01);
    writeU16(out, Math.max(0, Math.min(65535, loopCount)));
    out.push(0x00);
  }

  const pixelCount = width * height;
  for (const frame of frames) {
    const delayCs = Math.max(2, Math.min(65535, Math.round(frame.delayCs || 8)));
    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04, 0x04); // dispose = 1 (do not dispose)
    writeU16(out, delayCs);
    out.push(0x00, 0x00);

    // Image Descriptor
    out.push(0x2c);
    writeU16(out, 0);
    writeU16(out, 0);
    writeU16(out, width);
    writeU16(out, height);
    out.push(0x00); // No local color table

    const indices = mapRgbaToIndices(frame.rgba, pixelCount);
    const lzwData = lzwEncode(indices, 8);
    out.push(0x08); // LZW minimum code size

    // Split into sub-blocks of max 255 bytes
    for (let offset = 0; offset < lzwData.length; offset += 255) {
      const len = Math.min(255, lzwData.length - offset);
      out.push(len);
      for (let j = 0; j < len; j++) {
        out.push(lzwData[offset + j]);
      }
    }
    out.push(0x00); // Block terminator
  }

  // GIF Trailer
  out.push(0x3b);
  return new Uint8Array(out);
}
