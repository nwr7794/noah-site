import { escape } from './text.js';

export async function feed(env, request) {
  const origin = new URL(request.url).origin;
  const { results } = await env.DB.prepare(
    'SELECT slug, title, date, html FROM posts WHERE public = 1 ORDER BY date DESC, id DESC LIMIT 20',
  ).all();
  const items = results.map((post) => {
    const link = `${origin}/${post.slug}`;
    const description = post.html
      .replaceAll('src="/', `src="${origin}/`)
      .replaceAll('href="/', `href="${origin}/`);
    return `<item>
<title>${escape(post.title)}</title>
<link>${escape(link)}</link>
<guid>${escape(link)}</guid>
<pubDate>${escape(new Date(post.date + 'T12:00:00Z').toUTCString())}</pubDate>
<description>${escape(description)}</description>
</item>`;
  }).join('\n');

  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
<title>Robbie.life</title>
<link>${escape(origin)}</link>
<description>Posts from Robbie.life</description>
<language>en</language>
${items}
</channel>
</rss>`, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  });
}
