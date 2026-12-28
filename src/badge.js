// The badge on the image and the details panel. Both live in shadow roots so the
// site's styles and ours cannot affect each other.

// Color only ever means a verdict. Everything else is ink on white.
const LOOK = {
  checking: { color: '#6a6e76', title: 'Checking this chart' },
  ok: { icon: 'M3 7.4l2.8 2.8L11 4.4', color: '#1f7a45', title: 'No presentation problems found' },
  caution: { icon: 'M7 2.6v5.2M7 10v1.6', color: '#b25e09', title: 'Read with care' },
  misleading: { icon: 'M3.6 3.6l6.8 6.8M10.4 3.6l-6.8 6.8', color: '#c4301c', title: 'Likely to mislead' },
  unreadable: { icon: 'M4.7 5a2.3 2.3 0 1 1 3.4 2C7.3 7.45 7 7.8 7 8.7M7 10.4v1.5', color: '#6a6e76', title: 'Could not read this chart' },
  unchecked: { icon: 'M3 7h8', color: '#6a6e76', title: 'Not checked' },
};
const CROSS = 'M3 3l8 8M11 3l-8 8';

const FONT = '"Segoe UI Variable Text", system-ui, sans-serif';
const MARK_CSS = `
  .mark { flex: none; display: grid; place-items: center; background: var(--c); }
  svg { display: block; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.9; }
  .mark svg { color: #fff; }`;

const BADGE_CSS = `
  :host { all: initial; position: absolute; z-index: 3; }
  button { font: 600 12.5px/1 ${FONT}; display: flex; align-items: center; height: 26px; padding: 0; overflow: hidden;
    color: #17181a; background: #fff; border: 0; border-radius: 5px; cursor: pointer; white-space: nowrap;
    box-shadow: 0 0 0 1px rgb(0 0 0 / .16), 0 1px 3px rgb(0 0 0 / .18); }
  button:hover { box-shadow: 0 0 0 1px rgb(0 0 0 / .4), 0 1px 3px rgb(0 0 0 / .18); }
  button:focus-visible { outline: 2px solid #17181a; outline-offset: 2px; box-shadow: 0 0 0 5px #fff; }
  ${MARK_CSS}
  .mark { width: 26px; height: 26px; }
  .label { padding: 0 10px 1px 9px; }
  /* A sound chart gets a tick and no more. The words appear when someone points at it. */
  :host([data-level=checking]) .label, :host([data-level=ok]) button:not(:hover, :focus-visible) .label { display: none; }
  :host([data-level=checking]) button { cursor: default; }
  :host([data-level=checking]) .mark { background: none; }
  :host([data-level=checking]) svg { color: var(--c); stroke-width: 2.4; }
  path { transform-origin: 50% 100%; animation: grow .9s ease-in-out infinite alternate; }
  path:nth-child(2) { animation-delay: -.6s; }
  path:nth-child(3) { animation-delay: -.3s; }
  path:only-child { animation: none; }
  @keyframes grow { from { transform: scaleY(.35); } }
  @media (prefers-reduced-motion: reduce) { path { animation: none; } }`;

const PANEL_CSS = `
  :host { all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;
    --page: #fff; --ink: #17181a; --muted: #5f636a; --line: #e3e4e7; --ring: rgb(0 0 0 / .14); }
  @media (prefers-color-scheme: dark) { :host { --page: #1b1c1f; --ink: #ededee; --muted: #a3a6ad; --line: #303237; --ring: rgb(255 255 255 / .16); } }
  section { pointer-events: auto; position: absolute; box-sizing: border-box; width: min(360px, calc(100vw - 24px)); max-height: min(520px, calc(100vh - 24px));
    overflow: auto; font: 13.5px/1.5 ${FONT}; color: var(--ink); background: var(--page); border-radius: 8px;
    box-shadow: 0 0 0 1px var(--ring), 0 8px 24px rgb(0 0 0 / .18); overflow-wrap: anywhere; }
  header { position: sticky; top: 0; display: flex; align-items: center; gap: 10px; padding: 12px 10px 12px 16px; background: var(--page); border-bottom: 1px solid var(--line); }
  ${MARK_CSS}
  .mark { width: 22px; height: 22px; border-radius: 4px; }
  h2 { flex: 1; font-size: 15px; font-weight: 600; line-height: 1.3; margin: 0; }
  h3 { font-size: 13.5px; font-weight: 600; margin: 0; }
  p { margin: 2px 0 0; }
  .part { padding: 12px 16px; }
  .part + .part { border-top: 1px solid var(--line); }
  .effect, .foot, .tag { color: var(--muted); }
  .tag { font-weight: 400; }
  .foot { font-size: 12px; margin: 0; }
  button { font: inherit; cursor: pointer; color: inherit; background: none; border: 0; padding: 0; }
  button:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
  .close { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 5px; color: var(--muted); }
  .close svg { stroke-width: 1.4; }
  .close:hover { color: var(--ink); background: var(--line); }
  .settings { font-weight: 600; margin-top: 10px; padding: 6px 12px; border-radius: 6px; color: var(--page); background: var(--ink); }`;

