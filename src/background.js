import { critique, explainError, isChart } from './claude.js';
import { fitWithin, looksDrawn } from './images.js';
import { EVERYWHERE, getSettings, runEverywhere, updateUsage } from './settings.js';

const MAX_BYTES = 20_000_000;
const CACHE_SIZE = 400;
const CACHE_VERSION = 1; // raise this when the checks or prompts change

// Web pages' content scripts must not be able to read the API key.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  // Chrome forgets this script whenever the extension is updated or reloaded, but keeps the permission.
  if (await chrome.permissions.contains(EVERYWHERE)) await runEverywhere();
  if (reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const handler = { capture, triage, review, openSettings: () => chrome.runtime.openOptionsPage() }[message.type];
  if (!handler || sender.id !== chrome.runtime.id) return false;
  stayAwake(() => handler(message, sender)).then(
    (value) => reply({ value }),
    async (error) => {
      const reason = explainError(error);
      await updateUsage((u) => { u.lastError = reason; }).catch(() => {});
      reply({ error: reason });
    },
  );
  return true; // the reply comes later
});

/**
 * Step 0, only for charts drawn by the page: screenshot the tab and keep the part with the chart.
 * The rest of the screenshot is dropped here and never sent anywhere.
 */
const shots = new Map();
let lastShot = Promise.resolve();
async function capture({ url, postText, spot, pageWidth }, sender) {
  const { enabled, apiKey } = await getSettings();
  // Chrome allows screenshots only with access to every website, which the user grants in settings.
  if (!enabled || !apiKey || !(await chrome.permissions.contains(EVERYWHERE))) return { inactive: true };
  const key = await cacheKey(url, postText);
  if (await cache.get(key)) return { ok: true };

  const isFront = async () => (await chrome.tabs.get(sender.tab.id)).active;
  const shot = lastShot.then(async () => {
    if (!(await isFront())) return null;
    const picture = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' });
    return await isFront() ? picture : null; // never keep a picture of another tab
  });
  lastShot = shot.catch(() => {}).then(() => new Promise((resolve) => setTimeout(resolve, 550))); // Chrome allows two a second
  const picture = await shot;
  if (!picture) return { ok: false };

  const page = await createImageBitmap(await (await fetch(picture)).blob());
  const scale = page.width / pageWidth;
  const canvas = new OffscreenCanvas(Math.round(spot.width * scale), Math.round(spot.height * scale));
  canvas.getContext('2d').drawImage(page, -Math.round(spot.x * scale), -Math.round(spot.y * scale));
  page.close();
  shots.set(key, await canvas.convertToBlob({ type: 'image/png' }));
  if (shots.size > 8) shots.delete(shots.keys().next().value);
  return { ok: true };
}

/** Step 1: is it a chart? Returns { chart, verdict? }. */
async function triage({ url, postText, live }) {
  const { enabled, apiKey } = await getSettings();
  if (!enabled || !apiKey) return { chart: false, inactive: true };

  const known = await cache.get(await cacheKey(url, postText));
  if (known) return known;

  const bitmap = await loadBitmap(url, postText, live);
  try {
    const small = draw(bitmap, 200);
    const pixels = small.getContext('2d').getImageData(0, 0, small.width, small.height).data;
    const chart = looksDrawn(pixels) && await limited(async () => isChart(apiKey, await encode(draw(bitmap, 768), 'image/jpeg')));
    if (!chart) await cache.set(await cacheKey(url, postText), { chart: false });
    return { chart };
  } finally {
    bitmap.close();
  }
}

/** Step 2: review a chart. Returns the verdict. Asking twice for the same chart pays once. */
const running = new Map();
async function review(request) {
  const key = await cacheKey(request.url, request.postText);
  if (!running.has(key)) running.set(key, reviewOnce(key, request).finally(() => running.delete(key)));
  return running.get(key);
}

async function reviewOnce(key, { url, postText, altText, live }) {
  const known = await cache.get(key);
  if (known?.verdict) return known.verdict;

  const { apiKey, model, dailyLimit } = await getSettings();
  const allowed = await updateUsage((u) => u.reviewed < dailyLimit && Boolean(++u.reviewed));
  if (!allowed) return { level: 'unchecked', label: 'Daily limit reached', findings: [], fairReading: '', note: `You set a limit of ${dailyLimit} charts a day. You can raise it in settings.` };

  let verdict;
  try {
    const bitmap = await loadBitmap(url, postText, live);
    let image;
    try { image = await encode(draw(bitmap, 1568), 'image/png'); } finally { bitmap.close(); }
    verdict = await limited(() => critique(apiKey, model, image, { postText, altText, live }));
  } catch (error) {
    await updateUsage((u) => { u.reviewed--; }); // a failed check does not use up the limit
    throw error;
  }
  await updateUsage((u) => { u.lastError = ''; if (verdict.level === 'misleading' || verdict.level === 'caution') u.flagged++; });
  await cache.set(key, { chart: true, verdict });
  return verdict;
}

async function loadBitmap(url, postText, live) {
  if (live) {
    const shot = shots.get(await cacheKey(url, postText));
    if (!shot) throw new Error('The screenshot was lost. Reload the page to try again.');
    return createImageBitmap(shot);
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The image could not be loaded (${response.status}).`);
  const blob = await response.blob();
  if (blob.size > MAX_BYTES) throw new Error('The image file is too large to check.');
  return createImageBitmap(blob);
}

function draw(bitmap, longEdge) {
  const [width, height] = fitWithin(bitmap.width, bitmap.height, longEdge);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // see-through charts are normally designed for white
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

async function encode(canvas, mediaType) {
  const blob = await canvas.convertToBlob({ type: mediaType, quality: 0.85 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { mediaType, data: btoa(binary) };
}

// Results are kept so scrolling back, or seeing a repost, costs nothing.
async function cacheKey(url, postText) {
  const bytes = new TextEncoder().encode(`${CACHE_VERSION}|${url}|${postText}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return `result:${Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

const cache = {
  async get(key) { return (await chrome.storage.local.get(key))[key]?.value; },
  async set(key, value) {
    await chrome.storage.local.set({ [key]: { value, at: Date.now() } });
    const entries = Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('result:'));
    if (entries.length <= CACHE_SIZE) return;
    entries.sort((a, b) => a[1].at - b[1].at);
    await chrome.storage.local.remove(entries.slice(0, entries.length - CACHE_SIZE * 0.8).map(([k]) => k));
  },
};

// At most four API requests at once, so a fast scroll does not hit rate limits.
let active = 0;
const waiting = [];
async function limited(task) {
  if (active >= 4) await new Promise((resolve) => waiting.push(resolve));
  else active++;
  try { return await task(); } finally {
    if (waiting.length) waiting.shift()();
    else active--;
  }
}

// Chrome stops an idle worker after 30 seconds. Any extension API call resets that clock.
async function stayAwake(task) {
  const timer = setInterval(chrome.runtime.getPlatformInfo, 20_000);
  try { return await task(); } finally { clearInterval(timer); }
}
