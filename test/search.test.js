// Search finds what a reader may read, and nothing in a post or an address becomes HTML.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start } from './site.js';

let site;
before(async () => {
  site = await start({ posts: [
    [1, 'race', 'Marathon notes', '2024-01-01', '<p>I ran a <strong>long</strong> way &amp; slept. Don&#39;t stop.</p><img src="/images/zebra.png" alt="">', 1],
    [2, 'soup', 'Cooking', '2024-02-01', `<p>${'filler words here '.repeat(40)}then a marathon of soup ${'and more text '.repeat(40)}</p>`, 1],
    [3, 'kept', 'Quiet marathon', '2024-03-01', '<p>nobody knows</p>', 0],
    [4, 'paris', 'Paris', '2024-04-01', '<p>1 &lt; 2 at the Élysée CAFE</p>', 1],
  ] });
});
after(() => site.stop());

const find = async (q, headers) => (await site.get('/search?q=' + encodeURIComponent(q), headers)).text();
const slugs = (html) => [...html.split('<main>')[1].matchAll(/<li><a href="\/([\w-]+)"/g)].map((match) => match[1]);

test('a search matches all words, titles first, in text and never in tags', async () => {
  assert.deepEqual(slugs(await find('marathon')), ['race', 'soup']);
  assert.deepEqual(slugs(await find('MARATHON soup')), ['soup']);
  assert.deepEqual(slugs(await find("don't stop")), ['race']);
  assert.deepEqual(slugs(await find('ÉLYSÉE')), ['paris']);
  for (const none of ['zebra', 'strong', 'amp', '???', '', 'x'.repeat(90)]) assert.deepEqual(slugs(await find(none)), [], none);
  assert.match(await find('marathon soup'), /<p>….{0,60}<mark>marathon<\/mark> of <mark>soup<\/mark> .{60,140}…<\/p>/);
});

test('a reader never learns that a private post matches', async () => {
  assert.deepEqual(slugs(await find('marathon', site.owner)), ['kept', 'race', 'soup']);
  assert.match(await find('nobody', site.owner), / · Private/);
  assert.match(await find('nobody'), /No posts match\./);
});

test('the words and the text stay text', async () => {
  const evil = await find('"><script>alert(1)</script> mark');
  assert.doesNotMatch(evil, /<script/);
  assert.ok(evil.includes('value="&quot;&gt;&lt;script&gt;'));
  assert.ok((await find('2 lt')).includes('No posts match.'));
  assert.ok((await find('2 cafe')).includes('1 &lt; <mark>2</mark> at the Élysée <mark>CAFE</mark>'));
});
