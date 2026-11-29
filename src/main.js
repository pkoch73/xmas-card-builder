import './style.css';
import { DPI, layouts, printSize, cellsFor, cropFor, withPrintDensity } from './print.js';

const $ = (id) => document.getElementById(id);
const freshCrop = () => ({ zoom: 1, x: 0.5, y: 0.5 });
const state = { layout: layouts[0], library: [], slots: Array(9).fill(null), selected: null, size: null, busy: false, uploading: false };
let dragIndex = null;

function showError(message) {
  $('error').textContent = message;
}

function syncControls() {
  const slot = state.slots[state.selected];
  const disabled = !slot;
  for (const id of ['zoom', 'position-x', 'position-y', 'reset-crop', 'remove-photo']) $(id).disabled = disabled;
  $('zoom').value = slot?.crop.zoom ?? 1;
  $('position-x').value = slot?.crop.x ?? 0.5;
  $('position-y').value = slot?.crop.y ?? 0.5;
  $('move-back').disabled = state.selected === null || state.selected === 0;
  $('move-forward').disabled = state.selected === null || state.selected === state.slots.length - 1;
  $('selection-title').textContent = state.selected === null ? 'Make it yours' : `Tile ${state.selected + 1}${slot ? ` · ${slot.photo.name}` : ' · empty'}`;
}

function renderLibrary() {
  $('photo-count').textContent = `${state.library.length} photo${state.library.length === 1 ? '' : 's'} on this device`;
  $('photo-library').replaceChildren(...state.library.map((photo) => {
    const button = document.createElement('button');
    button.className = 'library-photo';
    button.title = `Use ${photo.name} in selected tile`;
    button.setAttribute('aria-label', button.title);
    const image = document.createElement('img');
    image.src = photo.url;
    image.alt = photo.name;
    button.append(image);
    button.onclick = () => {
      const index = state.selected ?? state.slots.findIndex((slot) => !slot);
      if (index < 0) { showError('Select a tile first to replace its photo.'); return; }
      state.slots[index] = { photo, crop: freshCrop() };
      state.selected = index;
      showError('');
      render();
    };
    return button;
  }));
}

function swap(from, to) {
  [state.slots[from], state.slots[to]] = [state.slots[to], state.slots[from]];
  state.selected = to;
  render();
}