/** Built node by node, because some sites forbid turning strings into HTML. */
function draw(...paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) svg.appendChild(document.createElementNS(svg.namespaceURI, 'path')).setAttribute('d', d);
  return svg;
}
const markFor = (level) => (LOOK[level].icon ? draw(LOOK[level].icon) : draw('M3 12V7', 'M7 12V2', 'M11 12V5'));

const make = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.filter(Boolean));
  return element;
};

/** Page styles beat a shadow root's own :host rules, so what must hold is set where the page cannot override it. */
function pin(host, styles) {
  for (const [name, value] of Object.entries({ display: 'block', visibility: 'visible', opacity: '1', ...styles })) host.style.setProperty(name, value, 'important');
}

const live = new Set(); // badges on the page: { host, button, img, post, open }
let pressed = null;

// Image viewers put clear layers over images, or catch clicks on them first. So mouse clicks are
// matched to a badge by position, at the window, before the page's own handlers see them.
for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
  addEventListener(type, (event) => {
    if (event.button !== 0 || (type === 'click' && event.detail === 0)) return; // detail 0 is a keyboard click
    const badge = badgeAt(event.clientX, event.clientY);
    if (type === 'pointerdown') pressed = badge;
    if (!badge || badge !== pressed) return;
    event.stopImmediatePropagation();
    if (type === 'click') { event.preventDefault(); badge.open(); }
  }, { capture: true });
}

function badgeAt(x, y) {
  for (const badge of live) {
    const r = badge.button.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && isReachable(badge, x, y)) return badge;
  }
  return null;
}

/** True if the badge is on top, or under nothing but a clear layer that its own post spreads over the image. */
function isReachable({ host, img, post }, x, y) {
  let top = document.elementFromPoint(x, y);
  if (top === host) return true;
  if (!top || !post.contains(top)) return false;
  for (let inner; (inner = top.shadowRoot?.elementFromPoint(x, y)) && inner !== top;) top = inner;
  const style = getComputedStyle(top);
  const clear = style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.backgroundImage === 'none' && style.backdropFilter === 'none';
  return clear && !top.matches('img, video, canvas, iframe') && covers(top, img) && covers(post, top);
}

function covers(outer, inner) {
  const a = outer.getBoundingClientRect();
  const b = inner.getBoundingClientRect();
  return a.left <= b.left + 2 && a.top <= b.top + 2 && a.right >= b.right - 2 && a.bottom >= b.bottom - 2;
}

