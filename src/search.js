// Search over the titles and the plain text of posts. Readers search only what is public.
import { page } from './html.js';
import { escape, longDay, plain } from './text.js';

const MAX_RESULTS = 50;
const wordsOf = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

export async function search(request, env, view) {
  const asked = (new URL(request.url).searchParams.get('q') || '').slice(0, 100);
  const words = [...new Set(wordsOf(asked))].slice(0, 8);
  const found = words.length ? await find(env, words, view) : [];
  const total = found.length === 1 ? '1 post' : `${found.length} posts`;
  const line = found.length > MAX_RESULTS ? `Showing the first ${MAX_RESULTS}` : found.length ? total : 'No posts match.';
  const items = found.slice(0, MAX_RESULTS).map((post) =>
    `<li><a href="/${post.slug}">${escape(post.title)}</a><br><time datetime="${post.date}">${longDay(post.date)}${post.public ? '' : ' · Private'}</time>` +
    `<p>${mark(excerpt(post.text, words), words)}</p></li>`);
  const body = `<h1>Search</h1>
<form class="search" method="get" action="/search" role="search">
<input type="search" name="q" aria-label="Search posts" maxlength="100" value="${escape(asked)}"${asked ? '' : ' autofocus'}><button>Search</button>
</form>
${asked.trim() ? `<p class="soft">${line}</p>` : ''}${items.length ? `<ul class="found">${items.join('\n')}</ul>` : ''}`;
  return page({ title: 'Search', path: '/search', noindex: true, ...view, body });
}

// The database narrows the posts. It also sees tags and image names, so the plain text decides.
async function find(env, words, view) {
  // Not LIKE: its patterns are limited to 50 bytes. lower() leaves letters such as É alone, so those words are checked only below.
  const narrow = words.filter((word) => /^[a-z0-9]+$/.test(word));
  const { results } = await env.DB.prepare(
    `SELECT slug, title, date, html, public FROM posts WHERE (public = 1 OR ?)${" AND instr(lower(title || ' ' || html), ?) > 0".repeat(narrow.length)} ORDER BY date DESC, id DESC`,
  ).bind(view.owner ? 1 : 0, ...narrow).all();
  const has = (text) => words.every((word) => text.toLowerCase().includes(word));
  const inTitle = (post) => has(post.title);
  const found = [];
  for (const post of [...results.filter(inTitle), ...results.filter((one) => !inTitle(one))]) {
    if (found.length > MAX_RESULTS) break; // One more than the page shows is enough. A common word would cost too much time.
    const text = plain(post.html);
    if (has(`${post.title} ${text}`)) found.push({ ...post, text });
  }
  return found;
}

const anyOf = (words) => new RegExp([...words].sort((a, b) => b.length - a.length).join('|'), 'giu'); // Letters and digits only.

// About 160 characters around the first word that was found, cut at spaces.
function excerpt(text, words) {
  const at = Math.max(0, text.search(anyOf(words)));
  let start = at < 60 ? 0 : text.lastIndexOf(' ', at - 40) + 1;
  if (at - start > 100) start = at;
  let end = start + 160;
  if (end >= text.length) end = text.length;
  else if (text.lastIndexOf(' ', end) > at) end = text.lastIndexOf(' ', end);
  return (start ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}

// Escapes each part by itself, so nothing from a post or from the address becomes HTML.
function mark(text, words) {
  let html = '';
  let at = 0;
  for (const { 0: word, index } of text.matchAll(anyOf(words))) {
    html += `${escape(text.slice(at, index))}<mark>${escape(word)}</mark>`;
    at = index + word.length;
  }
  return html + escape(text.slice(at));
}
