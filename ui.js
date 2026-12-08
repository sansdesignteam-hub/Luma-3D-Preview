// Luma 3D preview, D-020: page UI on top of app.js. app.js keeps the renderer, cameras and the
// controls it builds; this module only listens to its events (luma:product, luma:state) and reshapes
// what is on the page: the product shelf, the turntable dial, the fill-line indicators, the facts.
import { PRODUCTS, BACKGROUNDS } from './products.js';
import { motion } from './motion.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const luma = window.__luma;
const root = document.documentElement;

const el = {
  bench: $('#stage-wrap'), stage: $('#stage'), shelf: $('#products'), title: $('#product-title'),
  facts: $('#facts'), presets: $('#presets'), camera: $('.camera'), face: $('.dial-face'),
  needle: $('.dial-needle'), read: $('#dial-read'), paneRef: $('#pane-ref'), refImg: $('#ref-img'),
};

// ------------------------------------------------------------------ colour
// The tint is the product's own colour. Thin marks (fill line, needle, wipe) need 3:1 on ivory, so
// the tint is walked toward Espresso Plum until it gets there; the hue stays the product's.
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = ([r, g, b]) => {
  const c = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
function markColour(tint) {
  const t = hex(tint);
  const ink = hex('#3D272B');
  const ivory = hex('#F8F1E7');
  for (let k = 0; k <= 1; k += 0.05) {
    const c = t.map((v, i) => Math.round(v + (ink[i] - v) * k));
    if (contrast(c, ivory) >= 3.2) return `rgb(${c.join(',')})`;
  }
  return '#3D272B';
}

// ------------------------------------------------------------------ shelf (built once by app.js)
function decorateShelf() {
  for (const b of $$('button', el.shelf)) {
    if (b.dataset.decorated) continue;
    const p = PRODUCTS.find((x) => x.id === b.dataset.product);
    const name = [...b.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (name) {
      const span = document.createElement('span');
      span.className = 'name';
      span.textContent = name.textContent;
      name.replaceWith(span);
    }
    if (p && !b.querySelector('.soon')) {
      const vol = document.createElement('span');
      vol.className = 'vol';
      vol.textContent = p.meta.split(' · ')[0];
      b.append(vol);
    }
    b.dataset.decorated = '1';
  }
  if (!$('.shelf-line', el.shelf)) {
    const line = document.createElement('span');
    line.className = 'shelf-line';
    line.setAttribute('aria-hidden', 'true');
    el.shelf.append(line);
  }
}

// ------------------------------------------------------------------ indicators on the fill line
function placeLine(container, line, current, animate) {
  if (!line) return;
  if (!current || !current.offsetWidth) { line.style.opacity = '0'; return; }
  line.style.opacity = '';
  const x = current.offsetLeft;
  const w = current.offsetWidth;
  motion.line(line, x, w, animate && container.classList.contains('is-measured'));
  container.classList.add('is-measured');
}
function placeLines(animate) {
  for (const seg of $$('.toolbar .seg')) {
    placeLine(seg, $('.seg-line', seg), $('button[aria-pressed="true"]', seg), animate);
  }
  placeLine(el.shelf, $('.shelf-line', el.shelf), $('button[aria-current="true"]', el.shelf), animate);
}

// ------------------------------------------------------------------ title and facts
function setTitle(text) {
  el.title.textContent = '';
  const mask = document.createElement('span');
  mask.className = 'title-mask';
  const line = document.createElement('span');
  line.className = 'title-line';
  line.textContent = text;
  mask.append(line);
  el.title.append(mask);
  return line;
}

function setFacts(p) {
  // product.meta reads "120 mL · LM-CL-120 · Rose Clay #C77E73": volume, code, colour
  const [volume, code, colour = ''] = p.meta.split(' · ');
  const m = colour.match(/^(.*?)\s*(#[0-9A-Fa-f]{6})$/);
  el.facts.textContent = '';
  const add = (k, build) => {
    const div = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    build(dd);
    div.append(dt, dd);
    el.facts.append(div);
  };
  add('Volume', (dd) => { dd.textContent = volume; });
  add('Code', (dd) => { dd.textContent = code; });
  add('Colour', (dd) => {
    const i = document.createElement('i');
    i.style.setProperty('--c', m ? m[2] : p.color);
    const small = document.createElement('small');
    small.textContent = m ? m[2] : '';
    dd.append(i, m ? m[1] : colour, small);
  });
}

// ------------------------------------------------------------------ the turntable dial
// Preset angle a puts the camera at (-sin a, cos a) seen from above with the front (0°) toward the
// viewer, so on the dial 0° is at the bottom, 90° on the left, 180° at the top.
function decorateDial(presets) {
  for (const b of $$('button[data-preset]', el.presets)) {
    const preset = presets.find((x) => x.id === b.dataset.preset);
    // D-022: a view of product and carton together has no reference camera; it says where it sits on the dial
    const onDial = preset && preset.group === 'Angles' && (preset.kind === 'side' || typeof preset.dial === 'number');
    if (onDial) {
      const angle = preset.dial ?? preset.angle;
      b.classList.add('on-dial');
      b.dataset.angle = String(angle);
      b.setAttribute('aria-label', preset.kind === 'side' ? `Angle ${angle}°` : `${preset.label}, ${angle}°`);
    }
  }
  layoutDial();
}
function layoutDial() {
  const face = el.face.getBoundingClientRect();
  const cam = el.camera.getBoundingClientRect();
  if (!face.width) return;
  const cx = face.left - cam.left + el.camera.scrollLeft + face.width / 2;
  const cy = face.top - cam.top + el.camera.scrollTop + face.height / 2;
  const ring = parseFloat(getComputedStyle(el.face.parentElement).getPropertyValue('--ring')) || 104;
  const btn = $('.on-dial', el.presets);
  const r = ring / 2 + (btn ? btn.offsetHeight / 2 : 13) - 2;
  for (const b of $$('.on-dial', el.presets)) {
    const a = (Number(b.dataset.angle) * Math.PI) / 180;
    b.style.left = `${cx - Math.sin(a) * r}px`;
    b.style.top = `${cy + Math.cos(a) * r}px`;
  }
}

let needleDeg = 0;
function cameraAngle() {
  const c = luma.camera.position;
  const t = luma.controls.target;
  const dx = c.x - t.x;
  const dy = c.y - t.y;
  const dz = c.z - t.z;
  const flat = Math.hypot(dx, dz);
  const a = ((-Math.atan2(dx, dz) * 180) / Math.PI + 360) % 360;
  const lift = Math.atan2(dy, flat) * 180 / Math.PI;
  return { a, lift };
}
function updateNeedle(animate = true) {
  const { a, lift } = cameraAngle();
  const next = needleDeg + ((((a - needleDeg) % 360) + 540) % 360) - 180;
  needleDeg = next;
  motion.needle(el.needle, next, animate);
  el.read.textContent = lift > 80 ? 'Top' : lift < -80 ? 'Bottom' : `${Math.round(a) % 360}°`;
}

// ------------------------------------------------------------------ state from app.js
let last = { product: null, mode: null, layout: null, preset: null, bg: null };
let first = true;

document.addEventListener('luma:product', (e) => {
  const p = e.detail.product;
  const prevTint = getComputedStyle(root).getPropertyValue('--tint').trim();
  root.style.setProperty('--tint', p.color);
  root.style.setProperty('--tint-ink', markColour(p.color));
  const line = setTitle(p.title);
  setFacts(p);
  decorateShelf();
  decorateDial(e.detail.presets);
  if (!first && last.product !== p.id) motion.productChange({ line, tint: p.color, prevTint });
  last.product = p.id;
});

document.addEventListener('luma:state', (e) => {
  const { state } = e.detail;
  el.bench.dataset.mode = state.mode;
  const bg = BACKGROUNDS.find((b) => b.id === state.bg[state.mode]);
  el.stage.dataset.ground = { espresso: 'dark', rose: 'mid' }[bg?.id] || 'light';
  const modeChanged = last.mode !== null && last.mode !== state.mode;
  const layoutChanged = last.layout !== null && last.layout !== state.layout;
  const presetChanged = last.preset !== null && last.preset !== state.preset.id;
  placeLines(!first);
  if (state.mode === 'compare' && (modeChanged || layoutChanged || presetChanged)) {
    motion.reference(el.paneRef, el.refImg, { fromSide: modeChanged });
  }
  last = { ...last, mode: state.mode, layout: state.layout, preset: state.preset.id, bg: bg?.id };
  updateNeedle(!first);
});

// A preset picked in Orbit view opens Compare at that preset (app.js sets the preset first).
// A preset without a reference picture (D-022, product + carton) only moves the camera.
el.presets.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-preset]');
  if (b && b.dataset.ref && luma.state.mode === 'view') luma.set({ mode: 'compare' });
});

luma.controls.addEventListener('change', () => updateNeedle(true));
new ResizeObserver(() => { layoutDial(); placeLines(false); }).observe(el.camera);
new ResizeObserver(() => placeLines(false)).observe(el.shelf);
document.fonts?.ready.then(() => placeLines(false));

// ------------------------------------------------------------------ start
// app.js has already built the first product's UI before this module ran, so replay it once.
{
  const { product: p, presets } = luma.current();
  root.style.setProperty('--tint', p.color);
  root.style.setProperty('--tint-ink', markColour(p.color));
  setTitle(p.title);
  setFacts(p);
  decorateShelf();
  decorateDial(presets);
  last.product = p.id;
  last.mode = luma.state.mode;
  last.layout = luma.state.layout;
  last.preset = luma.state.preset.id;
  el.bench.dataset.mode = luma.state.mode;
  placeLines(false);
  updateNeedle(false);
}
motion.init({ sheet: $('#sheet'), sheetIn: $('.sheet-in') });
luma.ready.then(() => { first = false; });
motion.enter().then(() => { first = false; });
