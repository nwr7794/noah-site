# Decisions

Newest first. Add a dated line when Noah decides something or a choice would surprise the next person.

## 2026-12-31 · Publish only the confirmed preview

Each saved text gets a random revision. Publishing must name the revision that Noah confirmed, and the database compares it in the same step. An older revision is refused. A random value, not a hash of the text, because a repeated preview that failed on an image must also end the earlier approval.

## 2026-12-26 · Published text history

Keep writing in Notion. D1 triggers save public versions from both publishing and the admin switch. This keeps the history private and avoids a second storage service. No editor, restore button or change to approval.

## 2026-12-26 · Macro dashboard moved out

Noah: it must live in its own place, not as a tab here. It was a private page on this site for one day.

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
