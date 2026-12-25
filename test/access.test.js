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
    const change = await site.post('/admin/visibility', { id: 2, public: true }, { ...headers, Origin: site.origin });
    assert.equal(change.status, 404);
  }
  const elsewhere = await site.post('/admin/visibility', { id: 2, public: true }, { Cookie: site.cookie, Origin: 'https://evil.example' });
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
  const change = async (id, shown) => (await site.post('/admin/visibility', { id, public: shown }, site.owner)).json();
  assert.deepEqual(await change(1, false), { shown: 1, total: 3 });
  assert.equal((await site.get('/newest')).status, 404);
  assert.deepEqual(await change(1, true), { shown: 2, total: 3 });
  assert.equal((await site.get('/newest')).status, 200);
  assert.equal((await site.post('/admin/visibility', { id: 99, public: true }, site.owner)).status, 404);
});
