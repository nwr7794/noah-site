// Text helpers. Post addresses must stay the same, because old links depend on them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugify, summary } from '../src/text.js';

test('a title always gives the same address', () => {
  assert.equal(slugify('Hello, World!'), 'hello-world');
  assert.equal(slugify("Don't Stop"), 'dont-stop');
  assert.equal(slugify('Café Élysée'), 'cafe-elysee');
  assert.equal(slugify('  12/25/26 - New blog  '), '12-25-26-new-blog');
  assert.equal(slugify('???'), 'post');
  assert.equal(slugify('a'.repeat(100)).length, 80);
});

test('a summary is short plain text that ends at a word', () => {
  assert.equal(summary('<p>Fish &amp; <b>chips</b></p>'), 'Fish & chips');

  const long = summary('word '.repeat(60));
  assert.ok(long.length <= 156);
  assert.match(long, / word…$/);
});
