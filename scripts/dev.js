// npm run dev: the site on http://localhost:8787 with sample posts, already signed in as the owner through the printed link.
import { sign } from '../src/auth.js';
import { env, start } from '../test/site.js';

const site = await start({ port: 8787 });
console.log(`${site.origin}\nOwner: ${site.origin}/admin/enter?ticket=${await sign(env, 'login', 86400)}`);
