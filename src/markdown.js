// Turns a Notion page's markdown into the HTML of a post. Raw HTML in the text is escaped, never trusted.
import { escape } from './text.js';

export function render(markdown) {
  return markdown.split(/\n{2,}/).filter((part) => part.trim()).map((part) => `<p>${escape(part.trim())}</p>`).join('\n');
}
