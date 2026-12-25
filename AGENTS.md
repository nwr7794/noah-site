# Robbie.life agent instructions

Read [README.md](README.md) for how the site works and [docs/decisions.md](docs/decisions.md) for what Noah wants. Then change only what the task needs.

- **Privacy comes first.** A private post must look exactly like a missing one: page, old link, image, list and feed. Every query that a visitor can reach needs `public = 1`. This repository is public, so post text and names from posts must never appear in it.
- **Macro is private too.** Everything under `/macro` is for the owner only. Never store, cache or log what FRED returns. Tests use the made-up numbers in [test/fred.js](test/fred.js).
- **Keep it light.** No framework, no web fonts, no client script on public pages, no request to another site, and no new package without a clear need. Each public page stays under 14 kB before images.
- **Keep the look.** Reuse the classes in [src/style.css](src/style.css). Check 390 and 1280 pixels wide. Text must stay readable and links must work with a keyboard.
- Owner actions go in the `OWNER` table in [src/index.js](src/index.js), which checks sign-in and origin in one place. Content comes in through [src/api.js](src/api.js) only.
- Escape every value that goes into HTML with `escape`. Use bound parameters in SQL.
- A database change is a new numbered file in `migrations`. It must work with the code that is live now.
- `./check.sh` writes screenshots to `out/`. Look at them.
- Do the final walkthrough with `npm run dev`, as a visitor and as the owner, at both widths. Follow the [walkthrough steps](https://github.com/nwr7794/brain/blob/main/.agents/skills/project-orchestration/SKILL.md#final-walkthrough).
- Changes to robbie.life itself, public posts and messages to readers need Noah's word.

<!-- shared-rules:start. Copied from Brain, where Noah changes them. The next sync overwrites edits made here. -->
## Shared rules

These rules come from Noah and apply to every project.

- **Build for Noah alone.** Noah is the only owner and user of the tools. Use one account per service. Add nothing for other owners or several accounts.
- **Simple first.** Choose the smallest design that works. Improve what exists before you add something new. A new package, service or layer needs a clear need today.
- **Just enough security.** Keep private data private and keep software current. Add no layer that slows development without a clear need.
- **No secrets or personal data in the repository.** This covers code, tests, issues, logs and screenshots. Use made-up samples.
- **One place for keys.** Noah adds or replaces a key only on Brain's Connections page. Never ask for a key in a chat or a file.
- **Cheap models build, strong models lead.** Claude or Codex plans, reviews and does the hard work. Handle trivial reversible edits directly when delegation would take longer. Low-cost workers build small labelled issues. A worker sees only the issue and this repository, so put what it needs there.
- **Minimum viable tests.** Test what would break silently or do harm: access, writes, lost content and wrong data. Prefer one test per behavior. Delete tests with the code they cover.
- **Judge the real result.** Run `./check.sh`, then look at the page, the flow or the data itself. Never weaken a check to pass. Say what you did not test.
- **Walk through visible changes.** Before a release that changes what a person sees or does, Claude or Codex uses the finished app in a browser, at phone and desktop width. This is the last step. Workers skip it.
- **Docs live with the project.** The README says how it works. `docs/decisions.md` says what Noah decided and why. Update them in the same change. Brain only links to the project.
- **Push to `main`** after the checks pass. Workers do not commit or push. Never delete a repository, force-push `main` or rewrite its history.
- **Ask Noah first** before spending, making something public, sending messages, changing real accounts or adding schedules. Decide routine details yourself.
- **Little work for Noah.** Automate setup and release. Make any step that only Noah can do short, with a direct link, and possible from a phone.
- **Write plainly.** Use short sentences, active voice and the same word for the same thing.
<!-- shared-rules:end -->

More detail for Claude and Codex is in the private [Brain instructions](https://github.com/nwr7794/brain/blob/main/AGENTS.md).

Low-cost models build labelled issues here. See the [worker guide](https://github.com/nwr7794/brain-functions/blob/main/.github/worker/README.md).
