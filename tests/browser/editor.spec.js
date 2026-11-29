import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function uploadSamples(page, count = 6, width = 1800, height = 1200) {
  const base64 = await page.evaluate(({ width, height }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    for (const [index, color] of ['#ff0000', '#00ff00', '#0000ff'].entries()) {
      context.fillStyle = color;
      context.fillRect(index * width / 3, 0, width / 3, height);
    }
    return canvas.toDataURL('image/png').split(',')[1];
  }, { width, height });
  await page.locator('#photos').setInputFiles(Array.from({ length: count }, (_, index) => ({
    name: `sample-${index + 1}.png`, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64'),
  })));
  await expect(page.locator('#photo-count')).toHaveText(`${count} photos on this device`);
}

test('local uploads, layouts, rearrangement, cropping and actual 300-DPI PNG download', async ({ page }) => {
  const errors = [];
  const externalRequests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:4173') && !request.url().startsWith('blob:') && !request.url().startsWith('data:')) externalRequests.push(request.url());
  });
  await page.goto('/');
  await expect(page.locator('#export')).toBeDisabled();
  await uploadSamples(page);
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await expect(page.locator('.tile')).toHaveCount(6);
  await expect(page.locator('#export')).toBeEnabled();
  await page.locator('.tile').nth(0).dragTo(page.locator('.tile').nth(1));
  await expect(page.locator('.tile').nth(1)).toHaveAttribute('aria-label', 'Tile 2: sample-1.png');
  await page.getByRole('button', { name: 'Move later' }).click();
  await expect(page.locator('.tile').nth(2)).toHaveAttribute('aria-label', 'Tile 3: sample-1.png');
  await page.getByRole('button', { name: /9 photos/ }).click();
  await expect(page.locator('#export')).toBeDisabled();
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await page.locator('.tile').nth(0).click();
  await page.locator('#zoom').press('End');
  await page.locator('#position-x').press('Home');
  await page.locator('#position-y').press('End');
  await expect(page.locator('#zoom')).toHaveValue('3');
  await page.locator('#width').fill('150');
  await page.locator('#height').fill('100');
  await page.locator('#bleed').fill('3');
  await expect(page.locator('#export-summary')).toContainText('1,843 × 1,252 pixels');
  await expect(page.locator('.trim-guide')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('xmas-postcard-1843x1252-300dpi.png');
  const bytes = await readFile(await download.path());
  expect(bytes.readUInt32BE(16)).toBe(1843);
  expect(bytes.readUInt32BE(20)).toBe(1252);
  const chunks = [];
  for (let offset = 8; offset < bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    chunks.push({ type: bytes.toString('ascii', offset + 4, offset + 8), data: bytes.subarray(offset + 8, offset + 8 + length) });
    offset += length + 12;
  }
  const density = chunks.filter((chunk) => chunk.type === 'pHYs');
  expect(density).toHaveLength(1);
  expect(density[0].data.readUInt32BE(0)).toBe(11811);
  expect(density[0].data.readUInt32BE(4)).toBe(11811);
  expect(density[0].data[8]).toBe(1);
  const pixels = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [[399, 200], [0, 0], [1842, 1251]].map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data));
  }, bytes.toString('base64'));
  // Zoomed, left-aligned first tile must use the red source stripe, not centered green.
  expect(pixels[0]).toEqual([255, 0, 0, 255]);
  expect(pixels[1]).toEqual([255, 0, 0, 255]); // No selection/trim guide in exported corner.
  expect(pixels[2][3]).toBe(255);
  await expect(page.locator('#status')).toContainText('Downloaded 1843 × 1252');
  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('portrait/custom sizes, source detail warnings and invalid inputs', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await uploadSamples(page, 6, 60, 40);
  await expect(page.locator('#warnings')).toContainText('less than 300 DPI');
  await page.locator('#rotate').click();
  await expect(page.locator('#orientation-label')).toHaveText('PORTRAIT');
  await expect(page.locator('#export-summary')).toContainText('1,181 × 1,772 pixels');
  const preview = await page.locator('#postcard').boundingBox();
  expect(preview.width / preview.height).toBeCloseTo(1181 / 1772, 2);
  await page.locator('#width').fill('');
  await expect(page.locator('#export')).toBeDisabled();
  await expect(page.locator('#error')).toContainText('between 50 and 300');
  await page.locator('#width').fill('100');
  await page.locator('#bleed').fill('-1');
  await expect(page.locator('#export')).toBeDisabled();
  await page.locator('#bleed').fill('0');
  await expect(page.locator('#export')).toBeEnabled();
  await page.locator('.tile').nth(0).click();
  await page.locator('#remove-photo').click();
  await expect(page.locator('#export')).toBeDisabled();
  await page.getByRole('button', { name: 'Use sample-6.png in selected tile' }).click();
  await expect(page.locator('.tile').nth(0)).toHaveAttribute('aria-label', 'Tile 1: sample-6.png');
  await expect(page.locator('#export')).toBeEnabled();
  await page.locator('#zoom').press('ArrowRight');
  await page.locator('#reset-crop').click();
  await expect(page.locator('#zoom')).toHaveValue('1');
});

