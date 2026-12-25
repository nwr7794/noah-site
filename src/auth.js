// Owner access. Brain signs in Noah with Google and holds SITE_KEY's source. The site only checks signatures.
// A token is `purpose.expiry.signature`, so one made for one purpose cannot be used for another.
const COOKIE = '__Host-owner';
const DAYS = 90;
const bytes = (text) => new TextEncoder().encode(text);
const hex = (data) => [...new Uint8Array(data)].map((n) => n.toString(16).padStart(2, '0')).join('');
const unhex = (text) => Uint8Array.from(text.match(/../g), (pair) => parseInt(pair, 16));
const now = () => Math.floor(Date.now() / 1000);

const key = (env) => {
  if (!env.SITE_KEY || env.SITE_KEY.length < 32) throw new Error('SITE_KEY is missing');
  return crypto.subtle.importKey('raw', bytes(env.SITE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
};

export async function sign(env, purpose, seconds) {
  const head = `${purpose}.${now() + seconds}`;
  return `${head}.${hex(await crypto.subtle.sign('HMAC', await key(env), bytes(head)))}`;
}

export async function valid(env, purpose, token) {
  const match = /^([a-z]+)\.(\d{1,12})\.([0-9a-f]{64})$/.exec(token || '');
  if (!match || match[1] !== purpose || Number(match[2]) < now()) return false;
  return crypto.subtle.verify('HMAC', await key(env), unhex(match[3]), bytes(`${match[1]}.${match[2]}`));
}

export async function isOwner(request, env) {
  const cookies = request.headers.get('Cookie') || '';
  const token = cookies.split('; ').find((c) => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  return token ? valid(env, 'session', token) : false;
}

// Another website must not be able to change anything through Noah's signed-in browser.
export const sameSite = (request) => request.headers.get('Origin') === new URL(request.url).origin;

const setCookie = (value, age) => `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;

// Brain sends Noah here with a ticket that lasts one minute.
export async function enter(request, env) {
  if (!(await valid(env, 'login', new URL(request.url).searchParams.get('ticket')))) return null;
  const cookie = setCookie(await sign(env, 'session', DAYS * 86400), DAYS * 86400);
  return new Response(null, { status: 303, headers: { Location: '/admin', 'Set-Cookie': cookie, 'Referrer-Policy': 'no-referrer' } });
}

export const leave = () => new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': setCookie('', 0) } });
