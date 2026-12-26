// Charts the page draws itself, as SVG or canvas. There is no image file to fetch, so once such a
// chart is still and fully on screen, the worker takes a screenshot and crops it to the chart.
import { createBadge } from './badge.js';
import { hashText, isPrivatePage } from './images.js';

const MIN_WIDTH = 220;
const MIN_HEIGHT = 130;
const TICK_MS = 400;
const STILL_MS = 800; // skips opening animations. Games and videos never hold still
const RETRY_MS = 10_000;
const MAX_CHECKS = 6; // per chart and page visit, so a chart that keeps changing cannot run up a bill
const MARKS = 'path, rect, circle, ellipse, line, polyline, polygon';
const SHAPE = ['d', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'x1', 'x2', 'y1', 'y2', 'points', 'transform', 'style', 'opacity', 'display', 'visibility'];

const known = new WeakSet();
const near = new Set();
const states = new Map();
const mouse = { x: -1, y: -1, moved: 0 };
let lastAction = 0;
let pausedUntil = 0;

export function watchDrawn(ask) {
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) near[isIntersecting ? 'add' : 'delete'](target);
  });
  addEventListener('pointermove', (e) => Object.assign(mouse, { x: e.clientX, y: e.clientY, moved: Date.now() }), { capture: true, passive: true });
  for (const type of ['pointerdown', 'keydown', 'wheel']) addEventListener(type, () => { lastAction = Date.now(); }, { capture: true, passive: true });

  setInterval(() => {
    if (document.hidden || isPrivatePage(location)) return;
    for (const el of document.querySelectorAll('svg, canvas, img')) {
      if (known.has(el) || (el.localName === 'img' && !isSvgFile(el)) || el.parentElement?.closest('svg')) continue;
      known.add(el);
      observer.observe(el);
    }
    for (const [el, state] of states) if (!el.isConnected) { state.badge?.remove(); state.badge = null; }
    const taken = [];
    for (const el of near) {
      if (!el.isConnected) { near.delete(el); continue; }
      // Some chart libraries stack several drawings in one place. The first one speaks for all.
      if (!isBig(el) || !mayBeChart(el) || taken.some((other) => overlaps(other, el))) continue;
      taken.push(el);
      if (!states.has(el)) states.set(el, takeOver(el, ask) ?? { checks: 0, since: Date.now() });
      const state = states.get(el);
      state.place = placeOf(el);
      step(el, state, ask);
    }
  }, TICK_MS);
}

/** Many chart tools swap in a whole new drawing on every update. It carries on where the old one left off. */
function takeOver(el, ask) {
  const place = placeOf(el);
  for (const [old, state] of states) {
    if (old.isConnected || !state.place || overlapOf(state.place, place) < 0.5) continue;
    states.delete(old);
    if (state.verdict) showBadge(el, blockOf(el), state, ask);
    return state;
  }
  return null;
}

function showBadge(el, block, state, ask) {
  state.badge = createBadge(el, block, () => ask({ type: 'openSettings' }));
  if (state.verdict) state.badge.show(state.verdict);
}

function step(el, state, ask) {
  state.badge?.keep();
  if (state.busy) return;
  const now = Date.now();
  const look = lookOf(el);
  if (look !== state.look) { state.look = look; state.since = now; return; }
  if (now - state.since < STILL_MS || look === state.checked) return;

  const box = el.getBoundingClientRect();
  const hovered = mouse.x >= box.left && mouse.x <= box.right && mouse.y >= box.top && mouse.y <= box.bottom;
  if (hovered && (state.checked || now - mouse.moved < 1500)) return; // a tooltip is not a new view
  if (state.badge) {
    // Only a new view the reader asked for is worth another check. Resizing and live updates are not.
    const resized = Math.abs(box.width - state.width) > 2 || Math.abs(box.height - state.height) > 2;
    if (resized || lastAction < state.at) { Object.assign(state, { checked: look, width: box.width, height: box.height }); return; }
    state.badge.remove(); // it described the previous view
    state.badge = state.verdict = null;
  }
  if (state.checks >= MAX_CHECKS || now < pausedUntil) return;
  const block = blockOf(el);
  if (inFullView(block)) check(el, block, state, ask).finally(() => {
    state.busy = false;
    if (!el.isConnected) state.checked = undefined; // replaced meanwhile: look at the new drawing
  });
}

