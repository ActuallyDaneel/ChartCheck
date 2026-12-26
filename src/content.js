import { bestImageUrl, isPrivatePage } from './images.js';
import { createBadge } from './badge.js';
import { watchDrawn } from './drawn.js';

const MIN_WIDTH = 220;
const MIN_HEIGHT = 130;
const DWELL_MS = 350; // ignore images that fly past during a fast scroll
const POST = 'article, [data-testid="tweet"], shreddit-post, .feed-shared-update-v2, [role="article"], figure';

/** One entry per <img>: { url, badge, timer }. */
const tracked = new WeakMap();
const badged = new Set();

if (!window.__chartCheck) {
  window.__chartCheck = true;
  start();
  watchDrawn(ask);
}

function start() {
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const state = tracked.get(target);
      if (!state) continue;
      clearTimeout(state.timer);
      if (isIntersecting) state.timer = setTimeout(() => check(target, state), DWELL_MS);
    }
  }, { rootMargin: '300px 0px' });

  const watch = (img) => {
    const old = tracked.get(img);
    if (old) forget(img, old);
    tracked.set(img, {});
    seen.unobserve(img); // observing again makes the browser report the current position
    seen.observe(img);
  };

  document.querySelectorAll('img').forEach(watch);
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'attributes') { if (change.target.tagName === 'IMG') watch(change.target); continue; }
      for (const node of change.addedNodes) {
        if (node.tagName === 'IMG') watch(node);
        else node.querySelectorAll?.('img').forEach(watch);
      }
    }
    tidy();
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset'] });
}

async function check(img, state) {
  if (state.started || isPrivatePage(location)) return;
  if (!img.complete) { img.addEventListener('load', () => check(img, state), { once: true }); return; }
  if (img.clientWidth < MIN_WIDTH || img.clientHeight < MIN_HEIGHT) return;
  const url = bestImageUrl(img.currentSrc || img.src);
  if (!url) return;
  state.started = true;

  const request = { url, postText: postTextFor(img), altText: img.alt.slice(0, 500) };
  const first = await ask({ type: 'triage', ...request });
  if (first.value?.inactive) { state.started = false; return; } // off or not set up yet
  if (!first.value?.chart || tracked.get(img) !== state || !img.isConnected) return;

  state.badge = createBadge(img, img.closest(POST) ?? img.parentElement, () => ask({ type: 'openSettings' }));
  badged.add(img);
  if (first.value.verdict) { state.badge.show(first.value.verdict); return; }
  const second = await ask({ type: 'review', ...request });
  state.badge?.show(second.value ?? { level: 'unchecked', label: "Couldn't check", findings: [], fairReading: '', note: second.error });
}

async function ask(message) {
  try { return await chrome.runtime.sendMessage(message) ?? {}; } catch {
    return { error: 'The extension was updated. Reload this page.' };
  }
}

function postTextFor(img) {
  const post = img.closest(POST);
  return (post?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 1200);
}

function forget(img, state) {
  clearTimeout(state.timer);
  state.badge?.remove();
  state.badge = null;
  badged.delete(img);
}

/** Feeds recycle their elements, so drop badges for images that left and restore any that were wiped. */
function tidy() {
  for (const img of badged) {
    const state = tracked.get(img);
    if (!img.isConnected) { forget(img, state); tracked.delete(img); } else state.badge.keep();
  }
}
