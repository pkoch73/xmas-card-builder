export const DPI = 300;
export const layouts = [
  { id: 'story', name: 'Year in pictures', rows: [[1.2, 0.8, 1], [0.8, 1.4, 0.8], [1.1, 0.9, 1]] },
  { id: 'six', name: 'Six favorites', rows: [[1.3, 0.7], [0.8, 1.2], [1.1, 0.9]] },
  { id: 'twelve', name: 'A dozen moments', rows: [[1, 1.3, 0.7, 1], [1.2, 0.8, 1.2, 0.8], [0.8, 1.2, 0.8, 1.2]] },
  { id: 'sixteen', name: 'Christmas mosaic', rows: [[1, 1, 1, 1.1, 1, 0.9], [1.1, 0.9, 1.1, 1, 1.9], [1.2, 1.2, 1.2, 1.2, 1.2]] },
];

export function printSize(width, height, bleed = 0) {
  if (![width, height, bleed].every(Number.isFinite) || width < 50 || width > 300 || height < 50 || height > 300 || bleed < 0 || bleed > 10) {
    throw new Error('Use width and height between 50 and 300 mm, and bleed between 0 and 10 mm.');
  }
  const pixels = { width: Math.round((width + 2 * bleed) / 25.4 * DPI), height: Math.round((height + 2 * bleed) / 25.4 * DPI) };
  return { ...pixels, bleedX: bleed / (width + 2 * bleed), bleedY: bleed / (height + 2 * bleed) };
}

// Round shared boundaries, not individual cell widths, to avoid export seams.
export function cellsFor(layout, width, height) {
  const cells = [];
  const rowHeights = layout.rowHeights ?? layout.rows.map(() => 1);
  const totalHeight = rowHeights.reduce((sum, weight) => sum + weight, 0);
  let usedHeight = 0;
  layout.rows.forEach((row, rowIndex) => {
    const top = Math.round(usedHeight / totalHeight * height);
    usedHeight += rowHeights[rowIndex];
    const bottom = Math.round(usedHeight / totalHeight * height);
    const total = row.reduce((sum, weight) => sum + weight, 0);
    let used = 0;
    row.forEach((weight) => {
      const left = Math.round(used / total * width);
      used += weight;
      const right = Math.round(used / total * width);
      cells.push({ x: left, y: top, width: right - left, height: bottom - top });
    });
  });
  return cells;
}

export function cropFor(imageWidth, imageHeight, cell, crop) {
  const scale = Math.max(cell.width / imageWidth, cell.height / imageHeight) * crop.zoom;
  const width = cell.width / scale;
  const height = cell.height / scale;
  return { x: (imageWidth - width) * crop.x, y: (imageHeight - height) * crop.y, width, height };
}

export async function drawPrintPhoto(context, file, cell, crop) {
  // Decode the original bytes: WebKit can draw a visible HTMLImageElement as transparent.
  const bitmap = await createImageBitmap(file);
  try {
    const source = cropFor(bitmap.width, bitmap.height, cell, crop);
    context.drawImage(bitmap, source.x, source.y, source.width, source.height, cell.x, cell.y, cell.width, cell.height);
  } finally {
    bitmap.close();
  }
}

export function resizeBoundary(weights, index, delta, bounds) {
  const total = weights[index] + weights[index + 1];
  const lower = Math.max(bounds[index][0], total - bounds[index + 1][1]);
  const upper = Math.min(bounds[index][1], total - bounds[index + 1][0]);
  const first = Math.min(upper, Math.max(lower, weights[index] + delta));
  const result = [...weights];
  result[index] = first;
  result[index + 1] = total - first;
  return result;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export async function withPrintDensity(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!signature.every((value, index) => bytes[index] === value)) throw new Error('The browser did not produce a PNG.');
  const density = new Uint8Array(21);
  const view = new DataView(density.buffer);
  view.setUint32(0, 9);
  density.set([112, 72, 89, 115], 4); // pHYs: pixels per metre, with a metre unit.
  view.setUint32(8, Math.round(DPI / 0.0254));
  view.setUint32(12, Math.round(DPI / 0.0254));
  density[16] = 1;
  view.setUint32(17, crc32(density.subarray(4, 17)));
  const parts = [bytes.subarray(0, 8)];
  let offset = 8;
  let inserted = false;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new Error('Incomplete PNG data.');
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
    const end = offset + length + 12;
    if (end > bytes.length) throw new Error('Incomplete PNG chunk.');
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (type !== 'pHYs') parts.push(bytes.subarray(offset, end));
    if (type === 'IHDR') {
      parts.push(density);
      inserted = true;
    }
    offset = end;
  }
  if (!inserted) throw new Error('PNG header is missing.');
  return new Blob(parts, { type: 'image/png' });
}
