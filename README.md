# Xmas Card Builder

**Live app:** [Open Xmas Card Builder](https://pkoch73.github.io/xmas-card-builder/)

A private, browser-based photo mosaic editor for printed postcards. Inspired by an
edge-to-edge landscape collage: three rows of varied rectangular photos, without
text or decorative borders. There are no accounts, uploads, or backend services.
The 16-photo Christmas mosaic follows the reference postcard's three-row
arrangement: six photos across the top, five in the middle (including a wider
landscape tile), and five along the bottom.

## Run locally

Requires Node.js 20.19+ or 22.12+ and npm.

```sh
npm install
npm run dev
```

Open the localhost URL printed by Vite (normally http://127.0.0.1:5173).

```sh
npm run build       # production files in dist/
npm run preview     # preview the production build
npm test            # print geometry and PNG density tests
npx playwright install chromium  # once, for browser tests
npm run test:browser              # builds and tests the real browser flow
```

Deploy `dist/` to any static web host. Serve over HTTP(S), not by opening
`index.html` directly. Runtime code uses no external fonts, analytics, APIs, or
photo services. Development tooling may communicate for hot reload.

## GitHub Pages

The included workflow tests/builds pull requests and deploys `dist/` after a push
to `main`. In the repository's **Settings → Pages**, select **GitHub Actions** as
the source. Merge the application branch into `main` to trigger deployment;
the workflow can also be run manually from **Actions → Deploy GitHub Pages**.

Vite emits relative asset URLs so the application works under the repository's
`/xmas-card-builder/` path as well as on a custom domain. The deployment job
reports the live site URL when it succeeds. Only application code is published;
visitors' uploaded photos stay in their browser.

## Make a postcard

1. Choose local JPEG, PNG or WebP photos. The editor fills empty tiles in upload
   order; additional photos remain available in the thumbnail library.
2. Choose a 6-, 9-, 12-, or 16-photo mosaic. Smaller layouts keep hidden tile
   assignments when you switch back. All uploaded originals remain in the library.
3. Select a tile to show tools and resize handles directly in the grid. Drag its
   dividers to change cell width or row height (neighboring cells share the space).
   Divider handles also support arrow keys. In **Crop** mode, drag the selected
   photo to reposition it, use the mouse wheel to zoom, or click the grid's
   **+ / −** buttons. **Reset crop** recenters it. In **Swap** mode, click a
   destination tile to exchange photos. You can also drag an unselected photo
   onto another tile to swap, or use **Move earlier/later** below the grid.
   Select a tile and click a library thumbnail to replace it; a photo can be reused.
4. Adjust zoom and horizontal/vertical crop position for the selected tile.
   **Reset crop** returns to a centered fill. **Clear tile** does not delete the
   original from the library. Use **Cell width** to expand/shrink the tile and
   **Row height** to expand/shrink its entire row, even for empty tiles. These
   percentages are size weights relative to the preset, not absolute dimensions:
   neighboring cells/rows redistribute the remaining space, keeping the card
   gap-free. Photos crop to fill the new shapes; review crops and resolution
   warnings after resizing. Size adjustments are retained separately for each
   layout when switching presets. **Reset layout sizes** restores the current
   layout's geometry without changing photos or crop adjustments.
5. Choose a size preset (150 × 100, A6 148 × 105, or 178 × 127 mm)
   or enter custom trim dimensions (50–300 mm per side),
   switch orientation, and optionally add 0–10 mm of bleed on each edge.
6. Fill every tile, review source-resolution warnings, and download the PNG.

Photos are decoded locally using browser image orientation handling. Work and
photos stay in memory, not local storage: **refreshing or closing the tab loses
the design**. Keep your original photos and download the finished postcard.
Large numbers of very large images can exhaust browser memory; use fewer photos
or a smaller print size if decoding/export fails. HEIC, SVG and animated formats
are not supported; convert them to a supported still-image format first.

## Print output and limitations

- Export dimensions are `round((trim mm + 2 × bleed mm) / 25.4 × 300)` on each
  axis. A 150 × 100 mm card without bleed is **1772 × 1181 pixels**;
  with 3 mm bleed it is **1843 × 1252 pixels**.
  The 178 × 127 mm preset exports **2102 × 1500 pixels** without bleed,
  or **2173 × 1571 pixels** with 3 mm bleed.
- PNG exports contain a `pHYs` density chunk with **11811 pixels per metre**
  on both axes (approximately 300 DPI; integer PNG density units necessarily
  round). Existing browser density metadata is replaced, not duplicated.
- 300-DPI output does not create detail absent from the source image. Warnings
  account for each tile's crop and zoom, and show effective source DPI. Export
  is still allowed with low-resolution photos, but the result may look soft.
- Bleed expands the entire mosaic beyond the trim size. The dashed guide marks
  where paper is cut, is preview-only, and is **not exported**. Content outside
  it is sacrificial. Keep important faces/content away from trim edges and
  allow for the printer's safe area; automatic face detection is not included.
- Output is an **RGB PNG**, not a CMYK PDF, JPEG or color-profiled press file.
  No crop marks, back/address design, printer color conversion or printer-specific
  templates are supplied. Browser/print color differences are possible.
- **Check the printing company's exact trim size, bleed, safe area, accepted file
  format, color space and resolution before ordering.** Some printers ignore PNG
  density metadata; explicitly choose the intended physical size in their uploader.
  The app cannot certify suitability for an unspecified printer.

Browser tests use generated test images only; no personal photos are bundled,
committed or uploaded.
