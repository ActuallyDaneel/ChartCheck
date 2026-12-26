// Image helpers that need no network and no browser UI.

/** Ask the site for a version large enough to read tick labels. */
export function bestImageUrl(src) {
  let url;
  try { url = new URL(src); } catch { return null; }
  if (url.protocol === 'data:') return /^data:image\/(png|jpe?g|webp|gif)/i.test(src) ? src : null;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.hostname === 'pbs.twimg.com') {
    if (!url.pathname.startsWith('/media/')) return null; // avatars, banners, video stills
    url.searchParams.set('name', 'large');
  }
  if (/\.svg$/i.test(url.pathname)) return null;
  return url.href;
}

/** Message inboxes are private, so images there are never looked at. */
export function isPrivatePage(location) {
  const host = location.hostname.replace(/^www\./, '');
  const path = location.pathname;
  const rules = {
    'x.com': /^\/(messages|i\/chat)/, 'twitter.com': /^\/(messages|i\/chat)/,
    'reddit.com': /^\/(message|chat)/, 'chat.reddit.com': /./,
    'linkedin.com': /^\/messaging/, 'facebook.com': /^\/messages/,
    'instagram.com': /^\/direct/, 'bsky.app': /^\/messages/,
    'threads.com': /^\/messages/, 'threads.net': /^\/messages/,
  };
  return Boolean(rules[host]?.test(path));
}

/**
 * Cheap local test that throws out photos before anything is uploaded.
 * Charts sit on large areas of nearly one colour. Most photos do not. Measured on
 * 24 sample charts and 36 photos, 0.4 kept 23 charts (it lost one noisy heatmap)
 * and dropped 27 photos. The rest of the photos go on to the cheap model.
 * @param {Uint8ClampedArray} rgba pixels of a small copy of the image
 */
export function looksDrawn(rgba) {
  return flatShare(rgba) >= 0.4;
}

/** Share of the pixels covered by the three most common colours. */
export function flatShare(rgba) {
  const bins = new Uint32Array(4096);
  for (let i = 0; i < rgba.length; i += 4) {
    bins[((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4)]++;
  }
  const top = Array.from(bins).sort((a, b) => b - a);
  return (top[0] + top[1] + top[2]) / (rgba.length / 4);
}

export function fitWithin(width, height, longEdge) {
  const scale = Math.min(1, longEdge / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}
