// A Notion page becomes clean post HTML: nothing in it can run code or name a private page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { render } from '../src/markdown.js';

const post = render(readFileSync('test/samples/notion.md', 'utf8'));

test('nothing in a post can run code or name a private page', () => {
  assert.ok(post.includes('&lt;script&gt;')); // a bare tag stays text
  for (const gone of ['javascript:', '<script', '<span', '<mention', '<callout', 'app.notion', 'color=', 'class=', 'style='])
    assert.ok(!post.includes(gone), gone);
  assert.doesNotMatch(post, /\son\w+=|<p>\s*<\/p>/);

  const hostile = render(
    '<img src=x onerror=alert(1)>\n\n<iframe src="https://e"></iframe>\n\n' +
    '[a](javascript:alert(1)) [b](data:text/html,x) [c](java&#115;cript:alert(1)) ![d](javascript:alert(1))\n\n' +
    '<page url="https://n/1">A private plan</page> <database id="7">Private names</database>\n\n' +
    '<synced-block-reference block="x">Hidden note</synced-block-reference> <meeting-notes id="9">Talk</meeting-notes> <unknown>Strange</unknown>\n\n' +
    'kept <span color="red">text</span> and a [good link](https://example.com/ok)');
  assert.ok(hostile.includes('&lt;img src=x onerror=alert(1)&gt;')); // raw HTML shows as escaped text
  assert.ok(hostile.includes('kept text and a'));
  for (const gone of ['<img', '<iframe', '<span', '<mention', 'href="javascript', 'href="data', 'href="java', 'src="javascript',
    'A private plan', 'Private names', 'Hidden note', 'Talk', 'Strange', 'https://n/1', 'app.notion', 'color=', 'class='])
    assert.ok(!hostile.includes(gone), gone);
  assert.ok(hostile.includes('href="https://example.com/ok"'));

  const unclosed = render('Keep <page url="https://n/2">this much\n\nnext block'); // no close: the rest of the block goes too
  assert.ok(unclosed.includes('Keep') && unclosed.includes('next block'));
  assert.ok(!unclosed.includes('this much') && !unclosed.includes('https://n/2'));

  const leaking = render('an open <mention url="https://app.notion.com/p/1">name and <mention url="https://app.notion.com/p/2" /> hole');
  assert.ok(!leaking.includes('app.notion') && !leaking.includes('<mention'));
  assert.ok(leaking.includes('an open name and  hole'));

  const code = render('`<b>raw</b>` stays\n\n```\n<span color="x">tag</span>\n<mention url="https://n/3" />\n```\n\ntext after');
  assert.ok(code.includes('<code>&lt;b&gt;raw&lt;/b&gt;</code>')); // tags in code stay text
  assert.ok(code.includes('&lt;span color=&quot;x&quot;&gt;tag&lt;/span&gt;'));
  assert.ok(code.includes('&lt;mention url=&quot;https://n/3&quot; /&gt;'));
  assert.ok(!code.includes('<strong>raw') && !code.includes('text after'.repeat(2)));
});

test('the sample reads like a clean post', () => {
  for (const part of [
    '<strong>bold</strong>', '<em>italic</em>', '<code>code</code>',
    'href="https://example.com/a?b=1&amp;c=2"', '<h3>A heading</h3>', '<ol>', '<hr',
    '<figure><img src="https://files.example.com/pic.png?sig=abc" alt="A made-up picture" loading="lazy"><figcaption>A made-up picture</figcaption></figure>',
    'Colour is dropped, and A page keeps only its name.', '<p>A bad link</p>', 'a &lt; b',
  ]) assert.ok(post.includes(part), part);
  assert.equal((post.match(/<blockquote>/g) || []).length, 3); // a quote, a tagged quote and a callout
  assert.match(post, /<li>two\s*<ul>/);
  assert.ok(post.includes('<li>nested <em>deep</em></li>'));
  assert.ok(render('# Big').includes('<h2>Big</h2>')); // the post title is the only h1

  const shapes = render(
    '###### deep\n\n##### five\n\n' +
    'a <b>bold</b>, <i>italic</i>, <s>struck</s> and <u>under</u>\n\n' +
    '<image source="https://files.example.com/drawn.png?sig=9">A made-up drawing</image>\n\n' +
    '<quote color="gray">\nA **strong** quote\n</quote>\n\n' +
    '<p />\n\n## Dropped note {color="blue"}');
  for (const part of ['<h6>deep</h6>', '<h6>five</h6>', '<strong>bold</strong>', '<em>italic</em>', '<s>struck</s>', '<em>under</em>',
    '<figure><img src="https://files.example.com/drawn.png?sig=9" alt="A made-up drawing" loading="lazy"><figcaption>A made-up drawing</figcaption></figure>',
    '<p>A <strong>strong</strong> quote</p>', '<blockquote>', '<h3>Dropped note</h3>']) assert.ok(shapes.includes(part), part);
  assert.doesNotMatch(shapes, /<p>\s*<\/p>|color=/);

  const bare = render('<image source="https://files.example.com/plain.png" />'); // no caption, no figcaption
  assert.ok(bare.includes('<figure><img src="https://files.example.com/plain.png" alt="" loading="lazy"></figure>'));
  assert.ok(!bare.includes('figcaption'));

  const local = render('![near](/images/a.png) and [near](#anchor)'); // local addresses pass
  assert.ok(local.includes('src="/images/a.png"') && local.includes('href="#anchor"'));
});

test('blocks that Notion sends in tag form become normal blocks', () => {
  const html = render(
    '<h2 color="blue">Blue head</h2>\n\n<toggle heading="h3">\nTitle\n\nInside *words*\n</toggle>\n\n' +
    '<p color="red">\nRed words\n</p>\n\n<ul>\n<li color="red">one\n\n- kid\n</li>\n</ul>\n\n<ol><li>first</li></ol>\n\n' +
    '<table header-row="true">\n<colgroup><col width="180" /></colgroup>\n<tr>\n<th>A</th><th color="red">B | c</th>\n</tr>\n<tr><td>1<br />2</td><td>**3**</td></tr>\n</table>\n\n' +
    'On <date start="2026-12-24" end="2026-12-26" />. Not a tag: \\<page>.\n\n' +
    'a <folder url="https://n/4">Private folder</folder> b');
  for (const part of ['<h3>Blue head</h3>', '<h4>Title</h4>', '<p>Inside <em>words</em></p>', '<p>Red words</p>', '<li>kid</li>', '<ol>\n<li>first</li>',
    '<th>B | c</th>', '<td>1<br>2</td>', '<td><strong>3</strong></td>', 'On December 24, 2026 to December 26, 2026. Not a tag: &lt;page&gt;.']) assert.ok(html.includes(part), part);
  assert.doesNotMatch(html, /color=|Private folder|https:\/\/n\/4|&lt;(?!page)/);
});

test('a code block keeps every line inside a callout, and braces in the text stay', () => {
  const html = render('<callout icon="x">\nTitle\n\n```js\nif (a < b) {}\n\nmore()\n```\n</callout>\n\nafter {x=1}');
  assert.match(html, /<blockquote>\s*<p>Title<\/p>\s*<pre><code>if \(a &lt; b\) \{\}\n\nmore\(\)<\/code><\/pre>\s*<\/blockquote>\s*<p>after \{x=1\}<\/p>/);
});
