// Every request enters here. Owner routes are checked in one place, before any handler runs.
import adminClient from './admin-client.txt';
import postClient from './post-client.txt';
import { admin, setting, setVisibility } from './admin.js';
import { api } from './api.js';
import { enter, isOwner, leave, sameSite } from './auth.js';
import { image, list, oldLink, show } from './blog.js';
import { favicon, robots, sitemap } from './crawl.js';
import { feed } from './feed.js';
import { missing, page } from './html.js';
import { macro } from './macro/index.js';
import { about, projects } from './pages.js';
import { search } from './search.js';
import { isOn } from './settings.js';

const OWNER = {
  'GET /admin': (request, env) => admin(env),
  'GET /admin.js': () => new Response(adminClient, { headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' } }),
  'GET /admin/post.js': () => new Response(postClient, { headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' } }),
  'POST /admin/visibility': setVisibility,
  'POST /admin/settings': setting,
  'POST /admin/leave': leave,
};

async function route(request, env) {
  const { pathname } = new URL(request.url);
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  if (method === 'GET' && pathname === '/admin/enter') return (await enter(request, env)) || missing();

  if (pathname.startsWith('/api/')) return api(request, env, pathname);

  const owner = await isOwner(request, env);
  const action = OWNER[`${method} ${pathname}`];
  if (action) {
    if (!owner) return method === 'GET' && pathname === '/admin' ? signIn(env) : missing();
    if (method !== 'GET' && !sameSite(request)) return new Response('Forbidden', { status: 403 });
    return action(request, env);
  }
  if (method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });

  if (pathname === '/robots.txt') return robots(request);
  if (pathname === '/sitemap.xml') return sitemap(env, request);
  if (pathname === '/favicon.svg') return favicon();
  if (pathname === '/feed.xml') return feed(env, request);
  if (pathname === '/feed' || pathname === '/feed/') {
    return new Response(null, { status: 301, headers: { Location: '/feed.xml' } });
  }
  // What this visitor sees on every page: the Admin link for the owner, and the About link once Noah switches it on.
  const view = { owner, about: await isOn(env, 'about') };
  if (pathname === '/') return list(env, view);
  if (/^\/macro(\/|$)/.test(pathname)) return owner ? macro(request, env, view) : missing(view);
  if (pathname === '/about') return view.about || owner ? page({ title: 'About', path: pathname, noindex: !view.about, ...view, body: about }) : missing(view);
  if (pathname === '/projects') return page({ title: 'Projects', path: pathname, ...view, body: projects });
  if (pathname === '/search') return search(request, env, view);
  let match;
  if ((match = /^\/images\/([\w.-]+)$/.exec(pathname))) return image(env, match[1], view);
  if ((match = /^\/\d{4}\/\d{2}\/\d{2}\/([\w-]+)\/?$/.exec(pathname))) return oldLink(env, match[1], view);
  if ((match = /^\/([\w-]+)$/.exec(pathname))) return show(env, match[1], view);
  return missing(view);
}

const signIn = (env) =>
  page({ title: 'Admin', status: 401, body: `<h1>Admin</h1><p><a href="${env.SIGN_IN}">Sign in with Brain</a></p>` });

export default { fetch: route };
