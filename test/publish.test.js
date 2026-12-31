// Content arrives through one signed door, starts private, and is never replaced by accident.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { clean } from '../scripts/wordpress.js';
import { sign } from '../src/auth.js';
import { env, start } from './site.js';

let site;
let headers;
const draft = { source: 'notion:abc', title: "Noah's First Post!", date: '2026-12-25', markdown: 'Hello <script>alert(1)</script>' };
before(async () => {
  site = await start();
  headers = { Authorization: 'Bearer ' + (await sign(env, 'publish', 60)) };
});
after(() => site.stop());

test('only a publish token gets in', async () => {
  for (const wrong of [{}, site.owner, { Authorization: 'Bearer ' + (await sign(env, 'session', 60)) }]) {
    assert.equal((await site.post('/api/posts', draft, wrong)).status, 403);
  }
});

test('a new post is private, and its text cannot run code', async () => {
  const reply = await site.post('/api/posts', draft, headers);
  assert.equal(reply.status, 201);
  assert.equal((await reply.json()).slug, 'noahs-first-post');
  assert.equal((await site.get('/noahs-first-post')).status, 404);
  const ownerPage = await (await site.get('/noahs-first-post', site.owner)).text();
  assert.match(ownerPage, /<script src="\/admin\/post\.js" defer><\/script>/);
  assert.ok(ownerPage.includes('Hello &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.doesNotMatch(ownerPage, /<script>alert/);
});

test('publishing the same page again changes nothing unless asked, and keeps its visibility', async () => {
  assert.equal((await site.post('/api/posts', { ...draft, title: 'Changed', public: true }, headers)).status, 409);
  const update = await site.post('/api/posts', { ...draft, title: 'Changed', public: true, update: true }, headers);
  const { slug, public: shown } = await update.json();
  assert.deepEqual([slug, shown], ['noahs-first-post', 0]);
});

test('a new preview replaces a private post but never a public one', async () => {
  const page = { ...draft, source: 'notion:flow', title: '6/25 - note to self', update: 'private' };
  const first = await (await site.post('/api/posts', page, headers)).json();
  const second = await (await site.post('/api/posts', { ...page, title: 'Real title', markdown: 'Better' }, headers)).json();
  assert.deepEqual([second.id, second.slug, second.public], [first.id, 'real-title', 0]);
  assert.equal((await site.get('/real-title')).status, 404);
  assert.equal((await site.post('/api/publish', { source: 'notion:flow' }, { Origin: site.origin })).status, 403);
  assert.equal((await site.post('/api/publish', { source: 'notion:none' }, headers)).status, 404);
  assert.equal((await site.post('/api/publish', { source: 'notion:flow', revision: second.revision }, headers)).status, 200);
  assert.match(await (await site.get('/real-title')).text(), /Better/);
  assert.equal((await site.post('/api/posts', { ...page, markdown: 'Worse' }, headers)).status, 409);
});

test('only the exact preview that was confirmed can be published', async () => {
  const page = { ...draft, source: 'notion:exact', title: 'Exact', update: 'private' };
  const save = async markdown => (await (await site.post('/api/posts', { ...page, markdown }, headers)).json()).revision;
  const publish = async revision => (await site.post('/api/publish', { source: page.source, revision }, headers)).status;
  const first = await save('Draft A');
  const second = await save('Draft B');
  for (const wrong of [first, undefined, null, '']) assert.equal(await publish(wrong), 412);
  assert.equal((await site.get('/exact')).status, 404);
  assert.equal(await publish(second), 200);
  assert.equal(await publish(second), 200); // A repeat after a lost answer.
  assert.match(await (await site.get('/exact')).text(), /Draft B/);
  // Any later change of the text ends the old approval too.
  await site.post('/api/posts', { ...page, markdown: 'Draft C', update: true }, headers);
  assert.equal(await publish(second), 412);
});

test('a post cannot take the address of a page or another post', async () => {
  const slug = async (source, title) => (await (await site.post('/api/posts', { ...draft, source, title }, headers)).json()).slug;
  assert.equal(await slug('notion:a1', 'About'), 'about-2');
  assert.equal(await slug('notion:a2', 'Older'), 'older-2');
});

test('incomplete posts are refused', async () => {
  for (const part of [{ source: 'x' }, { title: ' ' }, { date: '2026-13-45' }, { markdown: '' }]) {
    assert.equal((await site.post('/api/posts', { ...draft, source: 'notion:new', ...part }, headers)).status, 400);
  }
});

test('an image follows the visibility of its post', async () => {
  const { id } = await (await site.post('/api/posts', { ...draft, source: 'notion:pic', title: 'Pic', public: true }, headers)).json();
  const put = (name, post) => fetch(`${site.origin}/api/images/${name}?post=${post}`, { method: 'PUT', body: new Uint8Array([1, 2, 3]), headers });
  assert.equal((await put('c.png', id)).status, 200);
  assert.equal((await put('c.svg', id)).status, 400);
  assert.equal((await put('d.png', 999)).status, 404);
  assert.deepEqual([...new Uint8Array(await (await site.get('/images/c.png')).arrayBuffer())], [1, 2, 3]);
  await site.post('/admin/visibility', { ids: [id], public: false }, site.owner);
  assert.equal((await site.get('/images/c.png')).status, 404);
});

test('WordPress markup becomes plain HTML with local links and images', () => {
  const { html, images } = clean(
    '<!-- x --><p class="wp-block-paragraph">See <a href="http://robbie.life/2022/01/07/can-the-fed/">this</a></p>' +
    '<figure class="a"><img data-id="1" src="https://noahroberts351679784.wordpress.com/wp-content/uploads/a.jpeg?w=1024" alt="A &amp; B" class="z"></figure>');
  assert.equal(images[0].url, 'https://noahroberts351679784.wordpress.com/wp-content/uploads/a.jpeg');
  assert.equal(html, `<p>See <a href="/can-the-fed">this</a></p><figure><img src="/images/${images[0].name}" alt="A &amp; B" loading="lazy"></figure>`);
});

test('history keeps published text once per change, including a return to older text', async () => {
  const page = { ...draft, source: 'notion:versions', title: 'Versions', html: '<p>First</p>' };
  const { id, revision } = await (await site.post('/api/posts', page, headers)).json();
  const versions = async () => (await site.db.prepare(
    'SELECT html FROM post_versions WHERE post = ? ORDER BY id').bind(id).all()).results.map(row => row.html);
  assert.deepEqual(await versions(), []);
  for (let i = 0; i < 2; i++) {
    assert.equal((await site.post('/api/publish', { source: page.source, revision }, headers)).status, 200);
  }
  assert.deepEqual(await versions(), [page.html]);
  const second = '<p>Second</p>';
  assert.equal((await site.post('/api/posts', { ...page, html: second, update: true }, headers)).status, 200);
  await site.post('/admin/visibility', { ids: [id], public: false }, site.owner);
  await site.post('/api/posts', { ...page, update: 'private' }, headers);
  assert.deepEqual(await versions(), [page.html, second]);
  assert.equal((await site.get('/versions')).status, 404);
  await site.post('/admin/visibility', { ids: [id], public: true }, site.owner);
  assert.deepEqual(await versions(), [page.html, second, page.html]);
  assert.equal(await site.db.prepare('SELECT count(*) AS n FROM post_versions WHERE post = 1').first('n'), 1);
});
