// Charts the page draws itself: runs the extension on a pretend report with SVG and canvas charts.
// The API is a local stand-in, so this tests finding, screenshots and re-checks, not review quality.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { buildExtension } from '../build.js';
import { fakeApi } from './fake-api.js';

const cut = { check: 'truncated_axis', severity: 'major', evidence: 'The bars start at 96.', effect: 'A small gap looks large.', disclosed: false, confidence: 'high' };
const reply = (findings) => ({ readable: true, axes: '', fair_reading: 'The values are close.', findings });
const { server, seen } = fakeApi({ page: 'test/drawn.html', replies: { 'Battery': reply([]), 'Speed test results': reply([cut]), 'Rainfall by month': reply([]) } });
const problems = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

await mkdir('test/output', { recursive: true });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://localhost:${server.address().port}`;
const run = async (outdir, extraMatches, test) => {
  await buildExtension({ outdir, claudeApi: `${origin}/claude`, openRouterApi: `${origin}/openrouter`, extraMatches });
  const browser = await puppeteer.launch({ channel: 'chrome', headless: true, pipe: true, enableExtensions: [resolve(outdir)], defaultViewport: { width: 900, height: 760 } });
  try {
    await browser.waitForTarget((t) => t.url().endsWith('/options.html'));
    const worker = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
    await worker.evaluate(() => chrome.storage.local.set({ settings: { apiKey: 'sk-or-test' } }));
    const page = await browser.newPage();
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(`${origin}/feed`);
    await test(page, worker);
  } finally { await browser.close(); }
};
const badge = (page, id) => page.evaluate((i) => { const b = document.getElementById(i).parentElement.querySelector('chart-check-badge'); return b && b.dataset.level; }, id);
const until = (page, id, level) => page.waitForFunction((i, l) => (document.getElementById(i)?.parentElement.querySelector('chart-check-badge')?.dataset.level ?? null) === l, { timeout: 8000 }, id, level);
const show = (page, id) => page.evaluate((i) => document.getElementById(i).scrollIntoView({ block: 'center' }), id);

try {
  // Without access to every website Chrome does not allow screenshots, so nothing happens.
  await run('dist-test-drawn-off', ['http://localhost/*'], async (page) => {
    await page.evaluate(() => banner.remove());
    await show(page, 'svgBlock');
    await pause(3000);
    assert.equal(await badge(page, 'svg'), null);
    assert.equal(seen.triage, 0);
  });

  await run('dist-test-drawn', ['http://localhost/*', '<all_urls>'], async (page, worker) => {
    assert.equal((await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).length, 1, 'switched back on after a reload');
    // A banner over the chart must not end up in the screenshot.
    await show(page, 'svgBlock');
    await pause(2500);
    assert.equal(seen.triage, 0, 'waits while something covers the chart');
    await page.evaluate(() => banner.remove());
    await until(page, 'svg', 'misleading');
    assert.equal(seen.critique, 1);

    // The picture is the block with title, legend and caption, and nothing else.
    await writeFile('test/output/drawn-sent.png', seen.lastReview.png);
    const size = [seen.lastReview.png.readUInt32BE(16), seen.lastReview.png.readUInt32BE(20)];
    const block = await page.$eval('#svgBlock', (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    assert.deepEqual(size, block);
    assert.match(seen.lastReview.text, /live chart/);
    assert.match(seen.lastReview.text, /Our phone/);
    assert.doesNotMatch(seen.lastReview.text, /My account/);

    // Hovering shows a tooltip. That is not a new view.
    const middle = await page.$eval('#svg', (e) => { const r = e.getBoundingClientRect(); return [r.x + 200, r.y + 150]; });
    await page.mouse.move(...middle);
    await pause(1800);
    await page.mouse.move(5, 5);
    await pause(1800);
    assert.equal(seen.critique, 1);
    assert.equal(await badge(page, 'svg'), 'misleading');

    // The details open.
    const at = await page.$eval('#svgHome chart-check-badge', (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await page.mouse.click(...at);
    assert.ok(await page.$('chart-check-panel'));
    await page.screenshot({ path: 'test/output/drawn.png' });
    await page.keyboard.press('Escape');

    // Switching views checks the new one. Switching back is free.
    await page.click('#view');
    await until(page, 'svg', 'ok');
    assert.equal(seen.critique, 2);
    await page.click('#view');
    await until(page, 'svg', 'misleading');
    assert.equal(seen.critique, 2);

    // Live updates nobody asked for keep the badge and cost nothing.
    for (const last of [99.2, 99.4, 99.6]) { await page.evaluate((v) => drawSvg([97, 98, v]), last); await pause(1500); }
    assert.equal(seen.critique, 2);
    assert.equal(await badge(page, 'svg'), 'misleading');

    // Canvas works too.
    await show(page, 'canvasBlock');
    await until(page, 'canvas', 'ok');
    assert.equal(seen.critique, 3);

    // An illustration and a moving game are never sent.
    const before = seen.triage;
    await show(page, 'game');
    await pause(3000);
    assert.equal(seen.triage, before);
    assert.equal(await page.$$eval('chart-check-badge', (all) => all.length), 2);
  });
  assert.deepEqual(problems, []);
  console.log('Drawn-chart test passed.');
} finally { server.close(); }
