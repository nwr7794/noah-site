// Turns a Notion page's markdown into the HTML of a post. Raw HTML in the text is escaped, never trusted.
import { marked } from 'marked';
import { escape } from './text.js';

// Private-use marks stand in for kept code and for the few tags Notion may become. They are swapped
// back only after marked is done, so no raw HTML from the page ever reaches the post.
const CODE_MARK = '\uE000';
const TAG_MARKS = { b: ['\uE002', '\uE003'], i: ['\uE004', '\uE005'], s: ['\uE006', '\uE007'], u: ['\uE004', '\uE005'] };
const MARKS = { '\uE002': '<strong>', '\uE003': '</strong>', '\uE004': '<em>', '\uE005': '</em>', '\uE006': '<s>', '\uE007': '</s>' };
const KEEP_TEXT = new Set(['span', 'mention']);
const QUOTE = new Set(['quote', 'callout']);
const HIDDEN = new Set(['page', 'database', 'synced-block-reference', 'meeting-notes', 'unknown']);
const TAG = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
// A trailing {…} with a word="value" shape, as Notion sends after a heading or block.
const COLOUR_NOTE = /\s*\{[^{}\n]*=[^{}\n]*\}\s*$/;
const ADDRESS = /^(?:https?:\/\/|mailto:|\/|#)/i;
const safeAddress = (url) => typeof url === 'string' && ADDRESS.test(url);

// Code is kept apart first, so tags and colour notes inside it stay text.
function guardCode(markdown, store) {
  const out = [];
  let fence = null;
  for (const line of markdown.split('\n')) {
    if (fence) {
      fence.lines.push(line);
      if (new RegExp(`^ {0,3}${fence.char}{${fence.width},}\\s*$`).test(line)) {
        store.push(fence.lines.join('\n'));
        out.push(`${CODE_MARK}${store.length - 1}${CODE_MARK}`);
        fence = null;
      }
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (open && (open[1][0] === '~' || !open[2].includes('`'))) {
      fence = { char: open[1][0], width: open[1].length, lines: [line] };
      continue;
    }
    out.push(guardInline(line, store));
  }
  if (fence) {
    store.push(fence.lines.join('\n'));
    out.push(`${CODE_MARK}${store.length - 1}${CODE_MARK}`);
  }
  return out.join('\n');
}

// A backtick run closes only on a run of the same length, as in markdown itself.
function guardInline(line, store) {
  let out = '';
  let at = 0;
  while (at < line.length) {
    const start = line.indexOf('`', at);
    if (start < 0) return out + line.slice(at);
    let run = start;
    while (line[run] === '`') run++;
    const width = run - start;
    let close = -1;
    for (let i = run; i < line.length; ) {
      const next = line.indexOf('`', i);
      if (next < 0) break;
      let after = next;
      while (line[after] === '`') after++;
      if (after - next === width) { close = next; break; }
      i = after;
    }
    if (close < 0) { out += line.slice(at, run); at = run; continue; }
    out += `${line.slice(at, start)}${CODE_MARK}${store.length}${CODE_MARK}`;
    store.push(line.slice(start, close + width));
    at = close + width;
  }
  return out;
}

// The end of a tag's matching close, counting nested tags of the same name.
function closeOf(markdown, name, from) {
  let depth = 1;
  let at = from;
  for (;;) {
    TAG.lastIndex = at;
    const tag = TAG.exec(markdown);
    if (!tag) return null;
    const end = tag.index + tag[0].length;
    if (tag[2].toLowerCase() !== name) { at = end; continue; }
    if (tag[1]) { if (!--depth) return { start: tag.index, end }; }
    else if (!tag[4]) depth++;
    at = end;
  }
}

function notionTags(markdown) {
  let out = '';
  let at = 0;
  for (;;) {
    TAG.lastIndex = at;
    const tag = TAG.exec(markdown);
    if (!tag) return out + markdown.slice(at);
    const [whole, closing, name] = [tag[0], tag[1], tag[2].toLowerCase()];
    const after = tag.index + whole.length;
    out += markdown.slice(at, tag.index);

    if (TAG_MARKS[name]) { // <b>, <i>, <s> and <u> become strong, em, s and em, without their attributes
      out += TAG_MARKS[name][closing ? 1 : 0];
      at = after;
      continue;
    }
    if (name === 'p' && !closing && tag[4]) { at = after; continue; } // <p /> is an empty paragraph
    if (HIDDEN.has(name)) { // these can name private pages, so they go with everything inside
      if (closing || tag[4]) { at = after; continue; }
      const close = closeOf(markdown, name, after);
      if (close) { at = close.end; continue; }
      const blank = markdown.indexOf('\n\n', after); // no close: the rest of the block goes too
      at = blank < 0 ? markdown.length : blank;
      continue;
    }
    if (KEEP_TEXT.has(name)) { at = after; continue; } // span and mention keep only their inner text
    if (QUOTE.has(name)) {
      if (closing || tag[4]) { at = after; continue; }
      const close = closeOf(markdown, name, after);
      if (close) {
        const inner = notionTags(markdown.slice(after, close.start)).trim();
        out += '\n\n' + inner.split('\n').map((line) => (line.trim() ? '> ' + line : '>')).join('\n') + '\n\n';
        at = close.end;
        continue;
      }
      at = after; // no close: the tag alone goes
      continue;
    }
    if (name === 'image') {
      if (closing) { at = after; continue; }
      const close = tag[4] ? { start: after, end: after } : closeOf(markdown, name, after);
      if (close) { // <image source="URL">caption</image> acts like ![caption](URL)
        const found = /source\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag[3]);
        const url = found ? (found[1] ?? found[2]) : '';
        const caption = markdown.slice(after, close.start).trim().replace(/[[\]]/g, '\\$&');
        out += `![${caption}](${url})`;
        at = close.end;
        continue;
      }
      at = after; // no close: the tag alone goes
      continue;
    }
    out += whole; // anything else stays, and marked will show it as escaped text
    at = after;
  }
}

const figure = ({ href, text }) => {
  if (!safeAddress(href)) return '';
  const caption = escape(text || '');
  return `<figure><img src="${escape(href)}" alt="${caption}" loading="lazy">${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
};

marked.use({
  gfm: true,
  renderer: {
    code: ({ text }) => `<pre><code>${escape(text)}</code></pre>\n`,
    html: ({ text }) => escape(text),
    heading({ tokens, depth }) {
      const level = Math.min(depth + 1, 6); // the post title is the h1, so every heading steps down
      return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
    },
    paragraph({ tokens }) {
      const only = tokens.filter((token) => token.type !== 'text' || token.text.trim());
      const body = only.length === 1 && only[0].type === 'image' ? figure(only[0]) : `<p>${this.parser.parseInline(tokens)}</p>`;
      return body + '\n';
    },
    image: ({ href, title, text }) =>
      safeAddress(href) ? `<img src="${escape(href)}" alt="${escape(text || '')}"${title ? ` title="${escape(title)}"` : ''} loading="lazy">` : '',
    link({ href, title, tokens }) {
      const inner = this.parser.parseInline(tokens ?? []);
      return safeAddress(href) ? `<a href="${escape(href)}"${title ? ` title="${escape(title)}"` : ''}>${inner}</a>` : inner;
    },
  },
});

export function render(markdown) {
  const store = [];
  const guarded = notionTags(guardCode(markdown, store))
    .split('\n')
    .map((line) => line.replace(COLOUR_NOTE, ''))
    .join('\n')
    .replace(/\uE000(\d+)\uE000/g, (_, index) => store[Number(index)] ?? '');
  return marked.parse(guarded).replace(/[\uE002-\uE007]/g, (mark) => MARKS[mark]);
}
