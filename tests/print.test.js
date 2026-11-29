import test from 'node:test';
import assert from 'node:assert/strict';
import { layouts, printSize, cellsFor, cropFor, drawPrintPhoto, resizeBoundary, withPrintDensity } from '../src/print.js';

test('print dimensions include bleed and reject incomplete/out-of-range input', () => {
  assert.deepEqual(printSize(150, 100), { width: 1772, height: 1181, bleedX: 0, bleedY: 0 });
  assert.equal(printSize(150, 100, 3).width, 1843);
  assert.equal(printSize(150, 100, 3).height, 1252);
  assert.equal(printSize(100, 150, 3).width, 1252);
  for (const args of [[NaN, 100], [150, Infinity], [49, 100], [301, 100], [100, 100, -1], [100, 100, 11]]) {
    assert.throws(() => printSize(...args), /between/);
  }
});

test('all layouts exactly cover odd-sized portrait and landscape exports without seams', () => {
  const resizedLayouts = layouts.map((layout) => ({
    ...layout,
    rows: layout.rows.map((row) => row.map((weight, index) => weight * (index % 2 ? 0.4 : 3))),
    rowHeights: [0.5, 2, 1.25],
  }));
  for (const layout of [...layouts, ...resizedLayouts]) {
    for (const [width, height] of [[1772, 1181], [1252, 1843]]) {
      const cells = cellsFor(layout, width, height);
      assert.equal(cells.reduce((sum, cell) => sum + cell.width * cell.height, 0), width * height);
      for (const top of new Set(cells.map((cell) => cell.y))) {
        const row = cells.filter((cell) => cell.y === top);
        assert.equal(row[0].x, 0);
        assert.equal(row.at(-1).x + row.at(-1).width, width);
        row.slice(1).forEach((cell, index) => assert.equal(cell.x, row[index].x + row[index].width));
      }
      assert.equal(cells.at(-1).y + cells.at(-1).height, height);
    }
  }
});

test('resizing a cell redistributes its row, and row height redistributes the card height', () => {
  const original = { rows: [[1, 1], [1, 1], [1, 1]] };
  const resized = { rows: [[3, 1], [1, 1], [1, 1]], rowHeights: [2, 1, 1] };
  const before = cellsFor(original, 1200, 800);
  const after = cellsFor(resized, 1200, 800);
  assert.equal(after[0].width, 900);
  assert.equal(after[1].width, 300);
  assert.equal(after[0].height, 400);
  assert.equal(after[2].height, 200);
  assert.equal(after[2].width, before[2].width);
  assert.equal(after[4].y, 600);
  assert.equal(after[5].y + after[5].height, 800);
});
test('crop fills each cell and stays within the source at every position and zoom', () => {
  for (const [width, height] of [[4000, 1000], [1000, 4000]]) {
    for (const zoom of [1, 1.5, 3]) {
      for (const position of [0, 0.5, 1]) {
        const cell = { width: 593, height: 394 };
        const crop = cropFor(width, height, cell, { x: position, y: position, zoom });
        assert.ok(crop.x >= 0 && crop.y >= 0);
        assert.ok(crop.x + crop.width <= width + 1e-8 && crop.y + crop.height <= height + 1e-8);
        assert.ok(Math.abs(crop.width / crop.height - cell.width / cell.height) < 1e-8);
      }
    }
  }
  assert.deepEqual(cropFor(1200, 600, { width: 200, height: 200 }, { zoom: 1, x: 1, y: 0.5 }), { x: 600, y: 0, width: 600, height: 600 });
});

test('divider dragging changes only adjacent cells and clamps both to resize limits', () => {
  const weights = [1.3, 0.7, 1];
  const bounds = weights.map((weight) => [weight * 0.4, weight * 3]);
  const changed = resizeBoundary(weights, 0, 0.3, bounds);
  assert.ok(Math.abs(changed[0] - 1.6) < 1e-8);
  assert.ok(Math.abs(changed[1] - 0.4) < 1e-8);
  assert.equal(changed[2], 1);
  assert.deepEqual(weights, [1.3, 0.7, 1]);
  for (const delta of [-100, 100]) {
    const result = resizeBoundary(weights, 0, delta, bounds);
    assert.ok(Math.abs(result[0] + result[1] - 2) < 1e-8);
    result.forEach((value, index) => {
      assert.ok(value >= bounds[index][0] - 1e-8 && value <= bounds[index][1] + 1e-8);
    });

  }
  assert.deepEqual(resizeBoundary([1, 1, 1], 1, 100, [[0.5, 2], [0.5, 2], [0.5, 2]]), [1, 1.5, 0.5]);
});

test('print rendering decodes original bytes, uses oriented bitmap dimensions and releases each bitmap', async (t) => {
  const file = new Blob(['local image']);
  let closed = 0;
  const bitmap = { width: 1200, height: 600, close: () => closed++ };
  const original = globalThis.createImageBitmap;
  t.after(() => {
    if (original) globalThis.createImageBitmap = original;
    else delete globalThis.createImageBitmap;
  });
  globalThis.createImageBitmap = async (input) => {
    assert.equal(input, file);
    return bitmap;
  };
  const cell = { x: 10, y: 20, width: 200, height: 200 };
  const crop = { zoom: 1, x: 1, y: 0.5 };
  let args;
  await drawPrintPhoto({ drawImage: (...values) => { args = values; } }, file, cell, crop);
  assert.deepEqual(args, [bitmap, 600, 0, 600, 600, 10, 20, 200, 200]);
  assert.equal(closed, 1);
  await assert.rejects(drawPrintPhoto({ drawImage: () => { throw new Error('Canvas failure'); } }, file, cell, crop), /Canvas failure/);
  assert.equal(closed, 2);
});

test('PNG export replaces existing density and leaves image data intact', async () => {
  const source = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=', 'base64');
  const output = Buffer.from(await (await withPrintDensity(new Blob([source]))).arrayBuffer());
  assert.equal(output.toString('ascii', 37, 41), 'pHYs');
  assert.equal(output.readUInt32BE(41), 11811);
  assert.equal(output.readUInt32BE(45), 11811);
  assert.equal(output[49], 1);
  assert.deepEqual(output.subarray(0, 33), source.subarray(0, 33));
  assert.deepEqual(output.subarray(54), source.subarray(33));
  const repeated = Buffer.from(await (await withPrintDensity(new Blob([output]))).arrayBuffer());
  assert.deepEqual(repeated, output);
  // CRC independently verified against the standard 300-DPI pHYs chunk.
  assert.equal(output.readUInt32BE(50), 0x78a53f76);
  await assert.rejects(withPrintDensity(new Blob(['not a png'])), /did not produce a PNG/);
  await assert.rejects(withPrintDensity(new Blob([source.subarray(0, 20)])), /Incomplete/);
});
