// Every request enters here. Owner routes are checked in one place, before any handler runs.
import adminClient from './admin-client.txt';
import { admin, setEmailSubscribers, setRange, setVisibility } from './admin.js';
import { api } from './api.js';
import { enter, isOwner, leave, sameSite } from './auth.js';
import { image, list, oldLink, show } from './blog.js';
import { favicon, robots, sitemap } from './crawl.js';
import { feed } from './feed.js';
import { missing, page } from './html.js';
import { about, projects } from './pages.js';

const OWNER = {
  'GET /admin': (request, env) => admin(env),
  'GET /admin.js': () => new Response(adminClient, { headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' } }),
  'POST /admin/visibility': setVisibility,
  'POST /admin/visibility/range': setRange,
  'POST /admin/emails': setEmailSubscribers,
  'POST /admin/leave': leave,
};

async function route(request, env) {
  const { pathname } = new URL(request.url);
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  if (method === 'GET' && pathname === '/admin/enter') return (await enter(request, env)) || missing(false);

  if (pathname.startsWith('/api/')) return api(request, env, pathname);

  const owner = await isOwner(request, env);
  const action = OWNER[`${method} ${pathname}`];
  if (action) {
    if (!owner) return method === 'GET' && pathname === '/admin' ? signIn(env) : missing(false);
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
  if (pathname === '/') return list(env, owner);
  if (pathname === '/about') return page({ title: 'About', path: pathname, owner, body: about });
  if (pathname === '/projects') return page({ title: 'Projects', path: pathname, owner, body: projects });
  let match;
  if ((match = /^\/images\/([\w.-]+)$/.exec(pathname))) return image(env, match[1], owner);
  if ((match = /^\/\d{4}\/\d{2}\/\d{2}\/([\w-]+)\/?$/.exec(pathname))) return oldLink(env, match[1], owner);
  if ((match = /^\/([\w-]+)$/.exec(pathname))) return show(env, match[1], owner);
  return missing(owner);
}

const signIn = (env) =>
  page({ title: 'Admin', status: 401, body: `<h1>Admin</h1><p><a href="${env.SIGN_IN}">Sign in with Brain</a></p>` });

export default { fetch: route };
