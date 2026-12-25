// Noah's private macro dashboard. src/index.js calls this only for the owner. Anyone else gets the missing page.
import { missing, page } from '../html.js';
import { escape } from '../text.js';
import { CHARTS, GROUPS, RANGES } from './catalog.js';
import { draw, format, notice, period } from './draw.js';
import { read, recessions, Unavailable } from './fred.js';

const CREDIT = '<p class="soft credit">This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis. ' +
  '<a href="https://fred.stlouisfed.org/docs/api/terms_of_use.html">Terms</a></p>';

const tabs = (path, range) => `<nav class="ranges" aria-label="Time range">${RANGES.map(([name, label]) =>
  `<a href="${path}?range=${name}"${name === range ? ' aria-current="true"' : ''}>${label}</a>`).join('')}</nav>`;

function dashboard(range, view) {
  const groups = GROUPS.map(({ name, charts }) => `<h2>${escape(name)}</h2><div class="charts">${charts.map((chart) =>
    `<a href="/macro/${chart.id}?range=${range}"><h3>${escape(chart.title)}</h3>` +
    `<img src="/macro/${chart.id}.svg?range=${range}" width="360" height="220" alt="${escape(chart.about)}" loading="lazy"></a>`).join('\n')}</div>`);
  return page({ title: 'Macro', path: '/macro', noindex: true, ...view, body: `<h1>Macro</h1>${tabs('/macro', range)}${groups.join('\n')}${CREDIT}` });
}

function recentValues(lines, unit) {
  const dates = [...new Set(lines.flatMap(({ points }) => points.map(([date]) => date)))].sort().reverse().slice(0, 12);
  const values = lines.map(({ points }) => new Map(points));
  return `<h2>Recent values</h2><table class="values-table"><tr><th>Date</th>${lines.map(({ name }) => `<th>${escape(name)}</th>`).join('')}</tr>` +
    dates.map((date) => `<tr><td>${period(lines[0].points, date)}</td>${values.map((line) => `<td>${line.has(date) ? format(line.get(date), unit) : '–'}</td>`).join('')}</tr>`).join('') + '</table>';
}

async function details(env, chart, range, view) {
  const path = '/macro/' + chart.id;
  const picture = `<picture><source media="(min-width:700px)" srcset="${path}.svg?range=${range}&amp;size=wide" width="812" height="380">` +
    `<img src="${path}.svg?range=${range}" width="360" height="220" alt=""></picture>`;
  const values = await read(env, chart, range).then(
    (lines) => `<ul class="list">${lines.map(({ name, points }) => `<li><span>${escape(name)}: <strong>${format(points.at(-1)[1], chart.unit)}</strong></span>` +
      `<time datetime="${points.at(-1)[0]}">${period(points)}</time></li>`).join('')}</ul>${recentValues(lines, chart.unit)}`,
    (error) => { if (error instanceof Unavailable) return `<p>${escape(error.message)}</p>`; throw error; });
  const ids = [...new Set([...chart.lines.flatMap((line) => [line.series, line.over]).filter(Boolean), 'USREC'])];
  const source = ids.map((id) => `<a href="https://fred.stlouisfed.org/series/${id}">${id}</a>`).join(', ');
  return page({ title: chart.title, path, noindex: true, ...view, body: `<p class="back"><a href="/macro?range=${range}">← Macro</a></p><h1>${escape(chart.title)}</h1>` +
    `<p class="soft">${escape(chart.about)}</p>${tabs(path, range)}<div class="chart">${picture}</div>${values}<p class="soft">Shaded: US recessions. Source: FRED, ${source}</p>${CREDIT}` });
}

async function picture(env, chart, range, size) {
  let svg, status = 200;
  try {
    const [lines, spans] = await Promise.all([read(env, chart, range), recessions(env, range)]);
    svg = draw(chart, lines, size, spans);
  } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    [svg, status] = [notice(error.message, size), 502]; // Browsers still show the picture.
  }
  return new Response(svg, { status, headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export async function macro(request, env, view) {
  const { pathname, searchParams } = new URL(request.url);
  const asked = searchParams.get('range');
  const range = RANGES.some(([name]) => name === asked) ? asked : '10y';
  if (pathname === '/macro') return dashboard(range, view);
  const match = /^\/macro\/([a-z0-9-]+)(\.svg)?$/.exec(pathname);
  const chart = match && CHARTS.find(({ id }) => id === match[1]);
  if (!chart) return missing(view);
  return match[2] ? picture(env, chart, range, searchParams.get('size') === 'wide' ? 'wide' : 'small') : details(env, chart, range, view);
}
