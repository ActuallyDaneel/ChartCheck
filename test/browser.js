// Loads the extension into a throwaway Chrome profile and scrolls a pretend feed.
// The Claude API is replaced by a local stand-in with canned replies, so this
// tests the plumbing and the badges. It says nothing about review quality.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { buildExtension } from '../build.js';

const f = (check, severity, evidence, effect, disclosed = false) => ({ check, severity, evidence, effect, disclosed, confidence: 'high' });
const REPLIES = {
  'Crime is exploding': { readable: true, axes: 'y starts at 96', fair_reading: 'Reports rose about 3% over four years.', findings: [
    f('truncated_axis', 'major', 'The bars start at 96, not zero.', 'A 3% rise looks like a fourfold rise.'),
    f('missing_source', 'minor', 'No source is named.', 'Readers cannot check the figures.')] },
  'Model 7 jump': { readable: true, axes: 'left linear, right log', fair_reading: 'Model 7 scores far above the earlier trend on both internal tests.', findings: [
    f('opaque_metric', 'major', 'The left axis is an index where Opus 4.6 = 0 and Mythos 5.2 = 1.', 'A reader cannot tell what a score of 2.9 means in practice.', true),
    f('unmarked_log_scale', 'minor', 'The right axis runs 200, 500, 1k … 20k in log steps without saying so.', 'The gap to Model 7 looks smaller than it is.')] },
  'Rainfall this year': { readable: true, axes: 'linear from 0', findings: [], fair_reading: 'Rain peaked in the middle of the year.' },
};

const bars = (values, base, title, foot) => `<body style="margin:0;background:#fff;font:16px sans-serif"><svg width="640" height="360">
  <text x="30" y="34" font-size="22" font-weight="700">${title}</text>
  ${values.map((v, i) => `<rect x="${80 + i * 130}" y="${300 - (v - base) / (Math.max(...values) - base) * 220}" width="80" height="${(v - base) / (Math.max(...values) - base) * 220}" fill="#2b6cb0"/><text x="${100 + i * 130}" y="322">${2020 + i}</text>`).join('')}
  <text x="30" y="304">${base}</text><text x="30" y="350" font-size="13">${foot}</text></svg>`;

const images = {};
const seen = { triage: 0, critique: 0, badAuth: 0, models: new Set() };

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (images[pathname]) return res.writeHead(200, { 'content-type': 'image/png' }).end(images[pathname]);
  if (pathname === '/feed') return res.writeHead(200, { 'content-type': 'text/html' }).end(await readFile('test/feed.html'));
  const viaOpenRouter = pathname === '/openrouter/v1/messages';
  if (!viaOpenRouter && pathname !== '/claude/v1/messages') return res.writeHead(404).end();

  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (req.headers.authorization !== (viaOpenRouter ? 'Bearer sk-or-test' : 'Bearer sk-ant-test')) { seen.badAuth++; return res.writeHead(401, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"authentication_error","message":"no"}}'); }
  seen.models.add(body.model);
  // Like the real services: each rejects the other's model names and extras.
  if (viaOpenRouter ? !body.model.startsWith('anthropic/') || body.fallbacks : body.model.includes('/') || body.provider) {
    return res.writeHead(400, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"invalid_request_error","message":"wrong service"}}');
  }
  const [image, text] = body.messages[0].content;

  if (!body.stream) {
    seen.triage++;
    const [w, h] = jpegSize(Buffer.from(image.source.data, 'base64'));
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(message(body.model, JSON.stringify({ kind: w === h ? 'not_chart' : 'chart' }))));
  }
  seen.critique++;
  const reply = Object.entries(REPLIES).find(([post]) => text.text.includes(post))[1];
  await new Promise((r) => setTimeout(r, 600));
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const send = (data) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
  send({ type: 'message_start', message: { ...message(body.model, ''), content: [], stop_reason: null } });
  send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: JSON.stringify(reply) } });
  send({ type: 'content_block_stop', index: 0 });
  send({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
  send({ type: 'message_stop' });
  res.end();
});

const message = (model, text) => ({ id: 'msg_test', type: 'message', role: 'assistant', model, content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });

