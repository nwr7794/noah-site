// Private posts must never leak, and only Noah may change anything.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sign } from '../src/auth.js';
import { env, start } from './site.js';

let site;
before(async () => { site = await start(); });
after(() => site.stop());

test('a visitor never sees a private post, its old link or its image', async () => {
  assert.doesNotMatch(await (await site.get('/')).text(), /secret/i);
  const none = await (await site.get('/no-such-post')).text();
  for (const path of ['/secret', '/2025/02/09/secret/', '/images/b.png']) {
    const reply = await site.get(path);
    assert.equal(reply.status, 404, path);
    assert.equal(await reply.text(), none, path); // Same page as a post that does not exist.
  }
  assert.equal((await site.get('/images/a.png')).status, 200);
  assert.equal((await site.get('/secret', site.owner)).status, 200);
});

test('only a signed-in owner reaches the admin page and its actions', async () => {
  const wrong = [
    {},
    { Cookie: '__Host-owner=session.9999999999.' + '0'.repeat(64) },
    { Cookie: '__Host-owner=' + (await sign(env, 'login', 600)) }, // Made for another purpose.
    { Cookie: '__Host-owner=' + (await sign(env, 'session', -5)) }, // Expired.
  ];
  for (const headers of wrong) {
    const page = await site.get('/admin', headers);
    assert.equal(page.status, 401);
    assert.doesNotMatch(await page.text(), /secret/i);
    const change = await site.post('/admin/visibility', { ids: [2], public: true }, { ...headers, Origin: site.origin });
    assert.equal(change.status, 404);
  }
  const elsewhere = await site.post('/admin/visibility', { ids: [2], public: true }, { Cookie: site.cookie, Origin: 'https://evil.example' });
  assert.equal(elsewhere.status, 403);
  assert.equal((await site.get('/secret')).status, 404);
});

test('a login ticket from Brain signs in, and a forged or old one does not', async () => {
  const good = await site.get('/admin/enter?ticket=' + (await sign(env, 'login', 60)));
  assert.equal(good.status, 303);
  assert.match(good.headers.get('Set-Cookie'), /^__Host-owner=session\..*Secure; HttpOnly; SameSite=Lax/);
  for (const ticket of ['', 'login.9999999999.' + 'a'.repeat(64), await sign(env, 'login', -5), await sign(env, 'session', 60)]) {
    assert.equal((await site.get('/admin/enter?ticket=' + ticket)).status, 404);
  }
});

test('the owner can hide and show a post', async () => {
  const change = async (id, shown) => (await site.post('/admin/visibility', { ids: [id], public: shown }, site.owner)).json();
  assert.deepEqual(await change(1, false), { changed: [1], shown: 1, total: 3 });
  assert.equal((await site.get('/newest')).status, 404);
  assert.deepEqual(await change(1, true), { changed: [1], shown: 2, total: 3 });
  assert.equal((await site.get('/newest')).status, 200);
  for (const body of [{ ids: [], public: true }, { ids: ['2'], public: true }, { ids: [2] }]) assert.equal((await site.post('/admin/visibility', body, site.owner)).status, 400);
});

test('only a signed-in owner on the site can switch a range', async () => {
  const body = { from: '2024-01-01', to: '2026-12-31', public: false };
  assert.equal((await site.post('/admin/visibility/range', body)).status, 404);
  assert.equal((await site.post('/admin/visibility/range', body, { Cookie: site.cookie, Origin: 'https://evil.example' })).status, 403);
  assert.equal((await site.get('/newest')).status, 200); // Nothing changed.
});

test('a range switch refuses a body it does not understand', async () => {
  for (const body of [
    { from: '', to: '', public: true },               // Both sides open would touch everything at once.
    { from: '2025-2-9', to: '', public: true },       // Not a YYYY-MM-DD day.
    { from: '2026-01-01', to: '2025-01-01', public: false }, // From after to.
    { from: '2025-01-01', to: '', public: 'yes' },    // Not a boolean.
    { to: '2025-12-31', public: true },               // A side is missing.
  ]) {
    const reply = await site.post('/admin/visibility/range', body, site.owner);
    assert.equal(reply.status, 400, JSON.stringify(body));
  }
});

