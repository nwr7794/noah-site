// The owner's page. Only index.js calls these, after it has checked the sign-in.
import { page } from './html.js';
import { day, escape } from './text.js';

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
  const rows = results.map(({ id, slug, title, date, public: open }) => {
    const name = escape(title);
    return `<li data-year="${date.slice(0, 4)}"><input type="checkbox" class="tick" aria-label="Select: ${name}"><a href="/${slug}">${name}</a>` +
      `<time datetime="${date}">${day(date, { year: 'numeric', month: 'short', day: 'numeric' })}</time>` +
      `<input type="checkbox" role="switch" data-post="${id}" aria-label="Public: ${name}"${open ? ' checked' : ''}></li>`;
  });
  const shown = results.filter((post) => post.public).length;
  const years = [...new Set(results.map((post) => post.date.slice(0, 4)))].map((year) => `<option>${year}</option>`);
  const tabs = ['All', 'Public', 'Private'].map((name) => `<button type="button" data-show="${name.toLowerCase()}" aria-pressed="false">${name} <span></span></button>`);
  const body = `<h1>Posts</h1><p class="soft" id="count">${shown} of ${results.length} are public</p>
<div class="filters">
<div class="tabs">${tabs.join('')}</div>
<input type="search" id="q" aria-label="Find by title" placeholder="Find by title" autocomplete="off">
<select id="year" aria-label="Year"><option value="">Any year</option>${years.join('')}</select>
</div>
<div class="bar"><input type="checkbox" class="tick" id="all" aria-label="Select all"><span id="picked"></span>
<div id="actions" hidden><button type="button" data-make="public">Make public</button><button type="button" data-make="private">Make private</button><button type="button" id="clear">Clear</button></div></div>
<ul class="inbox">${rows.join('\n')}</ul>
<p id="none" class="soft" hidden>No posts match.</p>
<h2>Settings</h2>
<ul class="list setting">${switches.join('\n')}</ul>
<form method="post" action="/admin/leave"><button>Sign out</button></form>
<div id="toast" hidden><span id="status" role="status"></span><button type="button" id="undo" hidden>Undo</button></div>`;
  return page({ title: 'Admin', path: '/admin', owner: true, about: on.about, body, script: '/admin.js' });
}

const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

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

export const totals = (env) => env.DB.prepare('SELECT COALESCE(SUM(public), 0) AS shown, COUNT(*) AS total FROM posts').first();