export function createBadge(img, post, openSettings) {
  const host = make('chart-check-badge');
  pin(host, { position: 'absolute', 'z-index': '3', 'pointer-events': 'auto' });
  const shadow = host.attachShadow({ mode: 'open' });
  const mark = make('span', { className: 'mark' });
  const text = make('span', { className: 'label' });
  const button = make('button', { type: 'button' }, mark, text);
  shadow.append(make('style', { textContent: BADGE_CSS }), button);
  let verdict = { level: 'checking', label: 'Checking chart', findings: [], fairReading: '' };

  // Feed images are usually links, so the click must not reach the page.
  for (const type of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keyup']) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }
  const open = () => { if (verdict.level !== 'checking') togglePanel(button, verdict, openSettings); };
  button.addEventListener('click', (event) => { event.preventDefault(); open(); }); // keyboard
  const entry = { host, button, img, post, open };
  live.add(entry);

  const place = () => {
    const anchor = host.offsetParent;
    if (!anchor) return;
    const a = anchor.getBoundingClientRect();
    const i = img.getBoundingClientRect();
    // Top right, because titles usually start top left. Anchored by its right edge so it can change width.
    host.style.right = `${a.left + anchor.clientLeft + anchor.clientWidth - i.right - anchor.scrollLeft + 10}px`;
    host.style.top = `${i.top - a.top - anchor.clientTop + anchor.scrollTop + 10}px`;
  };
  const resize = new ResizeObserver(place);
  const keep = () => {
    if (host.parentNode !== img.parentNode) img.after(host);
    place();
  };
  const show = (next) => {
    verdict = next;
    const look = LOOK[verdict.level];
    host.dataset.level = verdict.level;
    host.style.setProperty('--c', look.color);
    mark.replaceChildren(markFor(verdict.level));
    text.textContent = verdict.label;
    button.setAttribute('aria-label', `Chart check: ${look.title}. ${verdict.label}.`);
    keep();
  };
  show(verdict);
  resize.observe(img);
  return { show, keep, remove() { live.delete(entry); resize.disconnect(); host.remove(); if (panel?.opener === button) closePanel(); } };
}

let panel = null;

export function closePanel() {
  if (!panel) return;
  panel.stop.abort();
  panel.host.remove();
  panel = null;
}

function togglePanel(opener, verdict, openSettings) {
  const wasMine = panel?.opener === opener;
  closePanel();
  if (wasMine) return;

  const look = LOOK[verdict.level];
  const host = make('chart-check-panel');
  pin(host, { position: 'fixed', inset: '0', margin: '0', transform: 'none', 'pointer-events': 'none' });
  host.style.setProperty('--c', look.color);
  const close = make('button', { type: 'button', className: 'close', ariaLabel: 'Close' }, draw(CROSS));
  const settings = verdict.level === 'unchecked' && make('button', { type: 'button', className: 'settings', textContent: 'Open settings' });
  const part = (...children) => make('div', { className: 'part' }, ...children);
  const tagFor = (f) => [f.severity === 'minor' && 'minor', f.disclosed && 'stated on the chart'].filter(Boolean).join(', ');
  const title = verdict.level === 'ok' && verdict.findings.length ? 'No serious problems found' : look.title;
  const section = make('section', { role: 'dialog', ariaLabel: 'Chart check details' },
    make('header', {}, make('span', { className: 'mark' }, markFor(verdict.level)), make('h2', { textContent: title }), close),
    (verdict.note || settings) && part(verdict.note && make('p', { textContent: verdict.note }), settings),
    ...verdict.findings.map((f) => part(
      make('h3', {}, f.label, tagFor(f) && make('span', { className: 'tag', textContent: ` (${tagFor(f)})` })),
      make('p', { textContent: f.evidence }),
      make('p', { className: 'effect', textContent: f.effect }),
    )),
    verdict.fairReading && part(make('h3', { textContent: 'What the chart supports' }), make('p', { textContent: verdict.fairReading })),
    verdict.level !== 'unchecked' && part(make('p', { className: 'foot', textContent: 'AI review of how the data is presented. It can be wrong, and it does not check whether the numbers are true.' })),
  );
  host.attachShadow({ mode: 'open' }).append(make('style', { textContent: PANEL_CSS }), section);
  // Everything outside an open modal window is dead to clicks, so the panel goes inside it.
  (opener.getRootNode().host.closest(':modal') ?? document.documentElement).append(host);
  host.popover = 'manual';
  host.showPopover(); // the browser's top layer: nothing on the page can cover or clip it

  const at = opener.getBoundingClientRect();
  const box = section.getBoundingClientRect();
  section.style.left = `${Math.max(12, Math.min(at.right - box.width, innerWidth - box.width - 12))}px`;
  section.style.top = `${Math.max(12, Math.min(at.bottom + 8, innerHeight - box.height - 12))}px`;

  const stop = new AbortController();
  const dismiss = () => { closePanel(); opener.focus({ preventScroll: true }); };
  const { signal } = stop;
  close.addEventListener('click', dismiss, { signal });
  settings && settings.addEventListener('click', openSettings, { signal });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); dismiss(); } }, { signal, capture: true });
  document.addEventListener('pointerdown', (e) => { if (!e.composedPath().includes(host) && !e.composedPath().includes(opener)) closePanel(); }, { signal, capture: true });
  // Close when the badge moves away, but not when some other part of the page scrolls.
  addEventListener('scroll', () => {
    const now = opener.getBoundingClientRect();
    if (Math.abs(now.top - at.top) > 4 || Math.abs(now.left - at.left) > 4) closePanel();
  }, { signal, capture: true, passive: true });
  panel = { host, opener, stop };
  close.focus({ preventScroll: true });
}
