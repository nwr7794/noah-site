// A stand-in for FRED with made-up numbers. It follows FRED's rules that matter here: units, start date, monthly values and '.' for gaps.
import { createServer } from 'node:http';

const DAILY = ['T10YIE', 'T5YIFR', 'DGS10', 'DGS2', 'T10Y2Y', 'DFII10', 'DFF', 'BAMLH0A0HYM2', 'SP500'];
const QUARTERLY = ['GDPC1', 'GDP', 'FYGFGDQ188S', 'A091RC1Q027SBEA', 'FGRECPT'];
// [level, growth in % a year, size of the waves]
const SHAPE = { PAYEMS: [150000, 1.2, 300], MTSDS133FMS: [-150000, 0, 90000], GDP: [30000, 0, 0], GDPC1: [23000, 2.2, 250], SP500: [5000, 9, 300],
  CPIAUCNS: [320, 2.6, 4], CPILFENS: [325, 2.7, 3], PCEPI: [125, 2.2, 1.5], PCEPILFE: [126, 2.3, 1], PCEC96: [16500, 2.4, 150], T10Y2Y: [0.4, 0, 1],
  UMCSENT: [75, 0, 15], FYGFGDQ188S: [98, 2, 3], A091RC1Q027SBEA: [1100, 4, 40], FGRECPT: [5600, 3, 100], BAMLH0A0HYM2: [4, 0, 1.4] };

export function sample(series, date) {
  const [level, growth, wave] = SHAPE[series] || [3.5, 0, 1.5];
  const years = (date - Date.UTC(2026, 0, 1)) / 31557600000;
  const shift = [...series].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  return level * (1 + growth / 100) ** years + wave * (Math.sin(years * 1.1 + shift) + 0.3 * Math.sin(years * 9 + shift));
}

export function rows(series, { observation_start: start, units = 'lin', frequency }) {
  const list = [];
  const step = QUARTERLY.includes(series) ? 3 : 1;
  const daily = DAILY.includes(series) && frequency !== 'm';
  const at = new Date(start);
  if (!daily) at.setUTCDate(1);
  if (step === 3) at.setUTCMonth(Math.ceil(at.getUTCMonth() / 3) * 3);
  for (; at < Date.now(); daily ? at.setUTCDate(at.getUTCDate() + 1) : at.setUTCMonth(at.getUTCMonth() + step)) {
    const before = (months) => sample(series, new Date(at).setUTCMonth(at.getUTCMonth() - months));
    const now = sample(series, at);
    const value = units === 'pc1' ? (now / before(12) - 1) * 100 : units === 'chg' ? now - before(step) : now;
    const closed = daily && [0, 6].includes(at.getUTCDay());
    if (frequency === 'm' && at.toISOString().slice(0, 7) === new Date().toISOString().slice(0, 7)) break; // FRED leaves out a month that is not over.
    const year = at.getUTCFullYear();
    const recession = year === 2020 || year === 2008 ? '1' : '0'; // USREC is 1 in each month of a recession.
    list.push({ date: at.toISOString().slice(0, 10), value: series === 'USREC' ? recession : closed ? '.' : value.toFixed(4) });
  }
  return list;
}

// `answer` can be replaced by a test: (query) => [status, body].
export async function fakeFred() {
  const fake = { asked: [], answer: (query) => [200, { observations: rows(query.series_id, query) }] };
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://fred');
    const query = Object.fromEntries(url.searchParams);
    fake.asked.push(query);
    const [status, body] = url.pathname === '/fred/series/observations' && query.api_key === 'made-up-key' && query.file_type === 'json' ? fake.answer(query) : [400, {}];
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return Object.assign(fake, { origin: `http://127.0.0.1:${server.address().port}`, stop: () => { server.closeAllConnections(); server.close(); } });
}
