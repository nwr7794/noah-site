import { isOn } from './settings.js';
import { escape } from './text.js';

export function robots(request) {
  const { hostname, origin } = new URL(request.url);
  const body = hostname.endsWith('.workers.dev')
    ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nDisallow: /admin\nSitemap: ${origin}/sitemap.xml\n`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' },
  });
}

export async function sitemap(env, request) {
  const { origin } = new URL(request.url);
  const { results } = await env.DB.prepare(
    'SELECT slug, substr(updated, 1, 10) AS lastmod FROM posts WHERE public = 1 ORDER BY date DESC, id DESC',
  ).all();
  const fixed = ['/', ...((await isOn(env, 'about')) ? ['/about'] : []), '/projects'];
  const urls = [
    ...fixed.map((path) => `<url><loc>${escape(origin + path)}</loc></url>`),
    ...results.map((post) => `<url><loc>${escape(`${origin}/${post.slug}`)}</loc><lastmod>${escape(post.lastmod)}</lastmod></url>`),
  ].join('\n');

  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-cache' },
  });
}

export function favicon() {
  return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1f1b16"/><text x="32" y="46" fill="#fff" font-family="system-ui,sans-serif" font-size="48" text-anchor="middle">r</text></svg>', {
    headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' },
  });
}
