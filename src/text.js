// Text helpers with no other imports, so tests and scripts can load them alone.
export const escape = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodeEntity = (_, entity) => {
  if (entity[0] === '#') {
    const hex = entity[1]?.toLowerCase() === 'x';
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code)
      : '\uFFFD';
  }
  return ENTITIES[entity.toLowerCase()] ?? `&${entity};`;
};

// The words of a post, without tags.
export const plain = (html) =>
  String(html)
    .replace(/<!--[^]*?-->/g, ' ')
    .replace(/<\/?(?:a|abbr|b|code|del|em|i|mark|s|small|span|strong|sub|sup|u)\b[^>]*>/gi, '') // Inside a sentence: no space.
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#(?:x[\da-f]+|\d+)|[a-z][\da-z]+);/gi, decodeEntity)
    .replace(/\s+/g, ' ')
    .trim();

export function summary(html) {
  const text = plain(html);
  if (text.length <= 155) return text;
  const start = text.slice(0, 155);
  const end = start.lastIndexOf(' ');
  return `${(end > 0 ? start.slice(0, end) : start).trimEnd()}…`;
}

// '2024-12-29' as 'Dec 29' or 'December 29, 2024'. UTC keeps the day from moving.
export const day = (date, options) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
export const longDay = (date) => day(date, { year: 'numeric', month: 'long', day: 'numeric' });

export const slugify = (title) =>
  title.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'post';
