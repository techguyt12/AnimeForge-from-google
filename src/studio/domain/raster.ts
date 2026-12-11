export interface FloodFillResult {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  filledPixels: number;
  outRgba: Uint8ClampedArray;
}

export function scanlineFloodFill(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillRgba: [number, number, number, number],
  tolerance = 28
): FloodFillResult | null {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;

  const total = width * height;
  const startIdx = (sy * width + sx) * 4;
  const sr = sourceRgba[startIdx];
  const sg = sourceRgba[startIdx + 1];
  const sb = sourceRgba[startIdx + 2];
  const sa = sourceRgba[startIdx + 3];

  if (
    Math.abs(sr - fillRgba[0]) <= 2 &&
    Math.abs(sg - fillRgba[1]) <= 2 &&
    Math.abs(sb - fillRgba[2]) <= 2 &&
    Math.abs(sa - fillRgba[3]) <= 2
  ) {
    return null;
  }

  const visited = new Uint8Array(total);
  const matches = (pixelIndex: number): boolean => {
    const i = pixelIndex * 4;
    return (
      Math.abs(sourceRgba[i] - sr) <= tolerance &&
      Math.abs(sourceRgba[i + 1] - sg) <= tolerance &&
      Math.abs(sourceRgba[i + 2] - sb) <= tolerance &&
      Math.abs(sourceRgba[i + 3] - sa) <= tolerance
    );
  };

  if (!matches(sy * width + sx)) return null;

  const stack: number[] = [sx, sy];
  let minX = sx;
  let maxX = sx;
  let minY = sy;
  let maxY = sy;
  let filledPixels = 0;

  while (stack.length > 0) {
    const y = stack.pop()!;
    let x = stack.pop()!;
    let idx = y * width + x;
    if (visited[idx] || !matches(idx)) continue;

    while (x > 0 && !visited[y * width + (x - 1)] && matches(y * width + (x - 1))) {
      x--;
    }

    let spanAbove = false;
    let spanBelow = false;
    while (x < width) {
      idx = y * width + x;
      if (visited[idx] || !matches(idx)) break;
      visited[idx] = 1;
      filledPixels++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (y > 0) {
        const upIdx = (y - 1) * width + x;
        const upMatch = !visited[upIdx] && matches(upIdx);
        if (!spanAbove && upMatch) {
          stack.push(x, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatch) {
          spanAbove = false;
        }
      }
      if (y < height - 1) {
        const downIdx = (y + 1) * width + x;
        const downMatch = !visited[downIdx] && matches(downIdx);
        if (!spanBelow && downMatch) {
          stack.push(x, y + 1);
          spanBelow = true;
        } else if (spanBelow && !downMatch) {
          spanBelow = false;
        }
      }
      x++;
    }
  }

  if (filledPixels === 0) return null;

  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  const outRgba = new Uint8ClampedArray(boxW * boxH * 4);
  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      if (visited[py * width + px]) {
        const oi = ((py - minY) * boxW + (px - minX)) * 4;
        outRgba[oi] = fillRgba[0];
        outRgba[oi + 1] = fillRgba[1];
        outRgba[oi + 2] = fillRgba[2];
        outRgba[oi + 3] = fillRgba[3];
      }
    }
  }

  return { minX, minY, maxX, maxY, filledPixels, outRgba };
}

export interface MagicWandResult {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  pixelCount: number;
  cutoutRgba: Uint8ClampedArray;
  clearedSourceRgba: Uint8ClampedArray;
}

export function extractMagicWandRegion(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  tolerance = 28
): MagicWandResult | null {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;

  const total = width * height;
  const startIdx = (sy * width + sx) * 4;
  const sr = sourceRgba[startIdx];
  const sg = sourceRgba[startIdx + 1];
  const sb = sourceRgba[startIdx + 2];
  const sa = sourceRgba[startIdx + 3];

  const visited = new Uint8Array(total);
  const matches = (pixelIndex: number): boolean => {
    const i = pixelIndex * 4;
    return (
      Math.abs(sourceRgba[i] - sr) <= tolerance &&
      Math.abs(sourceRgba[i + 1] - sg) <= tolerance &&
      Math.abs(sourceRgba[i + 2] - sb) <= tolerance &&
      Math.abs(sourceRgba[i + 3] - sa) <= tolerance
    );
  };

  const stack: number[] = [sx, sy];
  let minX = sx;
  let maxX = sx;
  let minY = sy;
  let maxY = sy;
  let pixelCount = 0;

  while (stack.length > 0) {
    const y = stack.pop()!;
    let x = stack.pop()!;
    let idx = y * width + x;
    if (visited[idx] || !matches(idx)) continue;
    while (x > 0 && !visited[y * width + (x - 1)] && matches(y * width + (x - 1))) {
      x--;
    }
    let spanAbove = false;
    let spanBelow = false;
    while (x < width) {
      idx = y * width + x;
      if (visited[idx] || !matches(idx)) break;
      visited[idx] = 1;
      pixelCount++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (y > 0) {
        const upIdx = (y - 1) * width + x;
        const upMatch = !visited[upIdx] && matches(upIdx);
        if (!spanAbove && upMatch) {
          stack.push(x, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatch) {
          spanAbove = false;
        }
      }
      if (y < height - 1) {
        const downIdx = (y + 1) * width + x;
        const downMatch = !visited[downIdx] && matches(downIdx);
        if (!spanBelow && downMatch) {
          stack.push(x, y + 1);
          spanBelow = true;
        } else if (spanBelow && !downMatch) {
          spanBelow = false;
        }
      }
      x++;
    }
  }

  if (pixelCount === 0) return null;
  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  const cutoutRgba = new Uint8ClampedArray(boxW * boxH * 4);
  const clearedSourceRgba = new Uint8ClampedArray(sourceRgba);

  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const pIdx = py * width + px;
      if (!visited[pIdx]) continue;
      const si = pIdx * 4;
      const oi = ((py - minY) * boxW + (px - minX)) * 4;
      cutoutRgba[oi] = sourceRgba[si];
      cutoutRgba[oi + 1] = sourceRgba[si + 1];
      cutoutRgba[oi + 2] = sourceRgba[si + 2];
      cutoutRgba[oi + 3] = sourceRgba[si + 3];
      clearedSourceRgba[si + 3] = 0;
    }
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: boxW,
    height: boxH,
    pixelCount,
    cutoutRgba,
    clearedSourceRgba,
  };
}
