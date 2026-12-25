// The owner's page. Only index.js calls these, after it has checked the sign-in.
import { page } from './html.js';
import { escape, longDay } from './text.js';

export async function admin(env) {
  const { results } = await env.DB.prepare('SELECT id, slug, title, date, public FROM posts ORDER BY date DESC, id DESC').all();
  const rows = results.map((post) =>
    `<li><span><a href="/${post.slug}">${escape(post.title)}</a><br><time datetime="${post.date}">${longDay(post.date)}</time></span>` +
    `<input type="checkbox" role="switch" data-post="${post.id}" aria-label="Public: ${escape(post.title)}"${post.public ? ' checked' : ''}></li>`);
  const shown = results.filter((post) => post.public).length;
  const body = `<h1>Posts</h1><p class="soft" id="count">${shown} of ${results.length} are public</p>
<p id="status" role="status"></p>
<ul class="list admin">${rows.join('\n')}</ul>
<form method="post" action="/admin/leave"><button>Sign out</button></form>`;
  return page({ title: 'Admin', path: '/admin', owner: true, body, script: '/admin.js' });
}

const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

// {id, public}. Answers with the new totals.
export async function setVisibility(request, env) {
  const { id, public: shown } = await request.json().catch(() => ({}));
  if (!Number.isInteger(id) || typeof shown !== 'boolean') return reply({ error: 'Bad request' }, 400);
  const change = await env.DB.prepare('UPDATE posts SET public = ?, updated = CURRENT_TIMESTAMP WHERE id = ?').bind(shown ? 1 : 0, id).run();
  if (!change.meta.changes) return reply({ error: 'No such post' }, 404);
  return reply(await totals(env));
}

export const totals = (env) => env.DB.prepare('SELECT COALESCE(SUM(public), 0) AS shown, COUNT(*) AS total FROM posts').first();
