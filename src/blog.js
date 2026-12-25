// The public blog: the list, one post, and its images. Private posts look exactly like missing ones.
import { missing, page } from './html.js';
import { day, escape, longDay, summary } from './text.js';

export async function list(env, view) {
  const { results } = await env.DB.prepare('SELECT slug, title, date FROM posts WHERE public = 1 ORDER BY date DESC, id DESC').all();
  let body = '';
  let year = '';
  for (const post of results) {
    if (post.date.slice(0, 4) !== year) {
      body += `${year && '</ul>'}<h2 class="year">${(year = post.date.slice(0, 4))}</h2><ul class="list">`;
    }
    body += `<li><a href="/${post.slug}">${escape(post.title)}</a><time datetime="${post.date}">${day(post.date, { month: 'short', day: 'numeric' })}</time></li>\n`;
  }
  return page({ path: '/', ...view, body: body ? body + '</ul>' : '<p class="soft">Nothing here yet.</p>' });
}

export async function show(env, slug, view) {
  const post = await env.DB.prepare('SELECT id, title, date, html, public FROM posts WHERE slug = ? AND (public = 1 OR ?)').bind(slug, view.owner ? 1 : 0).first();
  if (!post) return missing(view);
  const visibilityFilter = 'public = 1 OR ?';
  const [previous, next] = await Promise.all([
    env.DB.prepare(`SELECT slug, title FROM posts WHERE (${visibilityFilter}) AND (date < ? OR (date = ? AND id < ?)) ORDER BY date DESC, id DESC LIMIT 1`)
      .bind(view.owner ? 1 : 0, post.date, post.date, post.id).first(),
    env.DB.prepare(`SELECT slug, title FROM posts WHERE (${visibilityFilter}) AND (date > ? OR (date = ? AND id > ?)) ORDER BY date ASC, id ASC LIMIT 1`)
      .bind(view.owner ? 1 : 0, post.date, post.date, post.id).first(),
  ]);
  const visibility = view.owner
    ? `<div class="post-visibility"><label for="post-public">Public</label><input id="post-public" type="checkbox" role="switch" data-post="${escape(post.id)}"${post.public ? ' checked' : ''}><span id="status" role="status"></span></div>`
    : '';
  const more = previous || next
    ? `\n<nav class="more" aria-label="More posts">${previous ? `<a class="more-prev" href="/${escape(previous.slug)}" rel="prev"><span aria-hidden="true">←</span> ${escape(previous.title)}</a>` : ''}${next ? `<a class="more-next" href="/${escape(next.slug)}" rel="next">${escape(next.title)} <span aria-hidden="true">→</span></a>` : ''}</nav>`
    : '';
  const body = `<h1>${escape(post.title)}</h1><time datetime="${post.date}">${longDay(post.date)}</time>${visibility}\n<article>${post.html}</article>${more}`;
  return page({ title: post.title, path: '/' + slug, description: summary(post.html), type: 'article', noindex: !post.public, ...view, body, script: view.owner ? '/admin/post.js' : '' });
}

// WordPress used /2024/12/29/slug/. Those links must keep working, but must not reveal a private post.
export async function oldLink(env, slug, view) {
  const post = await env.DB.prepare('SELECT slug FROM posts WHERE slug = ? AND (public = 1 OR ?)').bind(slug, view.owner ? 1 : 0).first();
  return post ? new Response(null, { status: 301, headers: { Location: '/' + post.slug, 'Cache-Control': 'no-cache' } }) : missing(view);
}

export async function image(env, name, view) {
  const found = await env.DB.prepare(
    'SELECT type, body FROM images JOIN posts ON posts.id = images.post WHERE name = ? AND (public = 1 OR ?)').bind(name, view.owner ? 1 : 0).first();
  if (!found) return missing(view);
  return new Response(new Uint8Array(found.body), {
    headers: {
      'Content-Type': found.type, 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': view.owner ? 'private, no-store' : 'public, max-age=3600',
    },
  });
}
