// The one way in for content. The WordPress import and Brain's publish function both use it.
// Each call carries a short-lived `publish` token signed with SITE_KEY.
import { valid } from './auth.js';
import { render } from './markdown.js';
import { slugify } from './text.js';

const RESERVED = ['about', 'projects', 'admin', 'images', 'api', 'feed', 'search'];
const IMAGES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const MAX_IMAGE = 1_900_000; // A database row holds 2 MB.
const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const bad = (error, status = 400) => reply({ error }, status);

export async function api(request, env, pathname) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!(await valid(env, 'publish', token))) return bad('Not allowed', 403);
  if (request.method === 'POST' && pathname === '/api/posts') return savePost(request, env);
  if (request.method === 'POST' && pathname === '/api/publish') return publishPost(request, env);
  const name = /^\/api\/images\/([\w-]+\.(\w+))$/.exec(pathname);
  if (request.method === 'PUT' && name) return saveImage(request, env, name[1], IMAGES[name[2]]);
  return bad('Not found', 404);
}

async function freeSlug(env, wanted, self = 0) {
  for (let n = 1; ; n++) {
    const slug = n === 1 ? wanted : `${wanted}-${n}`;
    if (RESERVED.includes(slug)) continue;
    if (!(await env.DB.prepare('SELECT 1 FROM posts WHERE slug = ? AND id != ?').bind(slug, self).first())) return slug;
  }
}

// {source, title, date, html or markdown, slug?, tags?, public?, update?}
// A new post is private unless `public` is true. An existing post keeps its visibility, and changes only with:
// - `update: true`: new text at the same address (the WordPress import)
// - `update: 'private'`: a new preview, refused once the post is public. Its address follows the title.
// The reply has a new `revision` for this exact text. Publishing needs it.
async function savePost(request, env) {
  const post = await request.json().catch(() => ({}));
  if (!/^(wordpress|notion):[\w-]+$/.test(post.source || '')) return bad('source must be wordpress:<id> or notion:<id>');
  if (typeof post.title !== 'string' || !post.title.trim()) return bad('title is missing');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(post.date || '') || Number.isNaN(Date.parse(post.date))) return bad('date must be YYYY-MM-DD');
  const html = typeof post.html === 'string' ? post.html : typeof post.markdown === 'string' ? render(post.markdown) : '';
  if (!html.trim()) return bad('The post is empty');
  const title = post.title.trim();
  const tags = JSON.stringify(post.tags || []);
  const revision = crypto.randomUUID();

  const old = await env.DB.prepare('SELECT id, slug, public FROM posts WHERE source = ?').bind(post.source).first();
  const preview = post.update === 'private';
  if (old && post.update !== true && !(preview && !old.public)) return reply({ error: 'Already on the site', ...old }, 409);
  if (old) {
    const slug = preview ? await freeSlug(env, slugify(title), old.id) : old.slug;
    const steps = [env.DB.prepare('UPDATE posts SET slug = ?, title = ?, date = ?, html = ?, tags = ?, revision = ?, updated = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(slug, title, post.date, html, tags, revision, old.id)];
    if (preview) steps.push(env.DB.prepare('DELETE FROM images WHERE post = ?').bind(old.id)); // The preview sends them again.
    await env.DB.batch(steps);
    return reply({ ...old, slug, revision });
  }
  const slug = await freeSlug(env, slugify(post.slug || title));
  const added = await env.DB.prepare('INSERT INTO posts (slug, title, date, html, public, tags, source, revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, slug, public, revision')
    .bind(slug, title, post.date, html, post.public === true ? 1 : 0, tags, post.source, revision).first();
  return reply(added, 201);
}

// {source, revision}. Safe to repeat. The database compares the revision as it publishes,
// so a newer preview is never published on the word given for an older one.
async function publishPost(request, env) {
  const { source, revision } = await request.json().catch(() => ({}));
  const post = await env.DB.prepare('UPDATE posts SET public = 1, updated = CURRENT_TIMESTAMP WHERE source = ? AND revision = ? RETURNING id, slug, public')
    .bind(String(source), String(revision)).first();
  if (post) return reply(post);
  const known = await env.DB.prepare('SELECT 1 FROM posts WHERE source = ?').bind(String(source)).first();
  return known ? bad('Not the latest preview', 412) : bad('No such post', 404);
}

async function saveImage(request, env, name, type) {
  const post = Number(new URL(request.url).searchParams.get('post'));
  const body = await request.arrayBuffer();
  if (!type) return bad('Use png, jpg, webp or gif');
  if (!body.byteLength || body.byteLength > MAX_IMAGE) return bad('The image must be under 1.9 MB', 413);
  if (!(await env.DB.prepare('SELECT 1 FROM posts WHERE id = ?').bind(post).first())) return bad('No such post', 404);
  await env.DB.prepare('INSERT INTO images (name, post, type, body) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO NOTHING').bind(name, post, type, body).run();
  return reply({ url: '/images/' + name });
}
