// What readers see, in a real browser at phone and desktop size.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { start } from './site.js';

const PAGES = { home: '/', post: '/older', about: '/about', projects: '/projects', missing: '/nothing-here', admin: '/admin' };
let site, browser;
before(async () => {
  site = await start();
  browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  mkdirSync('out', { recursive: true });
});
after(async () => { await browser?.close(); await site.stop(); });

test('posts are listed newest first, by year, with no previews', async () => {
  const html = await (await site.get('/')).text();
  const order = ['2026', 'Newest &amp; best', 'Jun 25', '2024', 'Older', 'Dec 29'].map((text) => html.indexOf(text));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(!order.includes(-1));
  assert.ok(!html.includes('Hello'));
});

test('an old WordPress link leads to the post', async () => {
  const reply = await site.get('/2024/12/29/older/');
  assert.equal(reply.status, 301);
  assert.equal(reply.headers.get('Location'), '/older');
});

test('the RSS feed contains public posts and every page advertises it', async () => {
  const reply = await site.get('/feed.xml', site.owner);
  const xml = await reply.text();
  assert.equal(reply.status, 200);
  assert.match(reply.headers.get('Content-Type'), /^application\/rss\+xml; charset=utf-8$/);
  assert.equal(reply.headers.get('Cache-Control'), 'no-cache');
  assert.ok(xml.includes(`<link>${site.origin}</link>`));
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => match[1]);
  assert.equal(items.length, 2);
  const links = items.map((item) => item.match(/<link>(.*?)<\/link>/)[1]);
  assert.ok(links.every((link) => link.startsWith(`${site.origin}/`)));
  assert.deepEqual(items.map((item) => item.match(/<guid>(.*?)<\/guid>/)[1]), links);
  const dates = items.map((item) => Date.parse(item.match(/<pubDate>(.*?)<\/pubDate>/)[1]));
  assert.ok(dates[0] > dates[1]);
  assert.ok(xml.includes(`src=&quot;${site.origin}/images/`));
  assert.ok(xml.includes('&lt;p&gt;'));
  for (const path of ['/feed', '/feed/']) {
    const redirect = await site.get(path);
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('Location'), '/feed.xml');
  }
  assert.match(await (await site.get('/')).text(), /rel="alternate" type="application\/rss\+xml"/);
});

test('crawler files use the request origin and expose only public posts', async () => {
  const robots = await site.get('/robots.txt');
  assert.equal(robots.headers.get('Content-Type'), 'text/plain; charset=utf-8');
  assert.equal(robots.headers.get('Cache-Control'), 'no-cache');
  assert.equal(await robots.text(), `User-agent: *\nDisallow: /admin\nSitemap: ${site.origin}/sitemap.xml\n`);

  const map = await site.get('/sitemap.xml', site.owner);
  const xml = await map.text();
  assert.equal(map.headers.get('Content-Type'), 'application/xml; charset=utf-8');
  assert.equal(map.headers.get('Cache-Control'), 'no-cache');
  for (const path of ['/', '/about', '/projects', '/newest', '/older']) {
    assert.ok(xml.includes(`<loc>${site.origin}${path}</loc>`), path);
  }
  assert.ok(!xml.includes(`${site.origin}/secret`));
  assert.match(xml, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);

  const icon = await site.get('/favicon.svg');
  assert.match(icon.headers.get('Content-Type'), /image\/svg\+xml/);
  assert.equal(icon.headers.get('Cache-Control'), 'public, max-age=86400');
  assert.ok((await (await site.get('/')).text()).includes('<link rel="icon" href="/favicon.svg">'));
});

for (const [size, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
  test(`every page fits and loads light on a ${size}`, async () => {
    const context = await browser.newContext({ viewport: { width, height } });
    const [name, value] = site.cookie.split('=');
    for (const [label, path] of Object.entries(PAGES)) {
      const page = await context.newPage();
      const problems = [];
      page.on('pageerror', (error) => problems.push(String(error)));
      page.on('console', (message) => message.type() === 'error' && !/status of 404/.test(message.text()) && problems.push(message.text()));
      if (label === 'admin') await context.addCookies([{ name, value, url: site.origin.replace('http:', 'https:'), secure: true }]);
      const reply = await page.goto(site.origin + path, { waitUntil: 'load' });
      await page.screenshot({ path: `out/${size}-${label}.png` });
      assert.deepEqual(problems, [], label);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${label} is wider than the screen`);
      if (label !== 'admin') {
        assert.ok((await reply.body()).length < 14_000, `${label} is too heavy`); // Fits in the first network round trip.
        assert.equal(await page.locator('script').count(), 0, `${label} must not need JavaScript`);
      }
      await page.close();
    }
    await context.close();
  });
}

test('the owner can flip a switch', async () => {
  const context = await browser.newContext();
  const [name, value] = site.cookie.split('=');
  await context.addCookies([{ name, value, url: site.origin.replace('http:', 'https:'), secure: true }]);
  const page = await context.newPage();
  await page.goto(site.origin + '/admin');
  await page.getByRole('switch', { name: 'Public: Secret thoughts' }).check();
  await page.getByText('3 of 3 are public').waitFor();
  assert.equal((await site.get('/secret')).status, 200);
  await context.close();
});
