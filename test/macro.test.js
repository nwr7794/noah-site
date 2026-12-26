// The macro pages: private, correct arithmetic, readable, and honest when FRED fails.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { chromium } from 'playwright';
import { CHARTS } from '../src/macro/catalog.js';
import { format, period, ticks } from '../src/macro/draw.js';
import { fakeFred } from './fred.js';
import { start } from './site.js';

let site, fred, normal;
before(async () => { fred = await fakeFred(); normal = fred.answer; site = await start({ fred: fred.origin }); });
beforeEach(() => { fred.answer = normal; });
after(async () => { await site.stop(); fred.stop(); });
const recent = (values) => values.map((value, at) => { // Monthly, newest last.
  const date = new Date(); date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() - values.length + 1 + at);
  return { date: date.toISOString().slice(0, 10), value: String(value) };
});

test('a visitor sees no sign of the macro pages, and FRED is not asked', async () => {
  const none = await (await site.get('/no-such-page')).text();
  fred.asked.length = 0;
  for (const path of ['/macro', '/macro/', '/macro/cpi', '/macro/cpi.svg', '/macro/none']) {
    const reply = await site.get(path);
    assert.equal(reply.status, 404, path);
    assert.equal(await reply.text(), none, path);
  }
  assert.equal(fred.asked.length, 0);
  for (const path of ['/', '/sitemap.xml', '/robots.txt', '/feed.xml']) assert.doesNotMatch(await (await site.get(path)).text(), /macro/i, path);
});

test('every chart in the catalog draws at each range', async () => {
  assert.equal(new Set(CHARTS.map((chart) => chart.id)).size, CHARTS.length);
  for (const { id, lines } of CHARTS) {
    assert.ok(lines.length <= 2, id);
    for (const range of ['1y', 'max']) {
      const reply = await site.get(`/macro/${id}.svg?range=${range}`, site.owner);
      const svg = await reply.text();
      assert.equal(reply.status, 200, id);
      assert.equal(reply.headers.get('Cache-Control'), 'private, no-store'); // FRED's data is never stored.
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/, id);
    }
  }
});

test('charts shade recessions and still draw when USREC fails', async () => {
  const get = async () => site.get('/macro/unemployment.svg?range=max', site.owner);
  const svg = await (await get()).text();
  assert.equal((svg.match(/<rect class="recession"/g) || []).length, 2);
  fred.answer = (query) => query.series_id === 'USREC' ? [500, {}] : normal(query);
  const reply = await get();
  assert.equal(reply.status, 200);
  assert.doesNotMatch(await reply.text(), /<rect class="recession"/);
});

test('totals, averages and ratios are right', async () => {
  const answers = { MTSDS133FMS: recent(Array(30).fill(-150000)), GDP: recent([20000, ...Array(29).fill(30000)]), PAYEMS: recent([...Array(27).fill(10), 100, 200, 330]) };
  fred.answer = ({ series_id: id }) => [200, { observations: answers[id] }];
  // 12 months of -$150 billion is -$1.8 trillion. Over $30 trillion that is -6%.
  assert.match(await (await site.get('/macro/deficit?range=1y', site.owner)).text(), /Share of GDP: <strong>−6\.00%<\/strong>/);
  assert.match(await (await site.get('/macro/payrolls?range=1y', site.owner)).text(), /3-month average: <strong>210K<\/strong>/);
});

test('all years end with the newest value, not with last month', async () => {
  const today = new Date().toISOString().slice(0, 10);
  fred.answer = (query) => [200, { observations: query.frequency === 'm' ? recent([4, 5, 6]).slice(0, 2) : [{ date: today, value: '7' }] }];
  const html = await (await site.get('/macro/fed-funds?range=max', site.owner)).text();
  assert.match(html, /Fed funds: <strong>7\.00%<\/strong>/);
  assert.match(html, /<td>7\.00%<\/td><\/tr><tr><td>[^<]*<\/td><td>5\.00%/);
});

test('a missing day is skipped, never drawn as zero', async () => {
  const rows = recent([4, 4.1, 4.2]);
  rows.push({ date: new Date().toISOString().slice(0, 10), value: '.' });
  fred.answer = () => [200, { observations: rows }];
  const html = await (await site.get('/macro/fed-funds?range=1y', site.owner)).text();
  assert.match(html, /Fed funds: <strong>4\.20%<\/strong>/);
});

