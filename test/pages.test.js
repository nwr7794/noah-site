// What readers see, in a real browser at phone and desktop size.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { escape, summary } from '../src/text.js';
import { start } from './site.js';

const PAGES = { home: '/', post: '/older', about: '/about', projects: '/projects', missing: '/nothing-here', admin: '/admin' };
let site, browser;
before(async () => {
  site = await start();
  await site.db.prepare("UPDATE settings SET value = 'on' WHERE name = 'about'").run();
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

test('public pages have sharing metadata and private or missing pages are noindex', async () => {
  for (const [path, title] of [['/', 'Robbie.life'], ['/about', 'About'], ['/projects', 'Projects']]) {
    const html = await (await site.get(path)).text();
    assert.ok(html.includes(`<link rel="canonical" href="https://robbie.life${path}">`), path);
    assert.ok(html.includes(`<meta property="og:title" content="${escape(title)}">`), path);
    assert.ok(html.includes('<meta property="og:site_name" content="Robbie.life">'), path);
    assert.ok(html.includes('<meta name="description" content="Noah&#39;s blog, projects and notes.">'), path);
    assert.ok(html.includes('<meta property="og:type" content="website">'), path);
  }

  const post = await (await site.get('/newest')).text();
  const title = post.match(/<h1>(.*?)<\/h1>/)[1];
  const article = post.match(/<article>([\s\S]*?)<\/article>/)[1];
  assert.ok(post.includes('<link rel="canonical" href="https://robbie.life/newest">'));
  assert.ok(post.includes(`<meta property="og:title" content="${title}">`));
  assert.ok(post.includes(`<meta name="description" content="${escape(summary(article))}">`));
  assert.ok(post.includes('<meta property="og:type" content="article">'));

  assert.equal(summary('<p>A &amp; B</p><p>C</p>'), 'A & B C');
  assert.equal(summary('<p>A <a href="/x">link</a>, <strong>bold</strong>.<br>Next</p>'), 'A link, bold. Next');
  const long = summary('<p>' + 'word '.repeat(80) + '</p>');
  assert.ok(long.length <= 156 && long.endsWith('word…'));

  for (const reply of [
    await site.get('/nothing-here'), await site.get('/admin'),
    await site.get('/admin', site.owner), await site.get('/secret', site.owner),
  ]) {
    const html = await reply.text();
    assert.ok(html.includes('<meta name="robots" content="noindex">'));
    assert.doesNotMatch(html, /canonical|og:|name="description"/);
  }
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

test('the owner can change visibility while reading a post', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const [name, value] = site.cookie.split('=');
  await context.addCookies([{ name, value, url: site.origin.replace('http:', 'https:'), secure: true }]);
  await site.db.prepare('UPDATE posts SET public = 0 WHERE id = 2').run();
  const page = await context.newPage();
  await page.goto(site.origin + '/secret');
  await page.screenshot({ path: 'out/phone-owner-post.png' });
  const visibility = page.locator('[data-post="2"]');
  assert.equal(await visibility.isChecked(), false);
  assert.equal(await page.locator('script[src="/admin/post.js"]').count(), 1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  await visibility.check();
  await page.waitForFunction(() => {
    const input = document.querySelector('[data-post="2"]');
    return input.checked && !input.disabled;
  });
  const reader = await site.get('/secret');
  assert.equal(reader.status, 200);
  const readerHtml = await reader.text();
  assert.doesNotMatch(readerHtml, /<script|<input|data-post/);

  await context.route('**/admin/visibility', (route) => route.abort());
  await visibility.uncheck();
  await page.getByText('That did not save. Try again.').waitFor();
  assert.equal(await visibility.isChecked(), true);
  assert.equal((await site.get('/secret')).status, 200);
  await context.close();
});

test('posts link to adjacent posts in date and id order without exposing private posts', async () => {
  const posts = [
    [1, 'sample-old', 'Sample old', '2024-01-01', '<p>Sample.</p>', 1],
    [2, 'sample-hidden', 'Sample hidden', '2024-02-01', '<p>Sample.</p>', 0],
    [3, 'sample-current', 'Q & A', '2024-03-01', '<p>Sample.</p>', 1],
    [4, 'sample-new', 'Sample new', '2024-03-01', '<p>Sample.</p>', 1],
  ];
  const sample = await start({ posts });
  try {
    const links = async (path, headers) => {
      const html = await (await sample.get(path, headers)).text();
      const nav = html.split('</article>')[1];
      return [...nav.matchAll(/<a\b[^>]*>/g)].map(([tag]) => [
        /rel="(\w+)"/.exec(tag)?.[1], /href="([^"]+)"/.exec(tag)?.[1],
      ]);
    };
    assert.deepEqual(await links('/sample-old'), [['next', '/sample-current']]);
    assert.deepEqual(await links('/sample-current'), [['prev', '/sample-old'], ['next', '/sample-new']]);
    assert.deepEqual(await links('/sample-new'), [['prev', '/sample-current']]);
    assert.deepEqual(await links('/sample-current', sample.owner), [['prev', '/sample-hidden'], ['next', '/sample-new']]);
    const current = await (await sample.get('/sample-current')).text();
    assert.ok(current.includes('<span aria-hidden="true">←</span> Sample old'));
    assert.ok(!current.includes('Sample hidden'));
    const newest = await (await sample.get('/sample-new')).text();
    assert.ok(newest.includes('<span aria-hidden="true">←</span> Q &amp; A'));

    const solo = await start({ posts: [[1, 'sample-solo', 'Sample solo', '2024-01-01', '<p>Sample.</p>', 1]] });
    try {
      assert.doesNotMatch(await (await solo.get('/sample-solo')).text(), /<nav class="more"/);
    } finally {
      await solo.stop();
    }
  } finally {
    await sample.stop();
  }
});

test('the owner can make a year private with two taps, without touching other years', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const [name, value] = site.cookie.split('=');
  await context.addCookies([{ name, value, url: site.origin.replace('http:', 'https:'), secure: true }]);
  const page = await context.newPage();
  let saves = 0;
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().startsWith(site.origin + '/admin/visibility')) saves++; });
  await page.goto(site.origin + '/admin');
  const shown = page.locator('.admin li:not([hidden])');
  const makePublic = page.locator('[data-make=public]');
  const makePrivate = page.locator('[data-make=private]');
  assert.equal(await shown.count(), 3); // No date picked: every post is listed.
  assert.equal(await makePublic.textContent(), 'Make public');
  assert.equal(await makePrivate.textContent(), 'Make private');
  assert.ok(await makePublic.isDisabled() && await makePrivate.isDisabled());
  await page.getByLabel('From').fill('2025-01-01');
  await page.getByLabel('To').fill('2025-12-31');
  assert.equal(await shown.count(), 1); // Only the range, hidden in the browser.
  assert.equal(await shown.getByRole('link').textContent(), 'Secret thoughts');
  assert.equal(saves, 0);
  assert.equal(await makePublic.textContent(), 'Make 0 public');
  assert.ok(await makePublic.isDisabled());
  assert.equal(await makePrivate.textContent(), 'Make 1 private');
  await makePrivate.click(); // One tap only asks again.
  assert.equal(await makePrivate.textContent(), 'Tap again to confirm');
  assert.equal((await site.get('/secret')).status, 200);
  await page.waitForTimeout(4100); // The ask gives up after four seconds.
  assert.equal(await makePrivate.textContent(), 'Make 1 private');
  await makePrivate.click();
  await makePrivate.click();
  await page.getByText('2 of 3 are public').waitFor();
  await page.getByText('1 post is now private').waitFor();
  assert.equal(saves, 1);
  assert.equal((await site.get('/secret')).status, 404);
  assert.equal((await site.get('/newest')).status, 200); // 2026 is outside the range.
  assert.equal(await makePrivate.textContent(), 'Make 0 private');
  assert.ok(await makePrivate.isDisabled());
  assert.equal(await makePublic.textContent(), 'Make 1 public');
  await context.route('**/admin/visibility/range', (route) => route.abort()); // A failed save moves nothing.
  await makePublic.click();
  await makePublic.click();
  await page.getByText('That did not save. Try again.').waitFor();
  assert.equal((await site.get('/secret')).status, 404);
  assert.equal(await makePublic.textContent(), 'Make 1 public');
  assert.ok(await makePublic.isEnabled());
  await context.unroute('**/admin/visibility/range');
  await page.getByLabel('From').fill('');
  await page.getByLabel('To').fill('');
  assert.equal(await shown.count(), 3); // Clearing the dates shows every post again.
  assert.equal(await makePublic.textContent(), 'Make public');
  assert.ok(await makePublic.isDisabled() && await makePrivate.isDisabled());
  await context.close();
});
