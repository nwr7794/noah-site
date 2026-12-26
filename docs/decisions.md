# Decisions

Newest first. Add a dated line when Noah decides something or a choice would surprise the next person.

## 2026-12-26 · Published text history

Keep writing in Notion. D1 triggers save public versions from both publishing and the admin switch. This keeps the history private and avoids a second storage service. No editor, restore button or change to approval.

## 2026-12-25 · Macro dashboard

From Noah:

- Revive the macro dashboard, on this site. It helps Noah steer savings across asset classes with a 1 to 3 year view. Inflation, growth, interest rates and the US government's finances matter most. It must be very good on a phone.
- Use FRED with a free key. It is for personal use.

Choices:

- **Private, with no public switch.** [FRED's terms](https://fred.stlouisfed.org/legal/terms/) limit what a website may show, and some series belong to others. A public version needs other sources. The Treasury, BEA and New York Fed serve most of the same numbers without a key.
- **Read live, store nothing.** The same terms do not allow storing the data. So there is no table, no cache and no daily job, and each view shows the newest values.
- **Each chart is an SVG file from the Worker.** The page appears at once, each chart loads on its own, one failure leaves the rest, and no script is needed.
- **The list of charts is a file.** An assistant adds a chart from one sentence. The previous attempt tried chat, alerts and movable cards at once, showed made-up numbers without a key, and was never used. Add those only when Noah misses them.
- **At most two lines and one scale in a chart**, so that it stays readable on a phone.

## 2026-12-25 · Shared workers

Independent tasks can build together with separate file lists. Keep changes to shared visibility logic in order. Review each result before release.

## From Noah, 2026-12-25, after the first look

- A wider layout. It went from 640 to 860 pixels.
- About is hidden for now, with a switch on the admin page.
- On a post, the owner can switch it between public and private.
- Each post ends with links to the previous and the next post, with their titles.
- The admin list works like a Gmail inbox: filter, tick many, act on them at once.
- Search across the site.

## From Noah, 2026-12-25

- Name: **Robbie.life** for now. Pages: Blog, About, Projects.
- New design, simpler and cleaner than WordPress. Slightly warm off-white background. No post previews.
- One Blog section, with no split between daily and long posts. Old WordPress tags stay in the database and are not shown.
- Move all 153 posts, but not all public. Easy switch for one post, and in bulk by date.
- No comments move.
- Subscriber emails come later, as a switch on the admin page. Off for now.
- Noah writes in Notion, mostly in Daily Thoughts, but that may change. An assistant finds the page and confirms it with Noah. Then a fixed script on Modal publishes it. Its only input is the Notion ID or link.
- Editing a post after it is published can wait.
- The site must be very light and fast.
- Hosting on Cloudflare.

## Technical choices

- **Publishing from Notion has a preview.** A page in Daily Thoughts can hold a post and private notes, and its title is often a note to self. So the script first saves the page as a private post. Noah reads it on the site, gives a title and confirms. Only then does it turn public.
- **Notion's own tags are turned into plain markdown first** ([src/markdown.js](../src/markdown.js)). Tags that can name private pages disappear with their content. Unknown tags show as text, so a gap is visible in the preview.
- **A Worker and a database, not a static site.** A switch from public to private works at once, and private text never reaches a public file or Git history.
- **No framework.** The site has a few page types. Template strings keep a page under one network round trip.
- **`/slug` addresses.** Old dated links redirect, so nothing breaks at the switch.
- **All imported posts start private.** Noah chooses what to show before the switch.
- **WordPress cover photos are stored but not shown.** They are stock pictures and do not fit the design.
- **`source` names the origin of each post.** It stops the same Notion page from being published twice.
