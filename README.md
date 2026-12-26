# Robbie.life

Noah's personal site: a blog, an About page and a Projects page. It replaces the WordPress blog at [robbie.life](https://robbie.life).

**Status:** in progress. The preview is at [robbie-life.nwr7794.workers.dev](https://robbie-life.nwr7794.workers.dev). robbie.life still shows WordPress until Noah says to switch. Open work is in the [project issue](https://github.com/nwr7794/noah-site/issues?q=label%3Aproject).

Shared [project workers](https://github.com/nwr7794/brain-functions/blob/main/.github/worker/README.md) can build up to three independent tasks together. Worker-only changes skip site deployment.

## How it works

One Cloudflare Worker builds each page as plain HTML from one D1 database. Readers get one small file: no framework, no web fonts, no JavaScript and no tracking. Only the admin page uses a script.

| Path | What it is |
| --- | --- |
| `/` | Public posts by year. Titles and dates only. |
| `/<slug>` | One post. A private post looks the same as a missing page. |
| `/2024/12/29/<slug>/` | Old WordPress links. They lead to the post if it is public. |
| `/about`, `/projects` | Fixed pages in [src/pages.js](src/pages.js). About is hidden until its admin switch is on. |
| `/feed.xml`, `/sitemap.xml`, `/robots.txt` | For feed readers and search engines. Public posts only. |
| `/search?q=` | Search in titles and text. Readers find only public posts. |
| `/admin` | For Noah: filter posts and switch them between public and private, one or many at once, with undo. The owner also gets a switch on each post. Also the switches for the About page and for subscriber emails, which send nothing yet. |
| `/macro`, `/macro/<chart>` | For Noah: economic charts, read live from [FRED](https://fred.stlouisfed.org). Visitors get the missing page. `?range=` is `1y`, `5y`, `10y` or `max`. |
| `/api/...` | The one way in for content, for signed calls from Brain |

| Folder | What is in it |
| --- | --- |
| [src](src) | The Worker. Start at [index.js](src/index.js). |
| [src/macro](src/macro) | The macro charts. [catalog.js](src/macro/catalog.js) lists them all and explains how to add one. |
| [migrations](migrations) | Database changes, in order. Never edit one that has run. |
| [scripts](scripts) | Release, the WordPress import and local development |
| [test](test) | Checks against the real Worker runtime and a real browser |
| [docs/decisions.md](docs/decisions.md) | What Noah decided and why |

**Posts are never in this repository**, because it is public and some posts are private. They live only in the database.

## Published text history

D1 saves the current public posts once during migration. It then saves each distinct change to the public title, date, slug or rendered HTML in the same transaction as the post. Private drafts and unchanged republishes add nothing. Images are not copied. The site has no route to read history.

For an owner lookup, bind the post ID in this D1 query. The highest ID is the latest version. The saved time is UTC and the first snapshot of an existing post dates from migration.

```sql
SELECT id, saved, slug, title, date, html FROM post_versions WHERE post = ? ORDER BY id DESC;
```

## Work on it

Needs Node 22.

```sh
npm ci
npx playwright install chromium   # once
npm run dev                       # 150 made-up posts, made-up economic data and an owner sign-in link
./check.sh                        # screenshots go to out/
```

## Release

First, Claude or Codex uses the finished site in a browser if the change is visible. See [AGENTS.md](AGENTS.md). Then a push to `main` runs [Release](.github/workflows/deploy.yml): checks, database changes, code, then a check of the live site. Undo a bad release with `git revert`. To copy the WordPress posts again, run Release by hand with **import**. It updates text and never changes what is public.

## Access

- Noah signs in through [Brain](https://nwr7794--brain-connections.us-east.modal.run/), which already checks the Google account. Brain sends a ticket that lasts one minute, and the site keeps a cookie for 90 days.
- Brain signs each publish call the same way. Both use `SITE_KEY`, which Brain derives and the release sets.
- The Cloudflare token is on Brain's Connections page. Brain gives it only to `deploy.yml` on `main`. This repository stores no key.
- The FRED key follows the same path. Run Release after Noah changes it. The release then asks the live site for every chart and prints a warning for each one that fails.
