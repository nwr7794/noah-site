// Copies every public WordPress post to the site as a private post. Safe to run again: it never changes what is public.
// Prints counts only, because the log is public. Needs SITE (address) and SITE_KEY.
import { sign } from '../src/auth.js';
import { clean, image, plain } from './wordpress.js';

const { SITE, SITE_KEY } = process.env;
const BLOG = 'https://public-api.wordpress.com/rest/v1.1/sites/robbie.life/posts';

async function call(method, path, body, headers = {}) {
  const token = await sign({ SITE_KEY }, 'publish', 60);
  const reply = await fetch(SITE + path, { method, body, headers: { Authorization: 'Bearer ' + token, ...headers } });
  if (!reply.ok) throw new Error(`${method} ${path.split('?')[0]} answered ${reply.status}`);
  return reply.json();
}

async function picture(url) {
  // The blog's own address serves every file. Phones never need more than 1400 pixels.
  const reply = await fetch(`https://robbie.life${new URL(url).pathname}?w=1400`);
  if (!reply.ok) throw new Error(`An image answered ${reply.status}`);
  return reply.arrayBuffer();
}

const posts = [];
for (let found = Infinity; posts.length < found; ) {
  const reply = await (await fetch(`${BLOG}?number=100&offset=${posts.length}`)).json();
  if (!reply.posts?.length) throw new Error('WordPress sent fewer posts than it counted');
  found = reply.found;
  posts.push(...reply.posts);
}

let images = 0;
for (const post of posts) {
  const { html, images: used } = clean(post.content);
  const saved = await call('POST', '/api/posts', JSON.stringify({
    source: 'wordpress:' + post.ID, title: plain(post.title), slug: post.slug, date: post.date.slice(0, 10), html, update: true,
    tags: [...Object.keys(post.categories), ...Object.keys(post.tags)],
  }));
  // Cover photos are kept with the post but not shown.
  const covers = post.featured_image ? [image(post.featured_image)] : [];
  for (const { name, url } of [...used, ...covers]) {
    await call('PUT', `/api/images/${name}?post=${saved.id}`, await picture(url));
    images++;
  }
}
console.log(`Imported ${posts.length} posts and ${images} images`);
