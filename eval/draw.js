// Draws the test charts to eval/output/charts. Half are saved as compressed JPEGs, like feed images.
import { copyFile, mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import { CHARTS, LIVE_CHARTS, NOT_CHARTS } from './charts.js';

const DIR = 'eval/output/charts';
await mkdir(DIR, { recursive: true });
const browser = await puppeteer.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 540 });
  const all = [...CHARTS, ...NOT_CHARTS];
  for (const [i, { id, html, hard }] of all.entries()) {
    if (hard) { // 600 pixels wide and heavily compressed
      await page.setViewport({ width: 900, height: 540, deviceScaleFactor: 2 / 3 });
      await page.setContent(html);
      await page.screenshot({ path: `${DIR}/${id}.jpg`, type: 'jpeg', quality: 50 });
      await page.setViewport({ width: 900, height: 540 });
      continue;
    }
    await page.setContent(html);
    await page.screenshot(i % 2 ? { path: `${DIR}/${id}.jpg`, type: 'jpeg', quality: 75 } : { path: `${DIR}/${id}.png` });
  }
  for (const { id, html } of LIVE_CHARTS) {
    await page.setContent(html);
    await (await page.$('#block')).screenshot({ path: `${DIR}/${id}.png` });
  }
  await page.setViewport({ width: 1300, height: 1720 });
  await page.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(4,1fr);gap:4px;background:#888">${LIVE_CHARTS.map((c) => `<div style="height:425px;background:#fff;overflow:hidden"><b style="font:13px sans-serif">${c.id} → ${c.expect}</b><iframe style="border:0;width:600px;height:740px;transform:scale(.53);transform-origin:0 0;display:block" srcdoc="${c.html.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></iframe></div>`).join('')}</body>`);
  await page.screenshot({ path: 'eval/output/sheet-live.png' });
  // Contact sheets, for checking the answer key by eye.
  for (let s = 0; s * 12 < all.length; s++) {
    await page.setViewport({ width: 1500, height: 1290 });
    await page.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(3,1fr);gap:4px;background:#888">${all.slice(s * 12, s * 12 + 12).map((c) => `<div style="height:318px;background:#fff;overflow:hidden"><b style="font:14px sans-serif">${c.id} → ${c.expect ?? 'not a chart'}</b><iframe style="border:0;width:900px;height:540px;transform:scale(.55);transform-origin:0 0;display:block" srcdoc="${c.html.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></iframe></div>`).join('')}</body>`);
    await page.screenshot({ path: `eval/output/sheet-${s + 1}.png` });
  }
  console.log(`${CHARTS.length} charts (${CHARTS.filter((c) => c.expect !== 'ok').length} flawed), ${NOT_CHARTS.length} other images.`);
} finally {
  await browser.close();
}
// Optional: a real chart that is not in the repository.
await copyFile('test/fixtures/no-cot-vs-aeci.png', `${DIR}/example.png`).catch(() => {});