async function check(el, block, state, ask) {
  state.busy = true;
  const { look } = state;
  const box = el.getBoundingClientRect();
  const spot = block.getBoundingClientRect();
  const postText = (block.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 1200);
  // A canvas that cannot be read gets a one-off name, so it never picks up another chart's result.
  const url = `drawn:${look || crypto.randomUUID()}`;
  const request = { url, postText, altText: (el.getAttribute('aria-label') ?? el.alt ?? '').slice(0, 500), live: true };

  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))); // the old badge is gone
  const shot = await ask({ type: 'capture', ...request, spot: { x: spot.x, y: spot.y, width: spot.width, height: spot.height }, pageWidth: innerWidth });
  if (!shot.value || shot.value.inactive) { pausedUntil = Date.now() + RETRY_MS; return; }
  const after = block.getBoundingClientRect();
  if (!shot.value.ok || Math.abs(after.x - spot.x) > 1 || Math.abs(after.y - spot.y) > 1 || lookOf(el) !== look) return; // moved meanwhile: try again

  Object.assign(state, { checked: look, width: box.width, height: box.height, at: Date.now() });
  state.checks++;
  const first = await ask({ type: 'triage', ...request });
  if (!first.value?.chart || !el.isConnected) return;
  showBadge(el, block, state, ask);
  const second = first.value.verdict ? { value: first.value.verdict } : await ask({ type: 'review', ...request });
  if (!el.isConnected) return;
  state.verdict = second.value ?? { level: 'unchecked', label: "Couldn't check", findings: [], fairReading: '', note: second.error };
  state.badge.show(state.verdict);
}

function isSvgFile(img) {
  return /^data:image\/svg|\.svg([?#]|$)/i.test(img.currentSrc || img.src);
}

function isBig(el) {
  const r = el.getBoundingClientRect();
  return r.width >= MIN_WIDTH && r.height >= MIN_HEIGHT;
}

/** Free check that throws out icons, logos and illustrations: a chart has shapes and number labels. */
function mayBeChart(el) {
  if (el.localName !== 'svg') return true;
  const labels = [...el.querySelectorAll('text, foreignObject')].map((t) => t.textContent.trim()).filter(Boolean);
  return labels.length >= 3 && labels.filter((t) => /\d/.test(t)).length >= 2 && el.querySelectorAll(MARKS).length >= 3;
}

const probe = new OffscreenCanvas(64, 64).getContext('2d', { willReadFrequently: true });

/** A short code for what the drawing shows now. Empty when the browser will not let us read it. */
function lookOf(el) {
  if (el.localName === 'img') return hashText(el.currentSrc || el.src);
  if (el.localName === 'svg') {
    const parts = [...el.querySelectorAll('text, foreignObject')].map((t) => t.textContent);
    for (const mark of [...el.querySelectorAll(`g, ${MARKS}`)].slice(0, 4000)) parts.push(SHAPE.map((name) => mark.getAttribute(name) ?? '').join());
    return hashText(parts.join('|'));
  }
  try {
    probe.clearRect(0, 0, 64, 64);
    probe.drawImage(el, 0, 0, 64, 64);
    const pixels = probe.getImageData(0, 0, 64, 64).data;
    return pixels.some(Boolean) ? hashText(pixels.join()) : '';
  } catch { return ''; }
}

/** The drawing plus the title, legend and caption around it, which are often separate elements. */
function blockOf(el) {
  const own = el.getBoundingClientRect();
  let block = el;
  for (let node = el.parentElement; node && !node.matches('body, main, [role="main"]'); node = node.parentElement) {
    const r = node.getBoundingClientRect();
    if (r.width < own.width - 2 || r.height < own.height - 2) continue; // wrappers with no size of their own
    if (r.height > own.height + 300 || r.height > innerHeight * 0.85 || r.width > own.width * 1.6 + 40) break;
    if ([...node.querySelectorAll('svg, canvas, img')].some((other) => other !== el && !el.contains(other) && isBig(other) && !overlaps(other, el))) break;
    block = node;
  }
  return block;
}

/** True when nothing cuts the block off or lies over it, such as a header or cookie banner. */
function inFullView(block) {
  const r = block.getBoundingClientRect();
  if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth || visualViewport.scale !== 1) return false;
  for (let i = 0; i < 36; i++) {
    const top = document.elementFromPoint(r.left + 3 + (r.width - 6) * (i % 6) / 5, r.top + 3 + (r.height - 6) * Math.floor(i / 6) / 5);
    if (!top || !(block.contains(top) || top.contains(block))) return false;
  }
  return true;
}

const overlaps = (one, two) => overlapOf(placeOf(one), placeOf(two)) > 0.5;

function placeOf(el) {
  const r = el.getBoundingClientRect();
  return { left: r.left + scrollX, right: r.right + scrollX, top: r.top + scrollY, bottom: r.bottom + scrollY, area: r.width * r.height };
}

/** Shared area, as a share of the smaller of the two. */
function overlapOf(a, b) {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? width * height / Math.min(a.area, b.area) : 0;
}
