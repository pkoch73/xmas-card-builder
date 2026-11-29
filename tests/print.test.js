import test from 'node:test';
import assert from 'node:assert/strict';
import { layouts, printSize, cellsFor, cropFor, withPrintDensity } from '../src/print.js';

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
  for (const layout of layouts) {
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
