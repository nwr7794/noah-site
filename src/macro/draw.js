// Draws one chart as an SVG file. The numbers and labels are inside, so the page needs no script.
import { day, escape } from '../text.js';

const INK = '#1f1b16', SOFT = '#726a5f', GRID = '#e5ded2', PAPER = '#faf7f1';
export const COLORS = ['#1a6fa8', '#c4622d']; // Tested for color blindness on this background.
const SIZES = { small: { width: 360, height: 220, font: 12 }, wide: { width: 812, height: 380, font: 14 } };

const comma = (value, digits) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export function period(points, date = points.at(-1)[0]) {
  const gap = points.length > 1 ? (Date.parse(points.at(-1)[0]) - Date.parse(points.at(-2)[0])) / 86400000 : 0;
  if (gap >= 80) {
    const at = new Date(date + 'T00:00:00Z');
    return `Q${Math.floor(at.getUTCMonth() / 3) + 1} ${at.getUTCFullYear()}`;
  }
  if (gap >= 27) return day(date, { month: 'short', year: 'numeric' });
  return day(date, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function format(value, unit) {
  const digits = unit === '%' || unit === 'points' ? 2 : unit === 'index' && Math.abs(value) < 1000 ? 1 : 0;
  const text = comma(Math.abs(value), digits);
  const sign = value < 0 && Number(text.replace(/,/g, '')) ? '−' : '';
  return sign + (unit === '$' ? '$' : '') + text + (unit === '%' ? '%' : unit === 'K' ? 'K' : '');
}

// Round steps that cover the values, about four of them.
export function ticks(low, high) {
  if (low === high) { low -= 1; high += 1; }
  const raw = (high - low) / 4;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= raw * 0.999);
  const list = [];
  for (let n = Math.floor(low / step + 1e-9); n <= Math.ceil(high / step - 1e-9); n++) list.push(Number((n * step).toPrecision(12)));
  return list;
}

const time = (date) => Date.parse(date);

function dates(from, to, room) {
  const years = (to - from) / 31557600000;
  const marks = [];
  if (years < 2.5) {
    const step = years < 0.7 ? 2 : years < 1.5 ? 3 : 6;
    const at = new Date(from);
    for (let month = Math.ceil((at.getUTCMonth() + 1) / step) * step; ; month += step) {
      const mark = Date.UTC(at.getUTCFullYear(), month, 1);
      if (mark > to) return marks;
      marks.push([mark, day(new Date(mark).toISOString().slice(0, 10), { month: 'short', year: '2-digit' }).replace(' ', " '")]);
    }
  }
  const step = [1, 2, 5, 10, 20].find((n) => years / n <= room) || 20;
  for (let year = Math.ceil((new Date(from).getUTCFullYear() + 0.01) / step) * step; Date.UTC(year, 0, 1) <= to; year += step) marks.push([Date.UTC(year, 0, 1), String(year)]);
  return marks;
}

// Many days share one pixel. Keep the lowest and the highest of each, so no spike is lost.
function path(points, x, y) {
  const columns = new Map();
  for (const point of points) {
    const at = Math.round(x(point[0]));
    const column = columns.get(at);
    if (!column) columns.set(at, { low: point, high: point });
    else if (point[1] < column.low[1]) column.low = point;
    else if (point[1] >= column.high[1]) column.high = point;
  }
  const last = points.at(-1);
  const kept = [...columns.values()].flatMap(({ low, high }) => (low === high ? [low] : low[0] < high[0] ? [low, high] : [high, low]));
  if (kept.at(-1) !== last) kept.push(last);
  return 'M' + kept.map(([date, value]) => `${x(date).toFixed(1)} ${y(value).toFixed(1)}`).join('L');
}

const wrap = ({ width, height, font }, label, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escape(label)}" ` +
  `font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif" font-size="${font}">${body}</svg>`;

export function draw(chart, lines, sizeName = 'small', recessions = []) {
  const size = SIZES[sizeName];
  const { width, height, font } = size;
  const values = lines.flatMap((line) => line.points.map((point) => point[1]));
  if (chart.target !== undefined) values.push(chart.target);
  const steps = ticks(values.reduce((a, b) => Math.min(a, b)), values.reduce((a, b) => Math.max(a, b)));
  const labels = steps.map((step) => comma(step, Number.isInteger(step) ? 0 : 1).replace('-', '−') + (chart.unit === '%' ? '%' : ''));
  const box = { left: 1, right: width - Math.max(...labels.map((label) => label.length)) * font * 0.6 - 12, top: font * 2.6, bottom: height - font * 1.9 };
  const from = Math.min(...lines.map((line) => time(line.points[0][0])));
  const to = Math.max(...lines.map((line) => time(line.points.at(-1)[0])));
  const x = (date) => box.left + ((typeof date === 'number' ? date : time(date)) - from) / (to - from || 1) * (box.right - box.left);
  const y = (value) => box.bottom - (value - steps[0]) / (steps.at(-1) - steps[0]) * (box.bottom - box.top);

  let body = '';
  for (const [start, end] of recessions) {
    const left = Math.max(box.left, x(start));
    const right = Math.min(box.right, x(end));
    if (right <= box.left || left >= box.right || right <= left) continue;
    body += `<rect class="recession" x="${left.toFixed(1)}" y="${box.top}" width="${(right - left).toFixed(1)}" height="${box.bottom - box.top}" fill="#efe6d8"/>`;
  }
  steps.forEach((step, at) => {
    body += `<path d="M${box.left} ${y(step).toFixed(1)}H${box.right.toFixed(1)}" stroke="${GRID}"/><text x="${width}" y="${(y(step) + font * 0.35).toFixed(1)}" text-anchor="end" fill="${SOFT}">${labels[at]}</text>`;
  });
  if (chart.target !== undefined) body += `<path d="M${box.left} ${y(chart.target).toFixed(1)}H${box.right.toFixed(1)}" stroke="${SOFT}" stroke-dasharray="4 4"/>`;
  for (const [mark, label] of dates(from, to, sizeName === 'wide' ? 10 : 5)) {
    const half = label.length * font * 0.3;
    if (x(mark) > half && x(mark) < box.right - half) body += `<text x="${x(mark).toFixed(1)}" y="${height - 4}" text-anchor="middle" fill="${SOFT}">${label}</text>`;
  }
  // The first line is the main one, so it goes on top.
  [...lines.keys()].reverse().forEach((at) => {
    const last = lines[at].points.at(-1);
    body += `<path d="${path(lines[at].points, x, y)}" fill="none" stroke="${COLORS[at]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` +
      `<circle cx="${x(last[0]).toFixed(1)}" cy="${y(last[1]).toFixed(1)}" r="4" fill="${COLORS[at]}" stroke="${PAPER}" stroke-width="2"/>`;
  });
  // Latest values. They are also the legend.
  let spans = '';
  lines.forEach((line, at) => {
    spans += `<tspan fill="${COLORS[at]}"${at ? ` dx="${font}"` : ''}>●</tspan> <tspan fill="${INK}" font-weight="600">${format(line.points.at(-1)[1], chart.unit)}</tspan>` +
      (lines.length > 1 ? ` <tspan fill="${SOFT}">${escape(line.name)}</tspan>` : '');
  });
  body = `<text x="0" y="${font}">${spans}</text>` + body;
  return wrap(size, `${chart.title}: ${lines.map((line) => `${line.name} ${format(line.points.at(-1)[1], chart.unit)}`).join(', ')}`, body);
}

export const notice = (text, sizeName = 'small') => {
  const size = SIZES[sizeName];
  return wrap(size, text, `<rect x=".5" y=".5" width="${size.width - 1}" height="${size.height - 1}" rx="8" fill="none" stroke="${GRID}"/>` +
    `<text x="50%" y="50%" text-anchor="middle" fill="${SOFT}">${escape(text)}</text>`);
};