function render() {
  let size;
  try {
    size = printSize($('width').valueAsNumber, $('height').valueAsNumber, $('bleed').valueAsNumber);
    state.size = size;
    $('width').removeAttribute('aria-invalid');
    $('height').removeAttribute('aria-invalid');
    $('bleed').removeAttribute('aria-invalid');
    showError('');
  } catch (error) {
    state.size = null;
    $('export').disabled = true;
    $('print-summary').textContent = 'Invalid print size';
    $('export-summary').textContent = 'Correct the print dimensions before exporting.';
    showError(error.message);
    for (const id of ['width', 'height', 'bleed']) $(id).setAttribute('aria-invalid', String(!$(id).validity.valid || !Number.isFinite($(id).valueAsNumber)));
    return;
  }
  const cells = cellsFor(state.layout, size.width, size.height);
  const postcard = $('postcard');
  postcard.style.aspectRatio = `${size.width} / ${size.height}`;
  postcard.style.maxWidth = `${600 * size.width / size.height}px`;
  postcard.replaceChildren(...cells.map((cell, index) => {
    const slot = state.slots[index];
    const tile = document.createElement('button');
    tile.className = `tile${slot ? ' filled' : ''}${state.selected === index ? ' selected' : ''}`;
    tile.dataset.index = index;
    tile.style.cssText = `left:${cell.x / size.width * 100}%;top:${cell.y / size.height * 100}%;width:${cell.width / size.width * 100}%;height:${cell.height / size.height * 100}%`;
    tile.setAttribute('aria-label', `Tile ${index + 1}: ${slot ? slot.photo.name : 'add a photo'}`);
    tile.setAttribute('aria-pressed', String(state.selected === index));
    if (slot) {
      const crop = cropFor(slot.photo.image.naturalWidth, slot.photo.image.naturalHeight, cell, slot.crop);
      const image = document.createElement('img');
      image.src = slot.photo.url;
      image.alt = '';
      image.draggable = false;
      image.style.cssText = `width:${slot.photo.image.naturalWidth / crop.width * 100}%;height:${slot.photo.image.naturalHeight / crop.height * 100}%;left:${-crop.x / crop.width * 100}%;top:${-crop.y / crop.height * 100}%`;
      tile.append(image);
      tile.draggable = true;
    } else {
      const placeholder = document.createElement('span');
      placeholder.className = 'placeholder';
      placeholder.textContent = `+  Photo ${index + 1}`;
      tile.append(placeholder);
    }
    tile.onclick = () => { state.selected = index; render(); if (!slot && !state.library.length) $('photos').click(); };
    tile.ondragstart = (event) => { dragIndex = index; event.dataTransfer.setData('text/plain', String(index)); event.dataTransfer.effectAllowed = 'move'; };
    tile.ondragover = (event) => { if (dragIndex !== null) event.preventDefault(); };
    tile.ondrop = (event) => { event.preventDefault(); if (dragIndex !== null) swap(dragIndex, index); dragIndex = null; };
    tile.ondragend = () => { dragIndex = null; };
    return tile;
  }));
  if ($('bleed').valueAsNumber > 0) {
    const guide = document.createElement('div');
    guide.className = 'trim-guide';
    guide.style.cssText = `left:${size.bleedX * 100}%;right:${size.bleedX * 100}%;top:${size.bleedY * 100}%;bottom:${size.bleedY * 100}%`;
    postcard.append(guide);
  }
  $('orientation-label').textContent = size.width >= size.height ? 'LANDSCAPE' : 'PORTRAIT';
  $('print-summary').textContent = `${$('width').value} × ${$('height').value} mm${$('bleed').valueAsNumber ? ' + bleed (dashed trim guide)' : ' trim size'}`;
  $('export-summary').textContent = `${size.width.toLocaleString()} × ${size.height.toLocaleString()} pixels · 300 DPI${$('bleed').valueAsNumber ? ' · includes bleed' : ''}`;
  const empty = state.slots.filter((slot) => !slot).length;
  const lowResolution = [];
  state.slots.forEach((slot, index) => {
    if (!slot) return;
    const crop = cropFor(slot.photo.image.naturalWidth, slot.photo.image.naturalHeight, cells[index], slot.crop);
    const effective = Math.floor(Math.min(crop.width / cells[index].width, crop.height / cells[index].height) * DPI);
    if (effective < DPI) lowResolution.push(`tile ${index + 1} (${effective} DPI)`);
  });
  $('warnings').replaceChildren();
  for (const message of [
    empty ? `Add photos to ${empty} empty tile${empty === 1 ? '' : 's'} before downloading. Choose a smaller layout if you have fewer photos.` : '',
    lowResolution.length ? `Some crops have less than 300 DPI of source detail: ${lowResolution.join(', ')}. Exporting will enlarge them; use higher-resolution photos or a smaller card for sharper print.` : '',
  ].filter(Boolean)) {
    const paragraph = document.createElement('p');
    paragraph.textContent = message;
    $('warnings').append(paragraph);
  }
  $('export').disabled = !!empty || state.busy || state.uploading;
  syncControls();
}

for (const layout of layouts) {
  const button = document.createElement('button');
  button.className = 'layout-option';
  const count = layout.rows.flat().length;
  button.innerHTML = `<span class="layout-icon" aria-hidden="true">${layout.rows.map((row) => `<span style="grid-template-columns:${row.map((weight) => `${weight}fr`).join(' ')}">${row.map(() => '<i></i>').join('')}</span>`).join('')}</span><strong>${count} photos</strong><small>${layout.name}</small>`;
  button.setAttribute('aria-pressed', String(layout === state.layout));
  button.onclick = () => {
    const allSlots = [...state.slots, ...(state.overflow ?? [])];
    state.slots = Array.from({ length: count }, (_, index) => allSlots[index] ?? null);
    state.overflow = allSlots.slice(count);
    state.layout = layout;
    state.selected = null;
    for (const option of $('layouts').children) option.setAttribute('aria-pressed', String(option === button));
    render();
  };
  $('layouts').append(button);
}