function jpegSize(b) {
  for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  }
}

await mkdir('test/output', { recursive: true });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://localhost:${server.address().port}`;
await buildExtension({ outdir: 'dist-test', claudeApi: `${origin}/claude`, openRouterApi: `${origin}/openrouter`, extraMatches: ['http://localhost/*'] });

const browser = await puppeteer.launch({ channel: 'chrome', headless: true, pipe: true, enableExtensions: [resolve('dist-test')], defaultViewport: { width: 760, height: 900 } });
try {
  // The settings page opens by itself on install. Wait for it so it cannot steal focus later.
  await browser.waitForTarget((t) => t.url().endsWith('/options.html'));

  // Draw the pretend images.
  const artist = await browser.newPage();
  const shoot = async (html, width, height) => {
    await artist.bringToFront();
    await artist.setViewport({ width, height });
    await artist.setContent(html);
    return Buffer.from(await artist.screenshot());
  };
  images['/crime.png'] = await shoot(bars([97, 98, 99, 100], 96, 'CRIME IS EXPLODING', ''), 640, 360);
  images['/rain.png'] = await shoot(bars([40, 80, 95, 50], 0, 'Rainfall by year (mm)', 'Source: national weather service'), 640, 360);
  images['/logo.png'] = await shoot('<body style="margin:0;background:#0a5"><h1 style="padding:120px;color:#fff">LOGO</h1>', 400, 400);
  images['/photo.png'] = await shoot('<body style="margin:0"><canvas width="640" height="360"></canvas><script>const c=document.querySelector("canvas").getContext("2d");for(let x=0;x<640;x+=4)for(let y=0;y<360;y+=4){c.fillStyle=`hsl(${x/2+y},${40+y/8}%,${20+x/11}%)`;c.fillRect(x,y,4,4)}</script>', 640, 360);
  // The original example is someone else's figure and is not in the repository.
  images['/user.png'] = await readFile('test/fixtures/no-cot-vs-aeci.png').catch(() => shoot(bars([1, 2, 3, 9], 0, 'Model scores (index)', ''), 640, 360));
  await artist.close();

  const target = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('background.js'));
  const worker = await target.worker();
  const id = new URL(target.url()).host;
  const store = (settings) => worker.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);

  const page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  const badges = () => page.$$eval('chart-check-badge', (all) => all.map((b) => [b.parentElement.querySelector('img').id, b.dataset.level, b.shadowRoot.querySelector('button').innerText.replace(/\s+/g, ' ')]));
  // Only the main run scrolls. The others use a window tall enough to show every post at once.
  const settle = async ({ scroll = false } = {}) => {
    await page.setViewport({ width: 760, height: scroll ? 900 : 2600 });
    for (const el of scroll ? await page.$$('article') : []) { await el.evaluate((e) => e.scrollIntoView({ block: 'center' })); await new Promise((r) => setTimeout(r, 600)); }
    if (!scroll) await new Promise((r) => setTimeout(r, 1200));
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('chart-check-badge')]; return b.every((x) => x.dataset.level !== 'checking'); }, { timeout: 15000 });
    return Object.fromEntries((await badges()).map(([img, level, text]) => [img, `${level}: ${text}`]));
  };

  // Without a key nothing is sent.
  await page.goto(`${origin}/feed`);
  assert.deepEqual(await settle(), {});
  assert.deepEqual(seen, { triage: 0, critique: 0, badAuth: 0, models: new Set() });

  // A wrong key says so in the popup.
  await store({ apiKey: 'sk-or-wrong' });
  await page.reload();
  assert.deepEqual(await settle(), {});
  assert.match((await worker.evaluate(() => chrome.storage.local.get('usage'))).usage.lastError, /API key was not accepted/);

  // The real run, with an OpenRouter key and the default reviewer.
  await store({ apiKey: 'sk-or-test' });
  await page.reload();
  const expected = { crime: 'misleading: ✕ Cut-off axis', user: 'caution: ! Unclear metric', rain: 'ok: ✓ No issues found' };
  assert.deepEqual(await settle({ scroll: true }), expected);
  assert.equal(seen.triage, 4, 'the photo is filtered out locally, the logo by the cheap model');
  assert.equal(seen.critique, 3);
  assert.deepEqual([...seen.models].sort(), ['anthropic/claude-haiku-5.5', 'anthropic/claude-sonnet-5.6']);
  await page.evaluate(() => scrollTo(0, 0));
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: 'test/output/feed-top.png' });

  // Clicking opens the details and does not follow the link around the image.
  await page.evaluate(() => document.querySelector('#user').closest('article').scrollIntoView({ block: 'start' }));
  await new Promise((r) => setTimeout(r, 300));
  await (await page.evaluateHandle(() => document.querySelector('#user').parentElement.querySelector('chart-check-badge').shadowRoot.querySelector('button'))).click();
  const panel = await page.$eval('chart-check-panel', (p) => p.shadowRoot.querySelector('section').innerText);
  assert.match(panel, /Read with care[\s\S]*Unclear metric \(stated on the chart\)[\s\S]*Unmarked log scale[\s\S]*What the chart supports/);
  assert.equal(new URL(page.url()).pathname, '/feed');
  await page.screenshot({ path: 'test/output/panel.png' });
  await page.keyboard.press('Escape');
  assert.equal(await page.$('chart-check-panel'), null);

  // Image viewers put layers and click handlers around the image. The badge must still open,
  // but it must not take clicks meant for something that really covers it.
  const obstacles = {
    'clear layer over the image': [true, (box) => { box.insertAdjacentHTML('beforeend', '<div class="t" style="position:absolute;inset:0;z-index:9"></div>'); }],
    'viewer that catches clicks first': [true, (box, signal) => { box.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); }, { capture: true, signal }); }],
    'viewer that captures the pointer': [true, (box, signal) => { box.addEventListener('pointerdown', (e) => box.setPointerCapture(e.pointerId), { capture: true, signal }); }],
    'something else on the page scrolls': [true, (box, signal) => {
      document.body.insertAdjacentHTML('beforeend', '<div class="t" style="position:fixed;bottom:0;height:20px;overflow:auto"><p style="height:900px">chat</p></div>');
      const chat = document.body.lastElementChild; const timer = setInterval(() => { chat.scrollTop += 5; }, 30); signal.addEventListener('abort', () => clearInterval(timer));
    }],
    'page styles that turn off clicks': [true, (box) => { box.insertAdjacentHTML('beforeend', '<style class="t">a > :not(img) { pointer-events: none !important }</style>'); }],
    'page styles that hide unknown elements': [true, (box) => { box.insertAdjacentHTML('beforeend', '<style class="t">html > :not(head, body) { display: none !important }</style>'); }],
    'post shown in a modal window': [true, (box, signal) => {
      const post = box.closest('article'); const modal = document.createElement('dialog');
      post.before(modal); modal.append(post); modal.showModal(); signal.addEventListener('abort', () => modal.replaceWith(post));
    }],
    'blurred copy behind the image': [true, async (box) => {
      const copy = box.querySelector('img').cloneNode(); copy.id = ''; copy.className = 't'; copy.style.cssText = 'position:absolute;inset:0;filter:blur(9px);z-index:-1';
      box.prepend(copy); await new Promise((r) => setTimeout(r, 900));
    }],
    'menu over the badge': [false, (box) => { box.insertAdjacentHTML('beforeend', '<div class="t" style="position:absolute;right:0;top:0;width:200px;height:90px;z-index:9"></div>'); }],
    'spoiler cover': [false, (box) => { box.insertAdjacentHTML('beforeend', '<div class="t" style="position:absolute;inset:0;z-index:9;background:#333"></div>'); }],
    'full-screen dialog': [false, () => { document.body.insertAdjacentHTML('beforeend', '<div class="t" style="position:fixed;inset:0;z-index:99"></div>'); }],
  };
  const wrong = [];
  await page.evaluate(() => document.querySelector('#user').closest('article').scrollIntoView({ block: 'center' }));
  for (const [name, [opens, setUp]] of Object.entries(obstacles)) {
    const [x, y] = await page.evaluate(async (code) => {
      const box = document.querySelector('#user').parentElement;
      window.undo = new AbortController();
      document.addEventListener('click', (e) => e.preventDefault(), { signal: window.undo.signal }); // stay on this page
      await (0, eval)(`(${code})`)(box, window.undo.signal);
      const badges = () => [...box.querySelectorAll('chart-check-badge')];
      while (!badges().length || badges().some((b) => b.dataset.level === 'checking')) await new Promise((r) => setTimeout(r, 50));
      const b = badges().at(-1).getBoundingClientRect();
      return [b.x + b.width / 2, b.y + b.height / 2];
    }, setUp.toString());
    await page.mouse.click(x, y);
    await new Promise((r) => setTimeout(r, 200));
    // Open means a person can see it and click in it, not just that it exists.
    const visible = await page.evaluate(() => {
      const panel = document.querySelector('chart-check-panel');
      const r = panel?.shadowRoot.querySelector('section').getBoundingClientRect();
      return Boolean(r?.width) && document.elementFromPoint(r.x + r.width / 2, r.y + 20) === panel;
    });
    if (visible !== opens) wrong.push(name);
    await page.keyboard.press('Escape');
    await page.evaluate(() => { window.undo.abort(); document.querySelectorAll('.t').forEach((e) => e.remove()); });
  }
  assert.deepEqual(wrong, [], 'the badge click went to the wrong place');

  // Badge sits on the image.
  const offset = await page.evaluate(() => { const i = document.querySelector('#user'); const a = i.getBoundingClientRect(); const b = i.parentElement.querySelector('chart-check-badge').getBoundingClientRect(); return [Math.round(a.right - b.right), Math.round(b.top - a.top)]; });
  assert.deepEqual(offset, [10, 10]);

  // Feeds wipe and recycle elements.
  await page.evaluate(() => document.querySelector('#crime').parentElement.querySelector('chart-check-badge').remove());
  await page.waitForFunction(() => document.querySelector('#crime').parentElement.querySelector('chart-check-badge'));
  await page.evaluate(() => { document.querySelector('#rain').src = '/photo.png'; });
  await page.waitForFunction(() => !document.querySelector('#rain').parentElement.querySelector('chart-check-badge'));

  // A second visit is free.
  await page.reload();
  assert.deepEqual(await settle(), expected);
  assert.equal(seen.triage, 4);
  assert.equal(seen.critique, 3);

  const forget = () => worker.evaluate(async () => { const all = await chrome.storage.local.get(null); await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('result:'))); });

  // A Claude key still works, and goes to the Claude API.
  await forget();
  seen.models.clear();
  await store({ apiKey: 'sk-ant-test' });
  await page.reload();
  assert.deepEqual(await settle(), expected);
  assert.deepEqual([...seen.models].sort(), ['claude-haiku-5-5', 'claude-sonnet-5-6']);

  // The daily limit holds, and the off switch works.
  await forget();
  await store({ apiKey: 'sk-or-test', dailyLimit: 6 });
  await page.reload();
  assert.ok(Object.values(await settle()).every((t) => t === 'unchecked: ? Daily limit reached'));
  assert.equal(seen.critique, 6);
  await store({ apiKey: 'sk-or-test', enabled: false });
  await page.reload();
  assert.deepEqual(await settle(), {});

  // Settings and popup.
  const options = await browser.newPage();
  await options.goto(`chrome-extension://${id}/options.html`);
  await options.waitForFunction(() => document.querySelector('#dailyLimit').value === '40');
  await options.$eval('#dailyLimit', (e) => { e.value = '25'; });
  await options.click('form button');
  await options.waitForFunction(() => document.querySelector('#saved').textContent.startsWith('Saved'));
  assert.equal((await worker.evaluate(() => chrome.storage.local.get('settings'))).settings.dailyLimit, 25);
  await options.screenshot({ path: 'test/output/settings.png' });
  await options.goto(`chrome-extension://${id}/popup.html`);
  await options.waitForFunction(() => document.querySelector('#counts').textContent.includes('6 of 25'));

  assert.deepEqual(problems, []);
  console.log('Browser test passed. Screenshots are in test/output.');
} finally {
  await browser.close();
  server.close();
}