test('mobile editor remains within the viewport and reports unreadable uploads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('#photos').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await expect(page.locator('#error')).toContainText('could not be opened');
  await expect(page.locator('#export')).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: /12 photos/ }).click();
  await uploadSamples(page, 12, 60, 40);
  await expect(page.locator('.tile.filled')).toHaveCount(12);
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await page.getByRole('button', { name: /12 photos/ }).click();
  await expect(page.locator('.tile').nth(11)).toHaveAttribute('aria-label', 'Tile 12: sample-12.png');
});

test('16-photo reference mosaic preserves every tile and exports the complete design', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: /16 photos/ }).click();
  await uploadSamples(page, 16);
  await expect(page.locator('.tile.filled')).toHaveCount(16);
  await expect(page.locator('#export')).toBeEnabled();
  await page.locator('.tile').nth(15).click();
  await page.locator('#zoom').press('End');
  await page.locator('#position-x').press('Home');
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await page.getByRole('button', { name: /16 photos/ }).click();
  await expect(page.locator('.tile').nth(15)).toHaveAttribute('aria-label', 'Tile 16: sample-16.png');
  await page.locator('.tile').nth(15).click();
  await expect(page.locator('#zoom')).toHaveValue('3');
  await expect(page.locator('#position-x')).toHaveValue('0');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const bytes = await readFile(await (await downloadPromise).path());
  expect(bytes.readUInt32BE(16)).toBe(1772);
  expect(bytes.readUInt32BE(20)).toBe(1181);
  const lastTilePixel = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(1600, 1000, 1, 1).data);
  }, bytes.toString('base64'));
  expect(lastTilePixel).toEqual([255, 0, 0, 255]);
});

test('cell resizing changes preview and exported geometry and survives layout switches', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#cell-width')).toBeDisabled();
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await page.locator('.tile').nth(0).click();
  await expect(page.locator('#cell-width')).toBeEnabled();
  const before = await page.locator('.tile').nth(0).boundingBox();
  await page.locator('#cell-width').press('End');
  await page.locator('#row-height').press('End');
  const resized = await page.locator('.tile').nth(0).boundingBox();
  expect(resized.width).toBeGreaterThan(before.width);
  expect(resized.height).toBeGreaterThan(before.height);
  await uploadSamples(page);
  await page.locator('#zoom').press('End');
  await page.locator('#position-x').press('Home');
  await page.getByRole('button', { name: /16 photos/ }).click();
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await page.locator('.tile').nth(0).click();
  await expect(page.locator('#cell-width')).toHaveValue('3');
  await expect(page.locator('#row-height')).toHaveValue('2');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const bytes = await readFile(await (await downloadPromise).path());
  const pixel = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(1400, 450, 1, 1).data);
  }, bytes.toString('base64'));
  expect(pixel).toEqual([255, 0, 0, 255]);
  await page.locator('#cell-width').press('Home');
  const shrunk = await page.locator('.tile').nth(0).boundingBox();
  expect(shrunk.width).toBeLessThan(before.width);
  await page.locator('#reset-cell-sizes').click();
  await expect(page.locator('#cell-width')).toHaveValue('1');
  await expect(page.locator('#row-height')).toHaveValue('1');
  await expect(page.locator('#zoom')).toHaveValue('3');
});

