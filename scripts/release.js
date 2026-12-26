// Puts the site online from GitHub Actions: database, migrations, code, then a check of the live result.
// Brain hands over the Cloudflare token after it checks GitHub's signature, so this repository stores no key.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { sign } from '../src/auth.js';
import { GROUPS } from '../src/macro/catalog.js';

const BRAIN = 'https://nwr7794--brain-connections.us-east.modal.run/deploy/key';
const NAME = 'robbie-life';
const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: secret, GITHUB_ENV } = process.env;

const signed = await (await fetch(url + '&audience=brain-workers', { headers: { Authorization: 'Bearer ' + secret } })).json();
const brain = await fetch(BRAIN, { method: 'POST', headers: { Authorization: 'Bearer ' + signed.value } });
if (!brain.ok) throw new Error(`Brain answered ${brain.status}`);
const { key, site_key: siteKey, fred_key: fredKey, missing } = await brain.json();
if (missing) throw new Error(`${missing} is not on the Connections page yet`);
for (const value of [key, siteKey, fredKey].filter(Boolean)) console.log('::add-mask::' + value);

async function cloudflare(path, method = 'GET', body) {
  const reply = await fetch('https://api.cloudflare.com/client/v4' + path, {
    method, body: body && JSON.stringify(body), headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' } });
  const data = await reply.json();
  if (!data.success) throw Object.assign(new Error(`${method} ${path.replace(/[0-9a-f]{32}/, '<account>')}: ${JSON.stringify(data.errors)}`), { status: reply.status });
  return data.result;
}

const accounts = await cloudflare('/accounts');
if (accounts.length !== 1) throw new Error(`The token opens ${accounts.length} accounts. It must open one.`);
const account = accounts[0].id;

const databases = await cloudflare(`/accounts/${account}/d1/database?name=${NAME}`);
const database = databases.find((d) => d.name === NAME) || (await cloudflare(`/accounts/${account}/d1/database`, 'POST', { name: NAME }));

// A new account has no workers.dev address until someone picks one.
const address = await cloudflare(`/accounts/${account}/workers/subdomain`).catch((error) => {
  if (error.status !== 404) throw error;
  return cloudflare(`/accounts/${account}/workers/subdomain`, 'PUT', { subdomain: 'nwr7794' });
});

writeFileSync('wrangler.release.jsonc', readFileSync('wrangler.jsonc', 'utf8').replace('"database_id": "local"', `"database_id": "${database.uuid}"`));
function wrangler(args, input) {
  const done = spawnSync('npx', ['wrangler', ...args, '--config', 'wrangler.release.jsonc'], {
    input, stdio: [input ? 'pipe' : 'ignore', 'inherit', 'inherit'],
    env: { ...process.env, CLOUDFLARE_API_TOKEN: key, CLOUDFLARE_ACCOUNT_ID: account, CI: 'true' } });
  if (done.status) throw new Error(`wrangler ${args[0]} failed`);
}
wrangler(['d1', 'migrations', 'apply', 'DB', '--remote']);
wrangler(['deploy']);
wrangler(['secret', 'put', 'SITE_KEY'], siteKey);
if (fredKey) wrangler(['secret', 'put', 'FRED_API_KEY'], fredKey);

const site = `https://${NAME}.${address.subdomain}.workers.dev`;
for (let tries = 1; ; tries++) {
  try {
    const status = async (path) => (await fetch(site + path, { redirect: 'manual' })).status;
    const got = [await status('/'), await status('/admin'), await status('/api/posts')].join();
    if (got !== '200,401,403') throw new Error(`Live check got ${got}`);
    break;
  } catch (error) {
    if (tries === 12) throw error;
    await new Promise((resolve) => setTimeout(resolve, 5000)); // A first address takes a moment to answer.
  }
}
console.log('Live at ' + site);

// Ask the live site for every macro chart. FRED can be down or drop a series, so a failure is a warning, not a failed release.
if (!fredKey) console.log('::warning::FRED_API_KEY is not on the Connections page, so the macro charts are empty');
else {
  const headers = { Cookie: '__Host-owner=' + (await sign({ SITE_KEY: siteKey }, 'session', 600)) };
  const OPEN = ['Inflation', 'Rates', 'US government']; // Public domain numbers, so they may appear in this public log.
  for (const { name, charts } of GROUPS) {
    for (const { id } of charts) {
      for (const range of ['1y', 'max']) {
        let reply, label;
        for (let tries = 1; tries <= 4; tries++) { // A new key takes a moment to reach every server.
          reply = await fetch(`${site}/macro/${id}.svg?range=${range}`, { headers });
          label = /aria-label="([^"]*)"/.exec(await reply.text())?.[1];
          if (reply.ok) break;
          await new Promise((resolve) => setTimeout(resolve, 5000));
        }
        console.log(reply.ok ? `${id} ${range} ok ${OPEN.includes(name) ? label : ''}` : `::warning::${id} ${range}: ${label || reply.status}`);
      }
    }
  }
}
appendFileSync(GITHUB_ENV, `SITE=${site}\nSITE_KEY=${siteKey}\n`);
