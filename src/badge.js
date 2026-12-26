// The badge on the image and the details panel. Both live in shadow roots so the
// site's styles and ours cannot affect each other.

const LOOK = {
  checking: { icon: '…', color: '#4b5563', title: 'Checking this chart' },
  ok: { icon: '✓', color: '#14703d', title: 'No presentation problems found' },
  caution: { icon: '!', color: '#8a5300', title: 'Read with care' },
  misleading: { icon: '✕', color: '#b3261e', title: 'Likely to mislead' },
  unreadable: { icon: '?', color: '#4b5563', title: 'Could not read this chart' },
  unchecked: { icon: '?', color: '#4b5563', title: 'Not checked' },
};

const BADGE_CSS = `
  :host { all: initial; position: absolute; z-index: 3; }
  button { font: 600 13px/1 system-ui, sans-serif; display: flex; align-items: center; gap: 6px; padding: 7px 11px 7px 9px;
    color: #fff; background: var(--c); border: 1px solid rgb(255 255 255 / .55); border-radius: 999px; cursor: pointer; white-space: nowrap; }
  button:hover { filter: brightness(1.12); }
  button:focus-visible { outline: 3px solid #fff; box-shadow: 0 0 0 5px #111; }
  .icon { font-weight: 800; }`;

const PANEL_CSS = `
  :host { all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; }
  section { pointer-events: auto; position: absolute; box-sizing: border-box; width: min(380px, calc(100vw - 24px)); max-height: min(480px, calc(100vh - 24px));
    overflow: auto; font: 14px/1.45 system-ui, sans-serif; color: #1c1f23; background: #fff; border: 1px solid #c9ced6; border-radius: 12px;
    box-shadow: 0 10px 34px rgb(0 0 0 / .28); padding: 16px 18px; overflow-wrap: anywhere; }
  header { display: flex; justify-content: space-between; align-items: start; gap: 12px; }
  h2 { font-size: 17px; line-height: 1.3; margin: 0; color: var(--c); }
  h3 { font-size: 14px; margin: 14px 0 2px; }
  p { margin: 2px 0; }
  .effect, .foot { color: #535a64; }
  .foot { font-size: 12px; margin-top: 14px; border-top: 1px solid #e3e6ea; padding-top: 10px; }
  .tag { font-weight: 500; font-size: 12px; color: #535a64; }
  button { font: inherit; cursor: pointer; color: inherit; background: none; border: 0; padding: 2px 6px; border-radius: 6px; }
  button:hover { background: #eceef1; }
  .settings { text-decoration: underline; padding: 2px 0; margin-top: 8px; }
  @media (prefers-color-scheme: dark) {
    section { color: #eceef1; background: #1d2025; border-color: #434954; }
    h2 { color: inherit; }
    .effect, .foot, .tag { color: #aeb5bf; }
    .foot { border-color: #3a404a; }
    button:hover { background: #333942; }
  }`;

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
  const icon = make('span', { className: 'icon', ariaHidden: 'true' });
  const text = make('span');
  const button = make('button', { type: 'button' }, icon, text);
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
    icon.textContent = look.icon;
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
  const close = make('button', { type: 'button', textContent: '✕', ariaLabel: 'Close' });
  const settings = verdict.level === 'unchecked' && make('button', { type: 'button', className: 'settings', textContent: 'Open settings' });
  const section = make('section', { role: 'dialog', ariaLabel: 'Chart check details' },
    make('header', {}, make('h2', { textContent: look.title }), close),
    verdict.note && make('p', { textContent: verdict.note }),
    ...verdict.findings.flatMap((f) => [
      make('h3', {}, f.label, f.disclosed && make('span', { className: 'tag', textContent: ' (stated on the chart)' })),
      make('p', { textContent: f.evidence }),
      make('p', { className: 'effect', textContent: f.effect }),
    ]),
    verdict.fairReading && make('h3', { textContent: 'What the chart supports' }),
    verdict.fairReading && make('p', { textContent: verdict.fairReading }),
    settings,
    verdict.level !== 'unchecked' && make('p', { className: 'foot', textContent: 'AI review of how the data is presented. It can be wrong, and it does not check whether the numbers are true.' }),
  );
  host.attachShadow({ mode: 'open' }).append(make('style', { textContent: PANEL_CSS }), section);
  // Everything outside an open modal window is dead to clicks, so the panel goes inside it.
  (opener.getRootNode().host.closest(':modal') ?? document.documentElement).append(host);
  host.popover = 'manual';
  host.showPopover(); // the browser's top layer: nothing on the page can cover or clip it

  const at = opener.getBoundingClientRect();
  const box = section.getBoundingClientRect();
  section.style.left = `${Math.max(12, Math.min(at.left, innerWidth - box.width - 12))}px`;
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
