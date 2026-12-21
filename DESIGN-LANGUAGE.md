# DESIGN-LANGUAGE.md — the Brand v2 look, for building new screens

**Read this before drawing or building any new screen.** It is the short
version of the 13 screens already redesigned (sections 30–44 and the RFQ desk
block at the end of `src/vipsar-theme.css`, and the "Brand v2 rollout" part of
`CLAUDE.md`). The aim is one thing: a new screen should look like it was
drawn the same day as the old ones. Reuse what is listed here; add a new class
only when nothing here fits.

`UI-DESIGN.md` is how to *decide* (real numbers first, measure and look).
`CLAUDE.md` is what each screen *is*. This file is what the new look is made
of. If a class below no longer exists, trust the CSS and fix this file.

---

## 1. Turning the look on

- The screen calls `useBrandV2Page()` (`src/hooks/useBrandV2Page.js`). That
  puts `vip-v2` on `<html>` while the screen is mounted; section 30 redefines
  the `--vip-*` tokens under `:root.vip-v2`. A screen that doesn't call it keeps
  the old look.
- Style the screen from **tokens only** (`var(--vip-ink)` and so on). Never a
  literal hex: dark mode cannot reach it. Dark mode has two paths
  (`:root.vip-v2[data-theme="dark"]` and the `prefers-color-scheme` one), both
  already set by section 30, so a screen built from tokens needs no dark block.
- Each screen gets ONE wrapper class (`.vip-rd`, `.vip-tm`, `.vip-ll`...) and
  its CSS goes in a **new section appended at the end** of `vipsar-theme.css`,
  with the next unused number (check the list of `N. ` headers first — the
  numbering in that file is not in order). Scope every new rule under the
  wrapper. **Do not edit a shared class** (`vip-card`, `vip-seg`, `vip-t2-*`...)
  to suit one screen: other screens depend on it.
- Wider than a plain page, use `vip-wide` (1180px; All leads 1320, forms 640).
  `vip-narrow` (700px) is only for single-column content.

## 2. The brand, in numbers

- Warm charcoal `#1d1c1a`, stone `#f5f2ec`, **Architect Blue `#2a4a9e`**
  (tint `#e6ebf6`; in tokens `--vip-teal`, `--vip-v2-link`, `--vip-v2-tint`).
- **Figtree** everywhere (self-hosted; the rupee sign ₹ comes from the latin-ext
  file). No other font.
- **12px** corners on cards, buttons and fields, **8px** on tags and pills.
- **Soft shadows, no outlines** (`--vip-v2-shadow`; in dark mode a lighter card
  with a faint edge instead, which `--vip-v2-card-edge` handles).
- Target / pace bar is rust `#a8402a` (`--vip-v2-pace`) until 100%, then green.
  "Late" and "missed" are rust words, never red/amber chips.
- One stage colour: stage pills are a single tint pill, not a colour per stage.
- Chart order if a chart is unavoidable: blue `#2f5bc4`, amber `#c47510`, teal
  `#1c9a8a`, terracotta `#c9553d`, plum `#8a5cc2`, olive `#5f9230`. Prefer a
  number or a list (see `UI-DESIGN.md`).

## 3. The pieces to reuse

| You need | Use | Seen on |
|---|---|---|
| A white card | `.vip-t2-card` with `.vip-t2-card-head`, `.vip-t2-card-title` (16/600), optional `.vip-t2-count` (tint pill) and `.vip-t2-link` ("Details ›") | Today, RFQ desk |
| A "show more" row inside a card | `.vip-t2-more` (blue), or `ShowMoreRows` | Today, RFQ desk |
| Four number tiles in one card | `.vip-t2-hero` + `DayKpiStrip` (`.vip-dd-kpi-grid`, `.vip-dd-kpi-tile`): 2×2 on a phone, 4 across from 1024px | Today, RFQ desk |
| A switch between 2–3 views on a phone | `.vip-seg` + `.vip-seg-btn` (stone track, active = white with shadow); with counts `.vip-e2-seg` + `.vip-t2-count`. Hide the lanes you aren't showing with CSS, don't unmount them | Estimation Today, RFQ desk |
| A search box, filter chips, a bottom sheet, a labelled dropdown | the `.vip-ll-*` family: `.vip-ll-toolbar`, `.vip-ll-box` / `-input` / `-clear`, `.vip-ll-chips` / `.vip-ll-chip` (+ `.vip-ll-on`), `.vip-ll-sheet` (+ `-handle`, `-head`, `-body`, `.vip-ll-backdrop`), `.vip-ll-dd`, `.vip-ll-card`, `.vip-ll-tag`, `.vip-ll-link`, `.vip-ll-empty`. Wrapper `vip-ll` | All leads, My Team |
| A long list as rows | rows inside one `.vip-ll-card`, two lines, no avatar unless the board drew one | All leads, My Team |
| A sortable table on desktop, a card per row on a phone | **One `<table>`**. From 1024px it is a table (right-aligned numbers, a chevron column). Below it, CSS turns each `tr` into a small grid card using `data-label` on each cell (`td::before { content: attr(data-label) }`), the header row is hidden. See the `.vip-rd` block | RFQ desk; My Team uses a separate phone list instead |
| Queue rows (lead, waiting, windows, products) | `RfqQueueRow` (`.vip-rfq-qrow*`) inside a `.vip-e2` wrapper | Estimation / Production Today, RFQ desk |
| Picking one of a few options | plain wrapping buttons, picked = tint: `.vip-nl-opt` / `-on` | New lead |
| Choosing a type | icon tiles `.vip-la-tile` (`LogActivityIcons.jsx`, `LaIcon`) | Log activity |
| A soft explanatory box | `.vip-la-say` | Log activity |
| On/off | `Switch.jsx` (a real checkbox with `role="switch"`) | Profile |
| A small tag | `.vip-role-tag`, `.vip-ll-tag` | many |
| A date range | `DateRangeSelector` + `PeriodStepper`. Restyled in the new look **only under `.vip-rd`** so far; the next screen that uses it should move that block to a shared selector (ask first) | RFQ desk |
| Success after saving | a card: check circle, "<Thing> logged", a line with the when, fact rows, then a tint button and a stone button. See Log activity and New lead | Log activity, New lead |
| A people / property row with an icon | `LeadFeedRow.jsx`, the People card on Lead detail | Lead detail |

