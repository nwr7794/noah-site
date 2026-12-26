// Starts the real Worker in Cloudflare's runtime with an empty local database and sample posts. Tests share this.
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { sign } from '../src/auth.js';

const root = new URL('../', import.meta.url);
export const env = { SITE_KEY: 'test-key-with-no-access-to-anything-at-all' };
export const POSTS = [
  [1, 'newest', 'Newest & best', '2026-06-25', '<p>Hello</p>', 1],
  [2, 'secret', 'Secret thoughts', '2025-02-09', '<p>Nobody sees this</p>', 0],
  [3, 'older', 'Older', '2024-12-29', '<p>Old <img src="/images/a.png" alt=""></p>', 1],
];

// fred: the address of a stand-in FRED. test/fred.js makes one. Tests never call the real one.
export async function start({ port = 0, posts = POSTS, persist = false, fred } = {}) {
  const { outputFiles } = await build({
    entryPoints: [new URL('src/index.js', root).pathname], bundle: true, format: 'esm', write: false,
    loader: { '.css': 'text', '.txt': 'text' },
  });
  const worker = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: '2026-12-01', port, cf: false,
    bindings: { ...env, SIGN_IN: 'https://sign-in.example/', ...(fred && { FRED: fred, FRED_API_KEY: 'made-up-key' }) },
    d1Databases: ['DB'], d1Persist: persist,
  }));
  const db = await worker.getD1Database('DB');
  for (const name of readdirSync(new URL('migrations/', root)).sort()) {
    const sql = readFileSync(new URL('migrations/' + name, root), 'utf8').replace(/--.*$/gm, '');
    // Keep the final statement inside each trigger together with its END.
    await db.batch(sql.split(/;(?!\s*END\b)/i).filter((part) => part.trim()).map((part) => db.prepare(part)));
  }
  const add = db.prepare('INSERT INTO posts (id, slug, title, date, html, public, source) VALUES (?, ?, ?, ?, ?, ?, ?)');
  await db.batch(posts.map((post) => add.bind(...post, 'test:' + post[0])));
  if (posts === POSTS) {
    await db.exec("INSERT INTO images VALUES ('a.png', 3, 'image/png', X'89504E47'), ('b.png', 2, 'image/png', X'89504E47')");
  }
  const { origin } = await worker.ready;
  const cookie = '__Host-owner=' + (await sign(env, 'session', 86400));
  const get = (path, headers = {}) => fetch(origin + path, { headers, redirect: 'manual' });
  const post = (path, body, headers = {}) =>
    fetch(origin + path, { method: 'POST', body: JSON.stringify(body), headers, redirect: 'manual' });
  return { origin, db, cookie, get, post, owner: { Cookie: cookie, Origin: origin }, stop: () => worker.dispose() };
}
