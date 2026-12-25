// Cleans one WordPress post: no theme markup, local links, local images.
import { createHash } from 'node:crypto';

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&nbsp;': ' ' };
export const plain = (text) => text.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&\w+;/g, (e) => ENTITIES[e] ?? e);

const HOSTS = 'https?://(?:www\\.)?(?:robbie\\.life|noahroberts\\.blog|noahroberts351679784\\.wordpress\\.com)';

// Returns {html, images: [{name, url}]}. `name` is what the post links to.
export function clean(html) {
  const images = [];
  const local = (url) => {
    const [address] = plain(url).split('?');
    const type = address.split('.').pop().toLowerCase().replace('jpeg', 'jpg');
    const name = createHash('sha256').update(address).digest('hex').slice(0, 20) + '.' + type;
    if (!images.some((image) => image.name === name)) images.push({ name, url: address });
    return '/images/' + name;
  };
  const text = html
    .replace(/<!--.*?-->/gs, '')
    .replace(/<img\b[^>]*>/g, (tag) => {
      const read = (name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
      return `<img src="${local(read('src'))}" alt="${read('alt')}" loading="lazy">`;
    })
    // A picture that linked to its own file. The page already shows it.
    .replace(new RegExp(`<a[^>]*href="${HOSTS}/wp-content/[^"]*"[^>]*>\\s*(<img[^>]*>)\\s*</a>`, 'g'), '$1')
    .replace(new RegExp(`href="${HOSTS}/\\d{4}/\\d{2}/\\d{2}/([\\w-]+)/?([#?][^"]*)?"`, 'g'), 'href="/$1"')
    .replace(new RegExp(`href="${HOSTS}/?"`, 'g'), 'href="/"')
    .replace(/<(\w+)([^>]*)>/g, (tag, name, rest) => `<${name}${rest.replace(/\s(?:class|style|id|data-[\w-]+|srcset|sizes)="[^"]*"/g, '')}>`)
    .replace(/<p>(?:\s|&nbsp;)*<\/p>/g, '')
    .trim();
  return { html: text, images };
}

export const image = (url) => ({ ...clean(`<img src="${url}">`).images[0] });
