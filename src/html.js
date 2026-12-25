// Page shell and small helpers. Every page is plain HTML with the style inline, so a visit is one request.
import css from './style.css';
import { escape } from './text.js';

const SITE = 'Robbie.life';
const SITE_URL = 'https://robbie.life';
const DESCRIPTION = "Noah's blog, projects and notes.";
const NAV = [['/', 'Blog'], ['/about', 'About'], ['/projects', 'Projects'], ['/search', 'Search']];

export function page({ title, path = '/', body, description = DESCRIPTION, type = 'website', status = 200, owner = false, about = false, script = '', noindex = false }) {
  const nav = NAV.filter(([href]) => about || href !== '/about').map(([href, name]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${name}</a>`);
  if (owner) nav.push(`<a href="/macro"${path.startsWith('/macro') ? ' aria-current="page"' : ''}>Macro</a>`);
  if (owner) nav.push(`<a href="/admin"${path === '/admin' ? ' aria-current="page"' : ''}>Admin</a>`);
  const indexable = status === 200 && path !== '/admin' && !noindex;
  const metadata = indexable
    ? `<link rel="canonical" href="${escape(SITE_URL + path)}">\n<meta property="og:title" content="${escape(title || SITE)}">\n<meta property="og:site_name" content="${SITE}">\n<meta name="description" content="${escape(description)}">\n<meta property="og:type" content="${escape(type)}">`
    : '<meta name="robots" content="noindex">';
  const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title ? `${escape(title)} · ${SITE}` : SITE}</title>
${metadata}
<link rel="icon" href="/favicon.svg">
<link rel="alternate" type="application/rss+xml" title="Robbie.life" href="/feed.xml">
<style>${css}</style>
<header><a href="/">${SITE}</a><nav>${nav.join('')}</nav></header>
<main>
${body}
</main>
${script && `<script src="${script}" defer></script>`}
</html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // Browsers check back each time, so a post that turns private disappears at once.
      'Cache-Control': owner ? 'private, no-store' : 'no-cache',
      'Content-Security-Policy':
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; " +
        "frame-src https://docs.google.com; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}

export const missing = (view) =>
  page({ title: 'Not found', status: 404, ...view, body: '<h1>Not found</h1><p>There is no page here. <a href="/">See all posts</a>.</p>' });