test('when FRED fails the page says so, and the key stays secret', async () => {
  for (const answer of [[500, {}], [400, { error_message: 'bad key made-up-key' }], [200, { observations: [] }]]) {
    fred.answer = () => answer;
    const [svg, html] = [await site.get('/macro/cpi.svg', site.owner), await site.get('/macro/cpi', site.owner)];
    assert.deepEqual([svg.status, html.status], [502, 200]);
    const [svgText, htmlText] = [await svg.text(), await html.text()];
    for (const text of [svgText, htmlText]) {
      assert.match(text, /FRED (answered|has no)/);
      assert.doesNotMatch(text, /made-up-key/);
    }
    assert.doesNotMatch(htmlText, /<h2>Recent values<\/h2>|<table/);
  }
});

test('recent values are newest first and show gaps', async () => {
  const core = recent([1, 2, 3]);
  const all = core.slice(0, 2).map((row, at) => ({ ...row, value: String((at + 1) * 10) }));
  fred.answer = ({ series_id: id }) => [200, { observations: id === 'CPILFENS' ? core : all }];
  const html = await (await site.get('/macro/cpi', site.owner)).text();
  const table = /<table[\s\S]*?<\/table>/.exec(html)?.[0];
  const rows = [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((row) => [...row[1].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/g)].map((cell) => cell[1]));
  assert.deepEqual(rows[0], ['Date', 'Core', 'All items']);
  assert.deepEqual(rows[1].slice(1), ['3.00%', '–']);
  assert.deepEqual(rows[2].slice(1), ['2.00%', '20.00%']);
  assert.deepEqual(rows.map((row) => row[0]), ['Date', ...core.slice().reverse().map(({ date }) => period(core.map(({ date, value }) => [date, Number(value)]), date))]);
});

test('scales and numbers are readable', () => {
  assert.deepEqual(ticks(0.2, 3.9), [0, 1, 2, 3, 4]);
  assert.deepEqual(ticks(-6.2, 0), [-8, -6, -4, -2, 0]);
  assert.deepEqual([format(-0.004, '%'), format(-1.5, 'points'), format(6012.4, 'index'), format(71.25, 'index'), format(147.4, 'K')], ['0.00%', '−1.50', '6,012', '71.3', '147K']);
});

test('latest values show the period they cover', () => {
  assert.equal(period([['2026-04-01', 1], ['2026-07-01', 2]]), 'Q3 2026');
  assert.equal(period([['2026-10-01', 1], ['2026-11-01', 2]]), 'Nov 2026');
  assert.equal(period([['2026-01-31', 1], ['2026-02-28', 2]]), 'Feb 2026');
  assert.equal(period([['2026-12-18', 1], ['2026-12-23', 2]]), 'Dec 23, 2026');
  assert.equal(period([['2026-12-23', 2]]), 'Dec 23, 2026');
});

for (const [size, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
  test(`the owner goes from the site to a chart and back on a ${size}`, async () => {
    const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
    try {
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
      const [name, value] = site.cookie.split('=');
      await context.addCookies([{ name, value, url: site.origin.replace('http:', 'https:'), secure: true }]);
      const page = await context.newPage();
      const problems = [];
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      const fits = async (label) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${label} is wider than the screen`);
      mkdirSync('out', { recursive: true });
      await page.goto(site.origin);
      await page.getByRole('link', { name: 'Macro' }).click();
      for (const image of await page.locator('.charts img').all()) {
        await image.scrollIntoViewIfNeeded();
        await page.waitForFunction((element) => element.complete && element.naturalWidth > 0, await image.elementHandle());
      }
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: `out/${size}-macro.png`, fullPage: true });
      await fits('dashboard');
      await page.getByRole('link', { name: '5 years', exact: true }).click();
      await page.getByRole('heading', { name: 'Treasury yields' }).click();
      await page.waitForLoadState('load');
      assert.equal(new URL(page.url()).search, '?range=5y'); // The range stays.
      await page.screenshot({ path: `out/${size}-macro-chart.png`, fullPage: true });
      await fits('chart');
      await page.getByRole('link', { name: '← Macro' }).click();
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, '/macro?range=5y');
      assert.deepEqual(problems, []);
    } finally {
      await browser.close();
    }
  });
}
