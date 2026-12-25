// npm run dev: the site on http://localhost:8787 with made-up posts and made-up economic data, already signed in as the owner through the printed link.
// Enough posts, long titles and mixed content to judge the real layout. One in three is public.
import { sign } from '../src/auth.js';
import { fakeFred } from '../test/fred.js';
import { env, start } from '../test/site.js';

const TITLES = ['Notes on running', 'Rain', 'Book review: a sample', 'Thoughts & plans <draft>',
  'A long title about patience, compounding and the things nobody tells you when you start'];
const text = '<p>A made-up paragraph that is long enough to wrap over a few lines on a phone, with a <a href="https://example.com">link</a> in it.</p>';
const html = `${text.repeat(4)}<h2>Heading</h2><ul><li>One</li><li>Two</li></ul><blockquote><p>A quote</p></blockquote>
<pre><code>const line = 'code that is too long to fit on the screen of a phone without a scroll bar';</code></pre>${text}`;
const posts = Array.from({ length: 150 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 11, 20 - i * 7)).toISOString().slice(0, 10);
  return [i + 1, `sample-${i + 1}`, `${TITLES[i % TITLES.length]} ${i + 1}`, date, html, i % 3 ? 0 : 1];
});

const site = await start({ port: 8787, posts, fred: (await fakeFred()).origin });
console.log(`${site.origin}\nOwner: ${site.origin}/admin/enter?ticket=${await sign(env, 'login', 86400)}`);