$('choose-photos').onclick = () => $('photos').click();
$('photos').onchange = async (event) => {
  const files = [...event.target.files];
  state.uploading = true;
  $('photos').disabled = true;
  $('choose-photos').disabled = true;
  render();
  $('status').textContent = 'Opening your photos locally…';
  const failures = [];
  try {
    for (const file of files) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { failures.push(`${file.name}: use JPEG, PNG or WebP.`); continue; }
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        const photo = { name: file.name, url, image };
        state.library.push(photo);
        const empty = state.slots.findIndex((slot) => !slot);
        if (empty !== -1) state.slots[empty] = { photo, crop: freshCrop() };
      } catch {
        URL.revokeObjectURL(url);
        failures.push(`${file.name}: this image could not be opened.`);
      }
    }
  } finally {
    state.uploading = false;
    $('photos').disabled = false;
    $('choose-photos').disabled = false;
    event.target.value = '';
    renderLibrary();
    render();
    showError(failures.join(' '));
    $('status').textContent = `${state.library.length} photos ready. Choose a tile to fine-tune your collage.`;
  }
};

for (const id of ['width', 'height', 'bleed']) $(id).oninput = () => {
  $('size-preset').value = 'custom';
  render();
};
$('size-preset').onchange = () => {
  if ($('size-preset').value === 'custom') return;
  const [width, height] = $('size-preset').value.split(',');
  $('width').value = width;
  $('height').value = height;
  render();
};
$('rotate').onclick = () => {
  const width = $('width').value;
  $('width').value = $('height').value;
  $('height').value = width;
  $('size-preset').value = 'custom';
  render();
};
for (const [id, key] of [['zoom', 'zoom'], ['position-x', 'x'], ['position-y', 'y']]) $(id).oninput = () => {
  const slot = state.slots[state.selected];
  if (slot) { slot.crop[key] = $(id).valueAsNumber; render(); }
};
$('reset-crop').onclick = () => { state.slots[state.selected].crop = freshCrop(); render(); };
$('move-back').onclick = () => swap(state.selected, state.selected - 1);
$('move-forward').onclick = () => swap(state.selected, state.selected + 1);
$('remove-photo').onclick = () => { state.slots[state.selected] = null; render(); };

$('export').onclick = async () => {
  if (!state.size || state.busy || state.slots.some((slot) => !slot)) return;
  state.busy = true;
  $('export').textContent = 'Preparing PNG…';
  render();
  $('status').textContent = 'Rendering your full-resolution postcard…';
  // Snapshot the design so edits during asynchronous encoding do not change this download.
  const size = { ...state.size };
  const slots = state.slots.map((slot) => ({ photo: slot.photo, crop: { ...slot.crop } }));
  const cells = cellsFor(state.layout, size.width, size.height);
  const canvas = document.createElement('canvas');
  try {
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not allocate the print canvas. Try a smaller card.');
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, size.height);
    slots.forEach((slot, index) => {
      const cell = cells[index];
      const crop = cropFor(slot.photo.image.naturalWidth, slot.photo.image.naturalHeight, cell, slot.crop);
      context.drawImage(slot.photo.image, crop.x, crop.y, crop.width, crop.height, cell.x, cell.y, cell.width, cell.height);
    });
    const blob = await new Promise((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error('PNG encoding failed. Try a smaller card.')), 'image/png'));
    const printBlob = await withPrintDensity(blob);
    const url = URL.createObjectURL(printBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `xmas-postcard-${size.width}x${size.height}-300dpi.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    $('status').textContent = `Downloaded ${size.width} × ${size.height} pixel PNG with 300-DPI density metadata. Check your printer's requirements before ordering.`;
  } catch (error) {
    $('status').textContent = '';
    showError(`Export failed: ${error.message}`);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    state.busy = false;
    $('export').textContent = 'Download print PNG ↓';
    // Preserve an export error: render clears size-validation messages.
    const error = $('error').textContent;
    render();
    if (error) showError(error);
  }
};

render();
