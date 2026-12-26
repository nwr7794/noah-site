// Reads FRED live for each view. FRED's terms do not allow storing its data, so never save, cache or log it.
import { RANGES } from './catalog.js';

const DAY = 86400000;
const iso = (time) => new Date(time).toISOString().slice(0, 10);
const startFor = (range) => {
  const years = RANGES.find(([name]) => name === range)[2];
  return years === 100 ? Date.UTC(1960, 0, 1) : Date.now() - years * 365.25 * DAY;
};

export class Unavailable extends Error {}

async function observations(env, series, query) {
  if (!env.FRED_API_KEY) throw new Unavailable('The FRED key is missing.');
  const url = new URL('/fred/series/observations', env.FRED || 'https://api.stlouisfed.org');
  url.search = new URLSearchParams({ series_id: series, api_key: env.FRED_API_KEY, file_type: 'json', ...query });
  let reply;
  try {
    reply = await fetch(url, { signal: AbortSignal.timeout(8000) });
  } catch {
    throw new Unavailable('FRED did not answer.'); // The original error can hold the address, which holds the key.
  }
  if (!reply.ok) throw new Unavailable(`FRED answered ${reply.status} for ${series}.`);
  const { observations: rows } = await reply.json();
  // FRED writes '.' for a day without a value, such as a holiday.
  return rows.filter((row) => row.value !== '.').map((row) => [row.date, Number(row.value)]);
}

const windowed = (points, size, make) => points.slice(size - 1).map(([date], at) => [date, make(points.slice(at, at + size).map((point) => point[1]))]);
const total = (values) => values.reduce((sum, value) => sum + value, 0);

// Divide each point by the newest value of `other` that was published for the same date or earlier.
export function divide(points, other) {
  let at = -1;
  return points.flatMap(([date, value]) => {
    while (at + 1 < other.length && other[at + 1][0] <= date) at++;
    return at < 0 || !other[at][1] ? [] : [[date, value / other[at][1]]];
  });
}

async function readLine(env, line, start, long) {
  const window = line.sum || line.average || 1;
  // Windows and ratios need earlier values, so ask for more and cut it off at the end.
  const query = { observation_start: iso(Math.max(start - (window > 1 || line.over ? 500 * DAY : 0), Date.UTC(1950, 0, 1))), units: line.units || 'lin' };
  const monthly = line.daily && long;
  if (monthly) Object.assign(query, { frequency: 'm', aggregation_method: 'eop' });
  const [own, other, newest] = await Promise.all([
    observations(env, line.series, query),
    line.over && observations(env, line.over, { observation_start: query.observation_start }),
    monthly && observations(env, line.series, { observation_start: iso(Date.now() - 45 * DAY) }),
  ]);
  let points = own;
  // FRED gives a month only once it is over, so add today's value for the current one.
  const last = newest && newest.at(-1);
  if (last) points = [...points.filter(([date]) => date.slice(0, 7) < last[0].slice(0, 7)), last];
  if (window > 1) points = windowed(points, window, (values) => (line.sum ? total(values) : total(values) / window));
  if (other) points = divide(points, other);
  if (line.scale) points = points.map(([date, value]) => [date, value * line.scale]);
  points = points.filter(([date]) => date >= iso(start));
  if (!points.length) throw new Unavailable(`FRED has no recent values for ${line.series}.`);
  return { name: line.name, points };
}

// [{name, points: [['2026-11-01', 3.1], ...]}], oldest first.
export function read(env, chart, range) {
  const start = startFor(range);
  const years = RANGES.find(([name]) => name === range)[2];
  return Promise.all(chart.lines.map((line) => readLine(env, line, start, years === 100)));
}

// A missing recession overlay should not take down otherwise useful charts.
export async function recessions(env, range) {
  try {
    const observationsForRange = await observations(env, 'USREC', { observation_start: iso(startFor(range)) });
    const spans = [];
    let first = null, last = null;
    const monthAfter = (date) => {
      const month = new Date(date + 'T00:00:00Z');
      month.setUTCMonth(month.getUTCMonth() + 1);
      return iso(month);
    };
    for (const [date, value] of observationsForRange) {
      if (value === 1) {
        first ??= date;
        last = date;
      } else if (first) {
        spans.push([first, monthAfter(last)]);
        first = last = null;
      }
    }
    if (first) spans.push([first, monthAfter(last)]);
    return spans;
  } catch {
    return [];
  }
}
