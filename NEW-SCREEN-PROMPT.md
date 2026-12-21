# NEW-SCREEN-PROMPT.md

Paste everything below the line into Claude Code, and replace the text in
<angle brackets> with the screen name and what it is for. (To make it a
`/new-screen` command, copy this file to `.claude/commands/new-screen.md` and
use `$ARGUMENTS` in place of the angle-bracket text.)

---

I want a new screen in the Brand v2 look: <screen name or route, and what it is for>

Follow the same process as the 13 screens already done. Do it in this order and
don't skip a step:

1. **Read first**: `DESIGN-LANGUAGE.md`, `UI-DESIGN.md`, the "Brand v2 rollout"
   part of `CLAUDE.md` (at least screens 9, 10, 12 and 13 as worked examples),
   the current page in `src/pages/` if there is one, `App.jsx` for the route and
   who can open it, and the section-30 tokens in `src/vipsar-theme.css`.
2. **Ask me before you draw or build.** Use `AskUserQuestion` (2–4 questions, a
   recommended option each) for anything that changes what I see: what the phone
   shows and what it drops, the desktop layout, what happens to things already
   on the page, which roles see what. Don't guess. If something is still unclear
   later, ask again.
3. **Show me the design before building**: describe or draw the phone and the
   desktop, plus the empty, error, loading and nothing-in-range states, using
   pieces from section 3 of `DESIGN-LANGUAGE.md`. If a piece you need is not
   listed, say so and propose it. Wait for me to say "looks good".
4. **Build exactly what was approved.** Call `useBrandV2Page()`; one wrapper
   class; new CSS as a new numbered section at the end of
   `src/vipsar-theme.css` (check the existing numbers first), tokens only,
   `display` rules inside media queries. Don't change shared classes, queries,
   or what each role can see. No sample emails or passwords anywhere.
5. **Check it**: every role that can reach the screen, at 390px and 1440px
   (and about 1100px), light and dark. Take screenshots and look, and measure.
   Compare with what I approved, point by point. Run `npx oxlint src`, the
   build, and `npx vitest run`.
6. **Add a "Screen N" bullet to `CLAUDE.md`** (route, file, section, wrapper,
   what was drawn, what was left out, what did not change).
7. **Finish with**: a line or two on the outcome; a numbered checklist I can
   tick on the real screen; and every deviation from what I approved. Don't
   commit until I say so. When I do, name each file explicitly (never
   `git add .` or `-A`), leave out `Schema/one_off_*.sql`, and don't push until
   I say so.
