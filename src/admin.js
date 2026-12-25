// The owner's page. Only index.js calls these, after it has checked the sign-in.
import { page } from './html.js';
import { escape, longDay } from './text.js';

const SETTINGS = {
  about: ['Show the About page', 'While it is off, only you can open <a href="/about">it</a>.'],
  email_subscribers: ['Email subscribers about new posts', 'No email service is connected yet, so nothing is sent.'],
};

export async function admin(env) {
  const { results } = await env.DB.prepare('SELECT id, slug, title, date, public FROM posts ORDER BY date DESC, id DESC').all();
  const { results: saved } = await env.DB.prepare('SELECT name, value FROM settings').all();
  const on = Object.fromEntries(saved.map(({ name, value }) => [name, value === 'on']));
  const switches = Object.entries(SETTINGS).map(([name, [label, note]]) =>
    `<li><span>${label}<br><span class="soft">${note}</span></span><input type="checkbox" role="switch" data-setting="${name}" aria-label="${label}"${on[name] ? ' checked' : ''}></li>`);
  const rows = results.map((post) =>
    `<li data-date="${post.date}"><span><a href="/${post.slug}">${escape(post.title)}</a><br><time datetime="${post.date}">${longDay(post.date)}</time></span>` +
    `<input type="checkbox" role="switch" data-post="${post.id}" aria-label="Public: ${escape(post.title)}"${post.public ? ' checked' : ''}></li>`);
  const shown = results.filter((post) => post.public).length;
  const body = `<ul class="list setting">${switches.join('\n')}</ul>
<h1>Posts</h1><p class="soft" id="count">${shown} of ${results.length} are public</p>
<p id="status" role="status"></p>
<div class="range">
<label>From <input type="date" id="from"></label>
<label>To <input type="date" id="to"></label>
<button type="button" data-make="public" disabled>Make public</button>
<button type="button" data-make="private" disabled>Make private</button>
</div>
<ul class="list admin">${rows.join('\n')}</ul>
<form method="post" action="/admin/leave"><button>Sign out</button></form>`;
  return page({ title: 'Admin', path: '/admin', owner: true, about: on.about, body, script: '/admin.js' });
}

const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// {ids, public}. Answers with the ids that changed, so the page can undo exactly that, and the new totals.
export async function setVisibility(request, env) {
  const { ids, public: shown } = await request.json().catch(() => ({}));
  if (typeof shown !== 'boolean' || !Array.isArray(ids) || !ids.length || !ids.every(Number.isInteger)) return reply({ error: 'Bad request' }, 400);
  const value = shown ? 1 : 0;
  // One JSON value, because a query takes at most 100 parameters.
  const { results } = await env.DB.prepare(
    'UPDATE posts SET public = ?, updated = CURRENT_TIMESTAMP WHERE public != ? AND id IN (SELECT value FROM json_each(?)) RETURNING id',
  ).bind(value, value, JSON.stringify(ids)).all();
  return reply({ changed: results.map((post) => post.id), ...(await totals(env)) });
}

// {name, on}
export async function setting(request, env) {
  const { name, on } = await request.json().catch(() => ({}));
  if (!Object.hasOwn(SETTINGS, name) || typeof on !== 'boolean') return reply({ error: 'Bad request' }, 400);
  await env.DB.prepare('UPDATE settings SET value = ? WHERE name = ?').bind(on ? 'on' : 'off', name).run();
  return reply({ on });
}

// {from, to, public}. Every post between the two days, both counted in. An empty side is open.
export async function setRange(request, env) {
  const { from, to, public: shown } = await request.json().catch(() => ({}));
  const sides = [from, to].every((side) => typeof side === 'string' && (side === '' || DAY.test(side)));
  if (typeof shown !== 'boolean' || !sides) return reply({ error: 'Bad request' }, 400);
  if ((!from && !to) || (from && to && from > to)) return reply({ error: 'Bad request' }, 400); // Never everything by accident.
  const value = shown ? 1 : 0;
  const where = ['public != ?'];
  const values = [value, value];
  if (from) { where.push('date >= ?'); values.push(from); }
  if (to) { where.push('date <= ?'); values.push(to); }
  const change = await env.DB.prepare(`UPDATE posts SET public = ?, updated = CURRENT_TIMESTAMP WHERE ${where.join(' AND ')}`).bind(...values).run();
  const sums = await totals(env);
  return reply({ changed: change.meta.changes, shown: sums.shown, total: sums.total });
}

export const totals = (env) => env.DB.prepare('SELECT COALESCE(SUM(public), 0) AS shown, COUNT(*) AS total FROM posts').first();
