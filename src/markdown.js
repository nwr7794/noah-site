// Turns a Notion page's markdown into the HTML of a post. Raw HTML in the text is escaped, never trusted.
import { marked } from 'marked';
import { escape, longDay } from './text.js';

// Private-use marks stand in for kept code and for the few tags Notion may become. They are swapped
// back only after marked is done, so no raw HTML from the page ever reaches the post.
const CODE_MARK = '\uE000';
const BREAK = '\uE008';
const TAG_MARKS = { b: ['\uE002', '\uE003'], i: ['\uE004', '\uE005'], s: ['\uE006', '\uE007'], u: ['\uE004', '\uE005'] };
const MARKS = { '\uE002': '<strong>', '\uE003': '</strong>', '\uE004': '<em>', '\uE005': '</em>', '\uE006': '<s>', '\uE007': '</s>', [BREAK]: '<br>' };
const ANY_MARK = /[\uE000-\uE008]/g;
// These can name private pages or people, so they go with everything inside.
const HIDDEN = new Set(['page', 'database', 'folder', 'synced-block-reference', 'meeting-notes', 'unknown', 'mail',
  'custom-block', 'link-preview', 'external_object_instance', 'table-of-contents']);
const TAG = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
// A trailing note such as {color="blue"} after a heading or block.
const COLOUR_NOTE = /\s*\{(?:\s*(?:color|toggle)="[^"{}]*")+\s*\}\s*$/;
const ADDRESS = /^(?:https?:\/\/|mailto:|\/|#)/i;
const safeAddress = (url) => typeof url === 'string' && ADDRESS.test(url);
const attribute = (value) => escape(value || '').replace(ANY_MARK, '');

// Code is kept apart first, so tags and colour notes inside it stay text.
function guardCode(markdown, store) {
  const out = [];
  let fence = null;
  for (const line of markdown.split('\n')) {
    if (fence) {
      fence.lines.push(line);
      if (new RegExp(`^\\s*${fence.char}{${fence.width},}\\s*$`).test(line)) {
        store.push(fence.lines.join('\n'));
        out.push(`${CODE_MARK}${store.length - 1}${CODE_MARK}`);
        fence = null;
      }
      continue;
    }
    const open = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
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

// The next tag at or after a position. A tag after a backslash is text.
function nextTag(markdown, from) {
  TAG.lastIndex = from;
  for (let tag; (tag = TAG.exec(markdown)); ) {
    if (markdown[tag.index - 1] === '\\') { TAG.lastIndex = tag.index + 1; continue; }
    return { start: tag.index, end: tag.index + tag[0].length, closing: !!tag[1], name: tag[2].toLowerCase(), attributes: tag[3], alone: !!tag[4] };
  }
  return null;
}

// The end of a tag's matching close, counting nested tags of the same name.
function closeOf(markdown, name, from) {
  let depth = 1;
  for (let tag, at = from; (tag = nextTag(markdown, at)); at = tag.end) {
    if (tag.name !== name) continue;
    if (tag.closing) { if (!--depth) return tag; }
    else if (!tag.alone) depth++;
  }
  return null;
}

// The inside of each tag with one of these names, not counting the ones nested in another.
function insides(markdown, ...names) {
  const found = [];
  for (let tag, at = 0; (tag = nextTag(markdown, at)); at = tag.end) {
    if (tag.closing || tag.alone || !names.includes(tag.name)) continue;
    const close = closeOf(markdown, tag.name, tag.end);
    if (!close) continue;
    found.push(markdown.slice(tag.end, close.start));
    tag.end = close.end;
  }
  return found;
}

const value = (attributes, name) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes)?.slice(1).find((part) => part !== undefined) ?? '';
const block = (text) => `\n\n${text.trim()}\n\n`;
const inside = (inner) => notionTags(inner).trim();
const item = (marker, inner) => marker + inside(inner).split('\n').map((line, at) => (at && line.trim() ? ' '.repeat(marker.length) + line : line)).join('\n');
const list = (marker) => (inner) => block(insides(inner, 'li').map((one) => item(marker, one)).join('\n'));
const heading = (level) => (inner) => block(`${'#'.repeat(level)} ${inside(inner)}`);
const quote = (inner) => block(inside(inner).split('\n').map((line) => (line.trim() ? `> ${line}` : '>')).join('\n'));
const wrapper = (inner) => block(inside(inner));
const words = (inner) => notionTags(inner);
// A file's Notion address stops working within hours, so only its caption stays.
const link = (inner, attributes) => {
  const url = value(attributes, 'source');
  return block(`[${inside(inner) || url}](${url})`);
};

function table(inner) {
  const rows = insides(inner, 'tr').map((row) => insides(row, 'td', 'th')
    .map((cell) => inside(cell).replace(/(?<!\\)\|/g, '\\|').replace(/\\?\n+/g, BREAK)));
  if (!rows.length) return '';
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return block([line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n'));
}

function date(inner, attributes) {
  const day = (name) => {
    const [found, time] = [value(attributes, name), value(attributes, `${name}-time`)];
    return /^\d{4}-\d{2}-\d{2}$/.test(found) ? longDay(found) + (time ? ` at ${time}` : '') : '';
  };
  return [day('start'), day('end')].filter(Boolean).join(' to ');
}

// What each Notion tag turns into, from what is inside it and its attributes.
const TAGS = {
  p: wrapper, columns: wrapper, column: wrapper, tabs: wrapper, tab: wrapper, 'synced-block': wrapper,
  audio: wrapper, video: wrapper, file: wrapper, pdf: wrapper,
  span: words, mention: words, equation: words,
  h1: heading(1), h2: heading(2), h3: heading(3), h4: heading(4),
  toggle: (inner, attributes) => block('#'.repeat(Number(/^h([1-4])$/.exec(value(attributes, 'heading'))?.[1] ?? 0)) + ' ' + inside(inner)),
  quote, callout: quote,
  ul: list('- '), ol: list('1. '), li: (inner) => block(item('- ', inner)),
  todo: (inner, attributes) => block(item(value(attributes, 'checked') === 'true' ? '- [x] ' : '- [ ] ', inner)),
  table, date, br: () => BREAK, bookmark: link, embed: link,
  image: (inner, attributes) => `![${inner.trim().replace(/[[\]]/g, '\\$&')}](${value(attributes, 'source')})`,
};

function notionTags(markdown) {
  let out = '';
  let at = 0;
  for (let tag; (tag = nextTag(markdown, at)); ) {
    out += markdown.slice(at, tag.start);
    at = tag.end;
    const { name, attributes } = tag;
    if (Object.hasOwn(TAG_MARKS, name)) out += TAG_MARKS[name][tag.closing ? 1 : 0];
    else if (HIDDEN.has(name)) {
      if (tag.closing || tag.alone) continue;
      const close = closeOf(markdown, name, at);
      const blank = markdown.indexOf('\n\n', at); // no close: the rest of the block goes too
      at = close ? close.end : blank < 0 ? markdown.length : blank;
    } else if (Object.hasOwn(TAGS, name)) {
      if (tag.closing) continue;
      const close = tag.alone || name === 'br' ? { start: at, end: at } : closeOf(markdown, name, at);
      if (!close) continue; // no close: the tag alone goes
      out += TAGS[name](markdown.slice(at, close.start), attributes);
      at = close.end;
    } else out += markdown.slice(tag.start, tag.end); // anything else stays, and marked will show it as escaped text
  }
  return out + markdown.slice(at);
}

// Puts code back. Each line of a block gets the quote marks and the indent of the line it stands on.
function restoreCode(line, store) {
  return line.replace(/\uE000(\d+)\uE000/g, (_, index, at) => {
    const code = store[Number(index)] ?? '';
    return code.includes('\n') ? code.split('\n').join('\n' + line.slice(0, at).replace(/[^>\s]/g, ' ')) : code;
  });
}

const figure = ({ href, text }) => {
  if (!safeAddress(href)) return '';
  const caption = attribute(text);
  return `<figure><img src="${attribute(href)}" alt="${caption}" loading="lazy">${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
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
      safeAddress(href) ? `<img src="${attribute(href)}" alt="${attribute(text)}"${title ? ` title="${attribute(title)}"` : ''} loading="lazy">` : '',
    link({ href, title, tokens }) {
      const inner = this.parser.parseInline(tokens ?? []);
      return safeAddress(href) ? `<a href="${attribute(href)}"${title ? ` title="${attribute(title)}"` : ''}>${inner}</a>` : inner;
    },
  },
});

export function render(markdown) {
  const store = [];
  const guarded = notionTags(guardCode(markdown.replace(ANY_MARK, ''), store))
    .split('\n')
    .map((line) => restoreCode(line.replace(COLOUR_NOTE, ''), store))
    .join('\n');
  return marked.parse(guarded).replace(/[\uE002-\uE008]/g, (mark) => MARKS[mark]);
}
