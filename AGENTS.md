# Robbie.life agent instructions

Read [README.md](README.md) for how the site works and [docs/decisions.md](docs/decisions.md) for what Noah wants. Then change only what the task needs.

- **Privacy comes first.** A private post must look exactly like a missing one: page, old link, image, list and feed. Every query that a visitor can reach needs `public = 1`. This repository is public, so never put post text, names from posts or keys in code, tests, issues or logs. Use made-up samples.
- **Keep it light.** No framework, no web fonts, no client script on public pages, no request to another site, and no new package without a clear need. Each public page stays under 14 kB before images.
- **Keep the look.** Reuse the classes in [src/style.css](src/style.css). Check 390 and 1280 pixels wide. Text must stay readable and links must work with a keyboard.
- Owner actions go in the `OWNER` table in [src/index.js](src/index.js), which checks sign-in and origin in one place. Content comes in through [src/api.js](src/api.js) only.
- Escape every value that goes into HTML with `escape`. Use bound parameters in SQL.
- A database change is a new numbered file in `migrations`. It must work with the code that is live now.
- Run `./check.sh`. Test what would leak, lose content or break silently, with one test per behavior. Look at the screenshots in `out/`.
- Before a visible change goes to `main`, Claude or Codex walks through the finished site with `npm run dev`, as a visitor and as the owner, at both widths. Workers skip this. Follow the [walkthrough steps](https://github.com/nwr7794/brain/blob/main/.agents/skills/project-orchestration/SKILL.md#final-walkthrough).
- Update the README or decisions when a change makes them wrong. Write in short, plain sentences.

Noah's general rules are in the private [Brain instructions](https://github.com/nwr7794/brain/blob/main/AGENTS.md). Push to `main` by default. Never force-push `main` or rewrite its history. Changes to robbie.life itself, public posts, messages to readers and spending need Noah's word.

Low-cost models build labelled issues here. See the [worker guide](https://github.com/nwr7794/brain-functions/blob/main/.github/worker/README.md).