test('on-grid mouse controls resize, pan, zoom and swap without the adjustment panel', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await uploadSamples(page);
  await page.locator('.tile').nth(0).click();
  await expect(page.locator('#grid-hint')).toContainText('Drag the selected photo');
  const before = await page.locator('.tile').nth(0).boundingBox();
  const divider = await page.getByRole('button', { name: 'Resize column divider 1 in row 1', exact: true }).boundingBox();
  await page.mouse.move(divider.x + divider.width / 2, divider.y + divider.height / 2);
  await page.mouse.down();
  await page.mouse.move(divider.x + divider.width / 2 + 30, divider.y + divider.height / 2, { steps: 6 });
  await page.mouse.up();
  const resized = await page.locator('.tile').nth(0).boundingBox();
  expect(resized.width).toBeGreaterThan(before.width + 20);
  const rowDivider = await page.getByRole('button', { name: 'Resize row divider 1', exact: true }).boundingBox();
  await page.mouse.move(rowDivider.x + rowDivider.width / 2, rowDivider.y + rowDivider.height / 2);
  await page.mouse.down();
  await page.mouse.move(rowDivider.x + rowDivider.width / 2, rowDivider.y + rowDivider.height / 2 + 20, { steps: 4 });
  await page.mouse.up();
  expect((await page.locator('.tile').nth(0).boundingBox()).height).toBeGreaterThan(before.height + 10);
  await page.getByRole('button', { name: 'Zoom in selected photo', exact: true }).click();
  await expect(page.locator('#zoom')).toHaveValue('1.1');
  const tile = await page.locator('.tile').nth(0).boundingBox();
  await page.mouse.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
  await page.mouse.wheel(0, -80);
  await expect.poll(async () => Number(await page.locator('#zoom').inputValue())).toBeCloseTo(1.2);
  await page.mouse.down();
  await page.mouse.move(tile.x + tile.width / 2 + 30, tile.y + tile.height / 2 + 10, { steps: 6 });
  await page.mouse.up();
  expect(Number(await page.locator('#position-x').inputValue())).toBeLessThan(0.5);
  await page.getByRole('button', { name: 'Choose another tile to swap photos', exact: true }).click();
  await page.locator('.tile').nth(1).click();
  await expect(page.locator('.tile').nth(1)).toHaveAttribute('aria-label', 'Tile 2: sample-1.png');
  await page.getByRole('button', { name: 'Reset selected photo crop', exact: true }).click();
  await expect(page.locator('#zoom')).toHaveValue('1');
  await expect(page.locator('#position-x')).toHaveValue('0.5');
});

test('178 × 127 mm preset exports at print resolution with orientation and bleed support', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await uploadSamples(page);
  await page.locator('#size-preset').selectOption('178,127');
  await expect(page.locator('#width')).toHaveValue('178');
  await expect(page.locator('#height')).toHaveValue('127');
  await expect(page.locator('#export-summary')).toContainText('2,102 × 1,500 pixels');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const bytes = await readFile(await (await downloadPromise).path());
  expect(bytes.readUInt32BE(16)).toBe(2102);
  expect(bytes.readUInt32BE(20)).toBe(1500);
  await page.locator('#bleed').fill('3');
  await expect(page.locator('#export-summary')).toContainText('2,173 × 1,571 pixels');
  await page.locator('#rotate').click();
  await expect(page.locator('#width')).toHaveValue('127');
  await expect(page.locator('#height')).toHaveValue('178');
  await expect(page.locator('#export-summary')).toContainText('1,571 × 2,173 pixels');
});

test('export includes every photo when HTML image canvas drawing is unavailable', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /16 photos/ }).click();
  await uploadSamples(page, 16);
  await page.locator('#size-preset').selectOption('178,127');
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      if (source instanceof HTMLImageElement) return;
      return draw.call(this, source, ...args);
    };
  });
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const bytes = await readFile(await (await downloadPromise).path());
  const centers = await page.evaluate(async (base64) => {
    const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const card = document.getElementById('postcard').getBoundingClientRect();
    return [...document.querySelectorAll('.tile')].map((tile) => {
      const rect = tile.getBoundingClientRect();
      const x = Math.floor((rect.x - card.x + rect.width / 2) / card.width * canvas.width);
      const y = Math.floor((rect.y - card.y + rect.height / 2) / card.height * canvas.height);
      return Array.from(context.getImageData(x, y, 1, 1).data);
    });
  }, bytes.toString('base64'));
  expect(centers).toHaveLength(16);
  for (const center of centers) expect(center).toEqual([0, 255, 0, 255]);
  await expect(page.locator('#error')).toBeEmpty();
});

test('export decode failure reports the tile and does not download a partial postcard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^6 photos/ }).click();
  await uploadSamples(page);
  await page.evaluate(() => {
    window.createImageBitmap = async () => { throw new Error('Image decode failed'); };
  });
  const downloads = [];
  page.on('download', (download) => downloads.push(download));
  await page.locator('#export').click();
  await expect(page.locator('#error')).toContainText('Tile 1 (sample-1.png) could not be rendered: Image decode failed');
  await expect(page.locator('#export')).toBeEnabled();
  expect(downloads).toHaveLength(0);
});