Other shared rules for these pieces:
- Section labels on a page ("Right now", "Over the period"): 15px / 700 ink,
  no uppercase, no letter-spacing.
- Counts: a tint pill. A count that means "needs attention" turns the warn tint
  only when above 0.
- "Waiting" and "late" are **words**, never chips: grey, bold when nearly late,
  rust with "· late" when late.
- A name that is a person is a link to `/employees/:id`; a lead or client is a
  link to `/leads/:id`. Inside a row that is already a link, use
  `EmployeeLink`.
- No avatars on phone rows (they eat width) unless the board drew them.

## 4. Phone and desktop

- Phone is below 1024px, desktop from 1024px. **Design both.** The phone has a
  bottom nav (Today, Leads, +, Dashboard, Follow-ups); a drilled route hides it.
- A rule that sets `display` on something `.vip-only-mobile` /
  `.vip-only-desktop` goes **inside the media query that owns it**, or it leaks
  the hidden half through (this has bitten three times).
- Inputs are 16px on a phone (stops iOS zooming) and 14px on desktop.
- A save / log button is pinned to the bottom on a phone and closes the card,
  right-aligned, on desktop. Its label names the action ("Log site visit"), and
  it is greyed, never relabelled, until valid.
- Forms on desktop are one centred 640px column when there is nothing else to
  show beside them; add a 360px side column only when a real thing exists to
  show (the lead, on Log activity).
- A top bar already says the screen's name on most routes; add an in-page title
  only if the board drew one.
- Phone lists show fewer fields than desktop tables. Say what is dropped.

## 5. Words and states

- Sentence case everywhere ("Log site visit", not "LOG SITE VISIT").
- **No sample emails, passwords or phone numbers** in placeholders, tests or
  mock data. The company uses no placeholder text in the login fields.
- **No "CRM" under the wordmark.** The product name is VIPSAR.
- Every screen has all four states drawn and built: **loading** ("Loading…"),
  **empty** (a plain sentence that says what to do), **error** (a soft rust
  bar above the content, with the real message), and **nothing in range**
  (zeros and dashes, never blank). Keep the existing wording when a screen is
  restyled unless the owner changes it.
- Never invent a number: an unknown value is `—`, not 0.

## 6. How to build a new screen (do it in this order)

1. **Read** this file, `UI-DESIGN.md`, the screen's current page in
   `src/pages/`, the screen's section in `CLAUDE.md`, and who can reach it
   (`App.jsx`, `ProtectedRoute`, the `can…` helpers).
2. **Ask first** with `AskUserQuestion`, 2–4 questions with a recommended
   option, about anything that changes what the user sees: what the phone
   shows, what is dropped, what the desktop layout is, what happens to the
   things already there. Don't guess.
3. **Draw** the phone and the desktop (and the states) on the Claude Design
   canvas, or describe them precisely if no canvas is available, and wait for
   an explicit "looks good".
4. **Build exactly what was approved**, using section 3 first. New classes go
   under the screen's wrapper in a new section at the end of the stylesheet.
   Don't change what a screen does, what each role sees, or any query, unless
   the owner asked.
5. **Check every role that can reach the screen at both sizes**, in light and
   dark: 390px and 1440px, plus about 1100px. Look at it (a screenshot) and
   measure it; either alone misses bugs. Compare against the board point by
   point.
6. Run `npx oxlint src`, the build and `npx vitest run`.
7. **Add a bullet to `CLAUDE.md`** ("Screen N — name, file, route, section,
   wrapper") saying what was drawn, what was deliberately left out, and what
   did not change.
8. Finish with: the outcome in a line or two; a **numbered checklist** to check
   on the real screen; and a **list of every deviation** from the board. Don't
   commit or push until asked, and then name each file explicitly.

## 7. Don't

- Don't restyle a shared class or another screen's section.
- Don't hardcode a colour, a font or a pixel figure that a token covers.
- Don't add a library, a colour, a font or a new pattern when a piece in
  section 3 does the job.
- Don't use outlines for cards, a different corner radius, or a stage colour
  per stage.
- Don't build on a guess. Ask.