test('a range switch leaves posts that already have the value alone', async () => {
  const range = (body) => site.post('/admin/visibility/range', body, site.owner);
  await site.db.prepare("UPDATE posts SET updated = '2000-01-01 00:00:00' WHERE id = 2").run();
  const none = await range({ from: '2025-01-01', to: '2025-12-31', public: false }); // The only 2025 post is already private.
  assert.deepEqual(await none.json(), { changed: 0, shown: 2, total: 3 });
  assert.equal((await site.db.prepare('SELECT updated FROM posts WHERE id = 2').first()).updated, '2000-01-01 00:00:00');
  const one = await range({ from: '2025-01-01', to: '2025-12-31', public: true });
  assert.deepEqual(await one.json(), { changed: 1, shown: 3, total: 3 });
  assert.notEqual((await site.db.prepare('SELECT updated FROM posts WHERE id = 2').first()).updated, '2000-01-01 00:00:00');
  assert.equal((await site.get('/secret')).status, 200);
});

test('a range switch counts both end days in and lets each side stay open', async () => {
  const range = (body) => site.post('/admin/visibility/range', body, site.owner);
  const both = await range({ from: '2024-12-29', to: '2025-02-09', public: false }); // The end days themselves.
  assert.deepEqual(await both.json(), { changed: 2, shown: 1, total: 3 });
  assert.equal((await site.get('/older')).status, 404);
  assert.equal((await site.get('/secret', site.owner)).status, 200); // Hidden from readers, still there for Noah.
  assert.equal((await site.get('/newest')).status, 200); // 2026 is outside the range.
  const openEnd = await range({ from: '2026-01-01', to: '', public: false });
  assert.deepEqual(await openEnd.json(), { changed: 1, shown: 0, total: 3 });
  const openStart = await range({ from: '', to: '2024-12-31', public: true });
  assert.deepEqual(await openStart.json(), { changed: 1, shown: 1, total: 3 });
  assert.equal((await site.get('/older')).status, 200);
});

test('many posts switch at once, and the answer names only those that changed', async () => {
  const ids = [1, 2, 3, ...Array.from({ length: 400 }, (_, at) => at + 1000)];
  const change = async (shown) => (await site.post('/admin/visibility', { ids, public: shown }, site.owner)).json();
  await site.db.prepare('UPDATE posts SET public = id != 2').run();
  assert.deepEqual(await change(true), { changed: [2], shown: 3, total: 3 });
  assert.deepEqual((await change(false)).changed.sort(), [1, 2, 3]);
  await site.db.prepare('UPDATE posts SET public = id != 2').run();
});

test('only the owner can change a setting, and only a known one', async () => {
  assert.equal((await site.post('/admin/settings', { name: 'about', on: true }, { Origin: site.origin })).status, 404);
  for (const body of [{ name: 'about', on: 'yes' }, { name: 'other', on: true }, {}]) assert.equal((await site.post('/admin/settings', body, site.owner)).status, 400);
  assert.deepEqual(await (await site.post('/admin/settings', { name: 'email_subscribers', on: true }, site.owner)).json(), { on: true });
  assert.match(await (await site.get('/admin', site.owner)).text(), /data-setting="email_subscribers"[^>]* checked/);
});

test('About is hidden from readers until the owner switches it on', async () => {
  const seen = async () => [(await site.get('/about')).status, (await (await site.get('/')).text()).includes('/about'), (await (await site.get('/sitemap.xml')).text()).includes('/about')];
  assert.deepEqual(await seen(), [404, false, false]);
  assert.equal((await site.get('/about', site.owner)).status, 200);
  await site.post('/admin/settings', { name: 'about', on: true }, site.owner);
  assert.deepEqual(await seen(), [200, true, true]);
});
