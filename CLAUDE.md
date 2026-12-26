# CLAUDE.md

Start every reply with my name (Code Genius).

Guidance for Claude Code when working in this repository.

**Building or redesigning a screen? Read `DESIGN-LANGUAGE.md` first** (the Brand v2
look, the pieces to reuse, and the build order). `NEW-SCREEN-PROMPT.md` is the
starter prompt for the whole process.

## IMPORTANT — ask before you build

**Ask clarifying questions whenever a request leaves real room for
interpretation. This takes priority over any "bias toward acting without
asking" default.** The user would rather answer two or three questions up
front than review a screen built on a guess. A wrong guess costs a full
build-and-revert cycle; a question costs one message.

Use `AskUserQuestion` (2–4 questions, recommended option marked) as soon as
any of these is true — don't wait until you're stuck:

- The request names a UI change but not the exact placement, shape, or
  wording ("add a lead count alongside the pipeline" — *which* pipeline
  figure? the KPI tile, the card header, both?).
- "Bring back the old look" / "like it was before" — confirm *which*
  previous state.
- A feature could reasonably be inline (filters on the current screen) or
  navigational (a second screen/panel). These look nothing alike.
- The change removes or replaces something that already exists — confirm
  what happens to what's there now, and what fills the space it leaves.
- Anything touching layout on a screen the user actively uses.

Purely technical choices (which util to reuse, where a class belongs) you
should still just decide. This rule is about **what the user sees and how it
behaves**.

**If a request doesn't say which role it's for, ask.** Don't infer it from
whichever role happens to be logged in on the preview tab. This app has five
sales roles (`owner` / `sales_executive` / `sales_coordinator` /
`sales_manager` / `business_development_manager`) and they diverge
constantly — plus the two RFQ-desk roles (`production_executive` /
`estimation_executive`, see Roles), which so far see only a placeholder.

## IMPORTANT — every change is a role × breakpoint matrix

**Nothing is done until it has been checked at BOTH widths for EVERY
affected role.** Mobile (<1024px) and desktop (≥1024px), against each of the
five roles the change can touch. A capability that appears on a phone but
not on desktop (or the reverse) is a bug unless this file records it as a
deliberate decision.

This shipped once: a sales coordinator had no New Lead and no Log Activity
anywhere on desktop, because `BottomNav.jsx` computed the same capability
twice — the mobile FAB OR'd the role in at its own call site while the
desktop `.vip-nav-extra` links kept older exec/owner-only flags. Two rules
follow:

- **One flag per capability, read by both renderings.** Never let a mobile
  and a desktop control compute the same permission separately. Correcting
  the boolean without merging the two leaves the trap armed. Gate the link,
  not the viewport.
- **Walk the matrix before declaring done.** Five dev servers
  (`role-owner`/`role-coordinator`/`role-exec`/`role-manager`/`role-bdm`,
  ports 5181/5182/5183/5184/5185) let several roles be logged in at once — separate origins mean separate
  localStorage. The two RFQ-desk roles have their own: `role-production`
  (5186, test login `production-exec`) and `role-estimation` (5187,
  `estimation-exec`); the accountant has `role-accountant` (5188, a test login
  the owner creates: Supabase Auth, Add employee, then `is_test_account = true`
  by SQL). **The session on a port may not match the port's name**; key
  off the rendered role in `.vip-sidebar-foot-role`, not the launch-config
  label.

## What this is

A CRM for a Tostem window & door dealership: leads, quotes, orders, installs.
React + Vite PWA, Supabase backend, Vercel host (deploys from `master`). Used
by sales executives mostly from a phone in the field, often with poor signal
— favor mobile-first layouts, don't assume a reliable connection.

The app's display name (tab title, PWA manifest, login heading, nav brand) is
**VIPSAR CRM** — VIPSAR is the dealership; Tostem is the product line it
sells. Don't "fix" one to match the other: schema/doc language ("Tostem CRM
schema") describes the product domain and predates the rename.

Domain model, lead-sourcing logic, and locked-in design decisions ("don't
reverse without discussion") live in `DECISIONS.md`, not here.

## Current state

Phases 0–11 built — the fifth role, **Business Development Manager**, shipped
2026-09-15 (see Roles → Business Development Manager). Each screen is
documented in its own section below. `BDM.md` (repo root) is now a historical
build log for that role: its §3 decisions and §10 session log explain *why*;
this file describes *what is*.

**Phase 12, the RFQ desk, LAUNCHED 2026-10-06** (`RFQ-DESK.md`, repo root):
two back-office roles after a sales exec's RFQ — Production Executive
(technical check) and Estimation Executive (Lixil quote). Steps 1–6 are live:
the database (switch ON since 2026-10-06 09:26 IST), role plumbing, the exec
side, both desk queues and the reporting changes (an RFQ counts toward the
target on approval; Needs Attention's "RFQs back with the exec"). See Roles →
Production Executive / Estimation Executive. The owner's **RFQ Desk** screen
(Step 7) is built (2026-10-06).

**Phase 13, post-sales, STARTED 2026-12-21** (`POST-SALES.md`, repo root —
read it before touching anything after a deal is won). Tostem only. Step 1
(Won → the accountant records the booking amount → the order reaches the
Estimation Executive) is built **without screens**: the database
(`migration_post_sales.sql`, run and verified live 2026-12-21, switch OFF), the role, the rules and
queries, **plus first-draft screens built 2026-12-21 at the owner's word**
("make the screens, Claude Design will make them better later"): the
accountant's Today / the owner's `/orders`, the order panel, and
`/booked-orders`. Claude Design will redraw them from
`POST-SALES-DESIGN-BRIEF.md` — don't polish them in passing.
See Roles → Accountant.

**Deliberately not built — don't add as a side effect of unrelated work:**

- A **`plans`-table screen.** The table has full RLS and zero UI anywhere.
- **A general browse-past-activities screen.** `ActivityLog` only *logs*
  new ones. The Day Review's day sheet covers one exec on one chosen day, a
  lead's timeline and a Sales Exec Profile cover their own slices — there is
  no "all activities, any range, filterable" screen.
- **Editing an existing follow-up's title/notes.** A Follow-ups screen does
  exist (`/dashboard?tab=followups`, `FollowUpsCard`, every role): create,
  Log activity & close, mark done, reschedule, cancel and reopen are all in
  the UI — see `FOLLOWUPS.md`.
- **Owner-name badges inside `DrilldownPanel.jsx`'s deeper bodies**
  (ageing/forecast/pipeline/loss row lists) as links, unlike everywhere else
  a person's name appears. A known gap, left deliberately.

**Open process gap, the owner's to resolve — don't "fix" it in passing:**
leads exist in the live DB with `order_value` set while still open (not
`won`/`lost`), i.e. a Booking Update was logged without the stage being
flipped to `won`. This contradicts the "a booked order is automatically won"
assumption `pipelineValue.js` leans on. It changes no figure today.

## Stack

- React 19 + Vite
- `vite-plugin-pwa` (manifest + service worker), configured in `vite.config.js`
- Plain CSS — one shared design-system stylesheet, `src/vipsar-theme.css`
  (design tokens + `vip-*` classes), imported in `main.jsx` after the
  deliberately-empty `src/index.css`.
- Oxlint (`npm run lint`), Vitest
- TanStack Query (+ `react-query-persist-client`, `idb-keyval`) for "instant
  open" — see Transport, caching and retries

## Structure

```
src/
  components/   reusable UI (ProtectedRoute, AppNav, BottomNav, NavIcons,
                PartySearchOrCreate, SiteSearchOrCreate, LeadSearchSelect,
                EmployeeSearchSelect, the four LeadDetail *Section components
                (Sales progress / Site details / Client details / Contacts),
                LeadQuickActions, LeadStageSection, LeadActivityTimeline,
                EmployeeLink, BdmChip, DateRangeSelector, the Dashboard cards
                (ActivityCountsCard, LeadsBySourceCard, ClosureForecastCard,
                TargetsVsActualsCard, SetTargetForm, LeadsListCard,
                LeadsByCategoryCard, SalesFunnelCard, LossReasonsCard,
                NeedsAttentionCard, KpiSparkRow, RightNowStrip,
                DashboardHeatmap, DonutChart, DrilldownPanel),
                DayReviewCard, DayReviewHeader (exports DayDateBar +
                DayKpiStrip), AddEmployeeForm, ManageEmployeesSection,
                DeletePartySection, ChangePasswordForm, InstallPrompt,
                NotificationPrompt, OfflineIndicator, UpdateBanner,
                FollowUpForm, FollowUpList, LeadFollowUpsCard, FabSheet,
                AssignedLeadsCard, NumPadInput, TodayGreetingHeader, TeamTodayPanel,
                FollowUpsCard, ShowMoreRows, ErrorBoundary, PeriodPicker,
                PeriodStepper, SnapshotTag,
                PipelineByStageCard, LeadExportPanel,
                BDM: BdmPoolCard, BdmUpdatesLine, BdmLeadUpdateCards,
                BdmRightNow, BdmTargetsCard, BdmTopArchitectsCard,
                BdmNetworkCard, BdmTargetsForm, ArchitectDirectory,
                FirmDirectory, ArchitectFollowUpsCard, NewArchitectForm)
  pages/        Login, Today (the role switch for `/`), Home
                (sales_executive's own `/`; takes an `embedded` prop),
                OwnerToday, CoordinatorToday, ManagerToday, BdmToday, Profile,
                Search, DashboardRoute (→ Dashboard | BdmDashboard), NewRoute
                (→ LeadQuickCapture | BdmNew), LeadDetail, EmployeeProfile,
                MyTeam, ActivityLog, MyArchitects, ArchitectProfile,
                ArchitectNetwork, FirmProfile, RfqDesk, TeamReport, Orders
                (+ AccountantToday), NotFound
  contexts/     AuthContext (session + employee lookup);
                HeaderContext (dynamic {title, sub} override for AppNav)
  hooks/        useOnlineStatus.js, useIsMobile.js (the 1024px breakpoint as
                a JS boolean), useBdmPeriodRows.js, useBdmRoster.js,
                usePeriodOffset.js, useCanExportLeads.js,
                useCachedQuery.js (+ useSyncState), useAttentionBuckets.js,
                useOfficeDirectory.js
  lib/          supabaseClient.js, supabaseFetch.js, queryCache.js,
                queryClient.js,
                fetchAllRows.js, sanitizeForIlike.js, errorMessage.js,
                format.js, dbTime.js, initials.js, theme.js, roles.js,
                tabRoutes.js,
                option lists: siteStageOptions, leadStageOptions,
                lossReasonOptions, statusColors, activityTypes,
                sourceTypeOptions, meetingLocationOptions, partyTypeOptions,
                territoryOptions, targetMetrics,
                rules: pipelineValue, leadName, attention, stageProgress,
                meetingBucket, rfqKind, dateRanges, dateMath, targetPeriods,
                followupDates, dayReview, drilldownBuilders, selfAssignTest,
                appUpdate, poolLeads, architectStats, bdmDashboard,
                bdmLeadUpdates, architectNetwork, firmLabel, firmProfile,
                bookedOrders, leadSources, periodChange, leadExport, leadExportFile,
                rfqDesk, rfqDeskReport, officeScope, bdmPopups,
                teamReport, teamReportFile,
                queries: dashboardQueries, searchQueries, targetQueries,
                partyQueries, employeeQueries, lookupQueries,
                leadOwnerHistory, dayReviewQueries, followUpQueries,
                notificationQueries, authQueries, pushSubscription,
                bdmQueries, architectQueries, accompaniedQueries,
                leadDetailQueries, screenQueries (every combined fetch a
                remembered screen makes — see Instant open),
                leadExportQueries, teamReportQueries
  assets/       images, icons
  sw.js         the service worker source (push handlers only)
  vipsar-theme.css   the app's one design-system stylesheet
```

Outside `src/`, `supabase/functions/send-followup-reminders/` is the only
backend code in this repo — a Deno Edge Function, not part of the Vite
build, deployed independently. **Its name is now wrong and must stay wrong:**
it sends both follow-up reminders and lead-assignment pushes, but renaming it
changes the invoke URL and would silently break the configured cron.

### Routing (`App.jsx`)

`/`, `/profile` (every role), `/search` (every **sales** role — `canSearch`),
`/leads/:id` (every sales role plus the two RFQ-desk roles — `canOpenLeads`),
`/dashboard` (every
**sales** role only — `canSeeSalesDashboard`),
`/leads/new`, `/employees/:id` (**not the BDM**), `/activity` (**not owner**),
`/team` (**owner + sales_manager**), `/team-report` (**owner + sales_coordinator +
sales_manager** — `canSeeTeamReport`), `/architects/:id` (every role),
`/architects` (**BDM only**), `/network`, `/firms/:id`, `/firms/by-name` and
`/rfq-desk` (**owner only**) and
`/orders` (every role with a deal or a job in it — `canSeeOrdersBoard`; `/booked-orders` and `/won-orders` only redirect to it). `/dockets` (**Production Executive only** — `canSeeDocketQueue`, her "Docket required" tab). There is no
`/settings` or `/account` route; both merged into `/profile`.

**Every `allowedRoles` is derived from a `roles.js` capability** —
`rolesWith(canLogActivity)` and so on — and `BottomNav` (sidebar + FAB sheet
flags) and the Dashboard tiles read the same functions, so a link and its route can't
disagree. Add a capability function there rather than listing roles in
`App.jsx`. `DashboardRoute`/`NewRoute`/`Today` pick a per-role page;
**`Today.jsx` names every role explicitly** and an unknown role gets a
message, never the exec's `Home` (it used to fall through to it).

`/employees/:id` is gated *inside* `EmployeeProfile.jsx`, not by
`ProtectedRoute`'s `allowedRoles` — a sales exec may view their own page but
not a colleague's, which isn't a role-level distinction `ProtectedRoute` can
express.

`ProtectedRoute` handles redirect-to-login and role gating (redirect to `/`
on mismatch), plus a hard block for `employee.is_active === false` — a
full-page "Account deactivated" message with a Log out button, no nav,
checked **before** the role gate. That mirrors what
`rls_policies.sql`'s `current_employee_id()`/`current_employee_role()`
enforce server-side; without the screen, a deactivated session would just
see every query come back empty.

**`AuthContext` is the single source of truth for who's logged in and what
their role is.** Use `useAuth()`; never re-query `employees` in a component.

**The employee lookup runs ONCE per signed-in user, and an error is never
"Account not linked"** (2026-09-21 outage). auth-js fires `SIGNED_IN` every
time the app returns to the foreground and `TOKEN_REFRESHED` hourly; the old
listener re-queried `employees` on each and set `employee = null` on any
error, so one failed request replaced the whole app with "Account not
linked" for every employee at once. Now `employeeStatus` is
`loading`/`ready`/`unlinked`/`error`: `unlinked` only when the database
answers with no row, `error` (after one retry) shows `ProtectedRoute`'s
"Couldn't load your account" + Try again, and a failure never discards an
employee already loaded. Don't reintroduce a lookup per auth event, and
don't `await` Supabase calls inside the `onAuthStateChange` callback.

`ProtectedRoute` renders `<div className="vip-app">` containing `AppNav`
(`vip-header`), `{children}` (`vip-body`) and `BottomNav`
(`vip-bottom-nav`). Heights come from `--vip-header-h` /
`--vip-bottom-nav-h` and `env(safe-area-inset-bottom)` (which needs
`viewport-fit=cover` on the viewport meta) so the bottom bar clears the iOS
home-indicator area.

Primary navigation lives in `BottomNav`; `AppNav` is a per-route header
(title/sub/back/avatar). Profile is reached by tapping an avatar: `AppNav`'s
header avatar, `BottomNav`'s sidebar-foot avatar, or Home's own mobile-only
one (Home is the single route with no `AppNav` header).

## Design system (`src/vipsar-theme.css`)

One shared stylesheet, built against a Claude Design handoff. `src/index.css` is
kept as a deliberately empty seam, since `main.jsx` imports it first.

**📄 Read `UI-DESIGN.md` (repo root) before designing or redesigning any
screen.** This section describes what the components ARE; that file is how to
choose what to build and how to know it works. Each of its rules is paid for
by something that shipped wrong here. The two most reusable: **pull the real
numbers before choosing a chart form**, and **measuring and looking catch
different bugs, so do both**.

### Non-negotiable rendering standard

- **Pick the right width class on purpose.** `.vip-narrow` (700px) is for
  genuinely single-column content only (forms, one list/detail page).
  Anything with a multi-card grid, chart, table or rail needs `.vip-wide`
  (1180px) or `.vip-cols`/`.vip-cols-3`. Wrapping wide content in
  `.vip-narrow` produces the "huge empty gutters at desktop width" bug. If a
  screen looks narrower than its content warrants, that's a bug.
- **Always visually verify new/changed UI in the browser preview at desktop
  width before calling it done.** Take a screenshot and actually look for
  unexplained empty space, misaligned grids, overflow, or elements that
  don't reach the edges they should. Don't just trust the class names.

### Cascade traps

- **`.vip-only-mobile`/`.vip-only-desktop` vs a later `display`.** Both are
  single-class rules, so any *unguarded* `display` you declare on the same
  element in a later section wins at equal specificity and leaks the hidden
  half through. This has bitten three times. Fix: leave `display` out of the
  base rule, set it only inside the media query that should own it.
- **A class shared between a row and a column container must not carry a
  flex basis.** `flex: 1 1 150px` sets width in a row and *height* in a
  column — it made every filter facet 150px tall in the mobile panel.
- **A negative margin inside an `overflow-x: auto` container is a
  scrollbar.** A row hover tint inset with `margin: 0 -8px` produced a real
  8px horizontal scroll. Use padding on both the row and its header instead,
  so the grids stay column-aligned.
- **A flex item with `overflow: hidden` shrinks to its border when its column
  overflows.** `.vip-dd-stats` is a direct child of `.vip-dd-panel` (a
  scrolling flex column); `overflow: hidden` gives it `min-height: 0`, so any
  popup taller than the window squashed the 4-figure strip to 1.6px (2px on a
  phone) and hid every figure — short popups never showed it. `flex-shrink: 0`
  on it is load-bearing; a new overflow-hidden direct child of that panel
  needs the same.
- **Section 22 is dark mode** and only redefines `:root` tokens and
  `.vip-chip-*`, never layout, so a later section can't beat it — **provided
  that section styles itself out of tokens rather than hardcoding a colour.**
  A literal hex declared after 22 is a colour dark mode cannot reach. The
  `--vip-shell-*` family is the deliberate exception in the other direction:
  22 leaves it alone, because header/bottom-nav/login are dark chrome in both
  themes, so a component built from those tokens needs no dark block. Add new
  sections at the end.

- **`a:hover` outranks a single class.** It repainted a `<Link
  className="vip-btn">`'s label in the colour its background turned on hover
  (invisible text, 2026-12-05). The global rule excludes button-shaped links
  with `:where(:not(…))`; a new anchor class with its own filled background
  goes in that list or declares its own `a.x:hover` colour. `.vip-btn:hover`
  is a darkening overlay (`background-image`), never a replacement colour, so
  red, blue and v2 buttons keep their own.

### Components and conventions

* **App column** — below 1024px `.vip-app` caps every screen at
  `--vip-app-max` (460px), centered on `--vip-canvas-2`. `.vip-header` and
  `.vip-bottom-nav` are `position: fixed` but width-capped the same way, so
  they track the app column, not the viewport. At ≥1024px the cap is
  deliberately dropped for the sidebar layout below.
* **Fonts** — Archivo (headings/numbers), IBM Plex Sans (body), IBM Plex Mono
  (ids/timestamps), self-hosted in `public/fonts/` rather than the Google
  Fonts CDN, so they're same-origin, covered by Vercel's `immutable` caching,
  and not a render-blocking third-party request.
* **Header** (`AppNav.jsx`) — per-route title + sub from a `ROUTE_HEADERS`
  lookup, a back button on every route except `tabRoutes.js`'s `TAB_ROUTES`
  (`/`, `/search`, `/dashboard` — the same set drives `ProtectedRoute`'s
  `.vip-drilled` class, which hides the mobile tab bar everywhere else;
  `/profile` is deliberately not one, so it keeps its back button), and an
  avatar `Link` to `/profile`. No Log out button — that lives at the bottom
  of Profile. **A sub describes the screen as it is now; re-check it when a
  screen's rules change.** Lead Detail and Dashboard need a sub `AppNav`
  can't compute, so they push it via `HeaderContext`'s `useHeaderOverride()`
  and clear it in their effect cleanup so it can't leak to the next route.
* **Stage colors** (`src/lib/statusColors.js`) — canonical stage → colour,
  keyed to `LEAD_STAGE_OPTIONS` so it can't drift. `stageChipClass` resolves
  to a `vip-chip-<stage>` pill, falling back to a dedicated neutral grey (not
  aliased to any real stage) for an unrecognised value. `stageFg` gives the
  raw foreground for places that only tint text/borders. **Display text never
  reads the raw stage value** — always `stageLabel()`, which falls back to
  the stored value unchanged.
* **Universal linking** — a person's name is always a link to
  `/employees/:id`; a lead or client's name always a link to `/leads/:id`.
  `EmployeeLink.jsx` exists for a name rendering *inside* a row that is
  already a `<Link>` (a nested anchor is invalid HTML and breaks the outer
  click target); it navigates via `useNavigate` + `stopPropagation`. Use a
  plain `<Link>` anywhere there's no outer link to nest inside.
* **`BdmChip`** — a small `.vip-role-tag` badge (the same style Day Review's
  "MGR" tag uses) marking which BDM brought a lead in, dropped in beside a
  lead's name wherever one renders company-wide: All Leads, Search, Lead
  Detail, every Follow-ups surface, Home's Closing Next, the Sales Exec
  Profile's Leads assigned, Closure forecast, and every lead-row list inside
  `DrilldownPanel` (Needs Attention, stale leads, pipeline-by-stage,
  top-leads-by-value, loss reasons). Deliberately **every role**, not
  owner/BDM-gated like the rest of the BDM feature — the owner's ruling was
  that anyone who can already see the lead should see this too. Renders
  nothing for a lead with no `bdm_employee_id`. Fetches its own roster
  (`useBdmRoster`, wrapping the now-`cachedQuery`-wrapped `fetchActiveBdms`)
  rather than taking one as a prop, since the row renderers it sits inside
  are nested several components deep in places (`Dashboard` →
  `DrilldownPanel` → `AgeingBody`, for one) — threading a prop through every
  intermediate layer would have touched far more files than the badge
  itself, and the cached roster means many chips on one screen still cost
  one request. **Known gap, closed 2026-09-18:** `leads_needing_attention()`
  now returns `bdm_employee_id` (`migration_needs_attention_bdm_chip.sql`
  run — see Outstanding migrations), so Needs Attention and the Stale-leads
  drill-down can show the chip; not yet re-checked in the browser. Three
  smaller RPC-backed panels (follow-up gap,
  on-hold insights, data completeness) and Home's "Today's activity" recap
  (which composes the lead name into one text string rather than a separate
  field) were left uncovered on the same reasoning.
* **KPI figures compute from data the page already fetched** — no new
  queries. Home's KPI grid and Dashboard's KPI band both reuse
  `computeOrderValueActuals` (exported from `TargetsVsActualsCard.jsx`) for
  "won", so that definition can't fork.
* **`?tab=leads` is the only way to reach All Leads.** Dashboard has no
  in-page tab buttons; a plain `/dashboard` always means Reports. Synced with
  a `useEffect` on `searchParams`, **not** a `useState` initializer —
  navigating between sidebar links while already on `/dashboard` changes the
  query string without remounting, and an initializer would only ever see the
  first value.

### Desktop layout (≥1024px)

Unaffected by anything in the Mobile redesign section, which only ever
touches `@media (max-width: 1023.98px)` or the `.vip-only-mobile` half of a
pair.

`BottomNav.jsx` becomes a persistent left sidebar: the Home/Search links plus
five `.vip-nav-extra` ones (New Lead, Activity Log, Dashboard, All Leads,
and — owner + sales_manager — My Team), a brand block, and the employee's
name/role pinned at the bottom as a `Link` to `/profile`. All hidden on
mobile via CSS, not conditional JSX. Because `.vip-sidebar-foot` is a `Link`
it also matches the plain `.vip-bottom-nav a` rule, so anything styling or
hiding it must use the `.vip-bottom-nav a.vip-sidebar-foot` form to win.

The sidebar rests as an icon-only rail (`--vip-sidebar-w-collapsed`, 68px —
this is what the content padding and header offset always reserve, so
hovering never reflows the page) and widens to `--vip-sidebar-w` (232px) on
`:hover`, floating over content as an overlay. Pure CSS, no React state:
labels sit at `max-width: 0; overflow: hidden` and transition open. Icons are
hand-authored inline SVG in `NavIcons.jsx`.

Every page wraps its content in `.vip-narrow` (LeadDetail, LeadQuickCapture,
ActivityLog, Profile, Search) or `.vip-wide` (Home, both Dashboard tabs).
These are plain utility classes, not components.

Inside `.vip-wide`, Dashboard's cards sit in `.vip-report-grid` (2 columns);
`.vip-span-2` breaks a card out to the full row. **Get the pairing wrong (an
odd number of half-width cards) and CSS grid leaves a visible gap** — check
with computed `getBoundingClientRect()`, don't eyeball it.
`.vip-report-grid` is `align-items: stretch`, so a shorter paired card fills
its row and the slack sits inside the card rather than as a hole in the page;
`.vip-total` carries `margin-top: auto` so a stretched card's Total row
anchors to its base. **`.vip-featured-row` deliberately keeps
`align-items: start`** — its last child is `position: sticky`, which a
stretched full-height item defeats. Don't "consistency-fix" it. Stretch hides
a mismatch rather than fixing one: a wildly uneven pairing still wants its
*content* equalised.

`--vip-app-max` is redefined to 700px inside the ≥1024px block only so
`InstallPrompt`/`OfflineIndicator` (mounted outside `.vip-app`) keep a
sensible centered width.

### Drill-down plumbing (`vip-dd-*`)

`.vip-only-mobile`/`.vip-only-desktop` gate parallel views the same "one DOM,
switched by CSS" way as the sidebar: the KPI sparkline row, exec heatmap and
source donut exist only at ≥1024px. The one exception is `DrilldownPanel.jsx`
itself — a single element resized by media query (full-screen sheet below
1024px, fixed 600px right-hand panel above), since both show the same
content.

`src/lib/drilldownBuilders.js` holds one pure `build*Panel` per panel kind
(`log`/`ageing`/`attain`/`activities`/`booked`/`sources`/`pipeline`/`winrate`/`forecast`/
`mix`/`loss`/`daySheet`/`followup`/`stageLeads`). Each shapes already-fetched state into
props and makes **no network calls**; none produces a verdict/narrative
field, and `DrilldownPanel` has no section that would render one.
`src/lib/attention.js` is the deliberate exception, owning both Needs
Attention's buckets and their drill-down, since the two are tightly coupled.
**Reuse an existing `build*Panel` before adding a new one** — the KPI row's
"Stale leads" tile and Needs Attention's matching row call the identical
`buildAgeingPanel(staleBucket)`.

Panels navigate as a **stack inside `DrilldownPanel`**, not a swapped prop: a
body pushes deeper via `onDrill(panel)`, "‹ Back" pops one level, ✕ closes
everything, and the stack resets when a different root panel opens.
Sub-panels are **prebuilt eagerly** by their parent builder rather than
constructed on click, which is what keeps `DrilldownPanel` presentational —
no builder imports, no data of its own.

**The pipeline panel's Owner dropdown + Stage chips** (2026-09-19; opened from
"Right now"'s Active Pipeline chip, Pipeline by stage's Details, and the BDM
Dashboard's Open pipeline tile) are the follow-up gap popup's own two filters,
rendered by one shared `OwnerStageFilters` in `DrilldownPanel.jsx` — change one
and you change every popup that carries them (below). **Stage here is the LEAD stage** (Calling…Negotiation, On
hold), not site stage; the owner chose that explicitly. They sit above the
All / Active / On hold toggle and persist across it; a choice the current view
doesn't offer (On hold has no stage to pick) is treated as "All" rather than
cleared. Opt-in via `buildPipelinePanel`'s `showListFilters` — Dashboard passes
`seesOthersData`, BdmDashboard `true` — so a sales exec and a manager's "My"
view get no bar, and concentration mode never does. Two departures from the
"prebuilt eagerly" rule above, both deliberate: the owner × stage × view
combinations are too many to prebuild, so `filters.viewFor()` builds one on
demand (pure, no network); and while a filter is on, the lead list shows every
match (paged) rather than the top 5. The stage bars, the value · count line and
each bar's drill-down all follow the filter; the panel's own header figure, the
Reached stats and Stage-to-stage conversion do not (lifetime funnel — same
precedent as the toggle). **Owner keys are strings** (`String(owner_employee_id)`):
ids are numbers and a `<select>` returns strings, so a numeric key made the
filter silently do nothing until a live run caught it — the unit tests now use
numeric ids for that reason. A facet with a single choice (one owner, one
stage) is hidden **by `OwnerStageFilters` itself, once** — so a coordinator or
manager with a one-exec team sees the chips only, and so does the follow-up gap
popup now (it used to show a one-option dropdown).

**The same two filters are on the Stale Leads popup and all five Needs
Attention popups** (2026-09-19): `buildAgeingPanel`'s sixth argument
`showListFilters`, passed by Dashboard as `seesOthersData` at `onOpenStale` and
through `NeedsAttentionCard`'s `showListFilters` prop. Off by default, so
**Today's own popups (Home, OwnerToday, TeamTodayPanel) are untouched** — the
owner scoped it to the Dashboard. Its `ownerRows` now carry `id`, which the
dropdown keys on. As on the gap popup, the header stats and owner rollup stay
unfiltered; only the row list follows.

**The Activities logged popup** (KPI tile and Activity counts' Details — both
through Dashboard's one `handleOpenActivities`) is its own panel kind,
`activities` (`buildActivitiesPanel` + `ActivitiesBody`), not another `attain`.
Sections: stats (total with change vs the previous period, leads touched, per
active day, busiest day), pace chart, By activity type, By exec, Day by day
(rhythm strip + per-weekday average), Most-worked leads, Latest entries — with
Owner + **Type** chips above. For every role that sees the tile; the owner facet
and By exec vanish for a single-person view (a sales exec, a manager's "My").
Load-bearing choices:
- **It opens instantly from the `activities` array Dashboard holds and fills in
  through injected `loaders`**: `loadPrevious` (previous period, for the ▲/▼
  figures), `loadEntries({ownerId,type})` (latest 30 real entries, filtered
  SERVER-side so a narrow filter still gets its own latest rows) and
  `loadLeadNames(ids)` (only the leads currently in the top-5). Each is scoped
  like `activities` (`inScope` / `snapshotOwnerIds` for a manager). A failed or
  absent loader leaves that section saying so; nothing else waits on it.
- **A breakdown never filters by its own dimension**: By type follows the owner
  filter but not the type one, By exec follows the type filter but not the
  owner one — otherwise picking Calls leaves one bar and picking an exec leaves
  one row. (The pipeline panel's stage bars do follow their own stage filter;
  that shipped first.)
- **The comparison is like-for-like** (`previousRangeFor`, `dateRanges.js`):
  Week/Month/Quarter set the same point of the previous whole period against
  each other (this week Mon–Wed vs last week Mon–Wed; a month capped at the
  previous month's own last day), never the equal window immediately before —
  that would set Mon–Wed against Fri–Sun. 15D/Custom use the equal window before.
  Percentages over 999 read "999%+": against a near-empty previous period
  (the imports started in September) the true figure is arithmetic, not
  information.
- Counts are the **raw tally, revised RFQs included** (same rule as Activity
  counts); days are bucketed with `parseTimestamp`; the weekday rows are an
  **average per such day**, so a month with five Mondays can't make Monday look
  busier. `fetchActivityCounts` now selects `lead_id` too.

**The Orders booked popup** (2026-09-19; the KPI tile "Order value booked" and the
owner heatmap's Order value cell) is its own panel kind, `booked`
(`buildBookedPanel` + `BookedBody`; the pure data is `src/lib/bookedOrders.js`).
It replaced the `attain` view for order value: the pace chart, the Target/Gap
tiles and the Contribution bars are **gone at the owner's choice** ("no target
view here"). Two target things deliberately survive, both borrowed from
`buildOrderValueAttainPanel` so they are defined once: the header's
"of ₹X target" line and, on the heatmap entry, "Cancel this target" (otherwise
the only place an owner can cancel an order-value target would vanish).
Layout: filters (Owner select + **Source, Deal size, Product** chips) → strip
(Booked / Deals closed / Average deal / Biggest deal, each ▲/▼ against the same
point of the previous period via `previousRangeFor`) → **Closed by** (per exec) →
**Where the orders came from** (source, office, product, a "brought in by a
BDM" line) → **Closed deals** (Latest/Biggest, "+N more"). Load-bearing:
- **A deal is a lead's most recent `'won'` row, and period membership is
  EXACTLY `computeOrderValueActuals`'s rule**, so the popup cannot total
  differently from the tile or heatmap cell that opened it — a test pins it.
  **"Who closed" is the lead's current owner**, the attribution every booked
  figure uses, not whoever pressed Won.
- **It opens by REQUEST, not as a built panel.** Dashboard holds `bookedFor`
  (undefined closed · null everyone · an id one exec) and derives the panel in a
  memo, with `breakdownSettled` → `panel.ready`. It joins the won history to
  `breakdownLeads`, the slowest read on the page; a panel built at click time
  froze whatever had arrived — "Lead #1205", no Source filter, execs shown as
  "Unassigned" — and a phone on poor signal hits that constantly. Until the
  leads land it says "Loading the deals…". The heatmap cell only calls
  `onOpenBooked(id)`.
- **`compareExecs` (= `seesOthersData`) gates the Owner filter and "Closed by".**
  It can't be read off `employees`: a sales exec's roster is the whole company,
  and trusting it listed every colleague at ₹0 — which reads as "closed
  nothing" when the exec simply cannot see their work.
- **Breakdowns never filter by their own dimension** (Closed by ignores the
  owner filter, By source the source one), and an exec who closed nothing stays
  in Closed by at the bottom — a finding, not noise.
- **Import dates are tagged, not hidden.** Won rows on imported leads stamped
  exactly `12:00:00` between 1–6 Sep 2026 carry the import day, not the order
  date (8 "wins", ₹1.01 Cr, on Pawan Kumar's sheet — so September reads as one
  exec's month). They still count, because the KPI tile does; the row gets an
  "import date" tag and a footnote says how many. **Whether to exclude them from
  the booked figure is the owner's to decide — don't do it in passing.**
- **Left out on purpose, each because the real data can't support it.**
  *Time to close*: an imported lead's `created_at` is the import day and most app
  leads were entered at the moment they were won (0, 1, 1, 2 days), so it would
  show when someone typed a deal in, not how fast it closed. *Order vs quote*:
  4 of 89 won leads have a `quote_value`. *By area*: 48 distinct values for 89
  deals, many one-off spellings — the office (`office_territory`) answers the
  geographic question. *Product category*: `products.category` is null on every
  won lead, so the Product facet uses the product **name** like Leads by
  product does (TOSTEM 85 / VOX 1 / none 3) and, like every facet, hides itself
  when the period has one choice.
- Deal-size bands are closed edges (₹5L / ₹10L / ₹20L — each holds 16–29 of the
  89 real deals); a won lead with no order value belongs to no band and shows
  "—", never ₹0. Every figure goes through `money()` (rounded): the shared
  `formatCurrencyCompact` prints anything under ₹1L raw, decimals and all.
- `office_territory` was added to `BREAKDOWN_LEAD_COLUMNS` (the BDM Dashboard's
  fetch shares it; the column already existed live). `OwnerStageFilters` gained a
  `more` prop for extra chip facets; `changeVs` moved to `periodChange.js`.

**The New leads by source popup** (2026-10-07; the card's "Details ›") is its own
panel kind, `sources` (`buildSourcePanel` + `SourcesBody`; the pure data is
`src/lib/leadSources.js`). It replaced the generic `mix` view (donut + 5 rows of
count/share/all-time win rate) — `buildMixPanel` is deleted, `mix` stays for the
Area / Site stage / Product cards. For every Dashboard role, scoped like the card.
Sections: filters (Owner + **Source, Office, Status, Product** chips) → strip (New
leads ▲/▼, Top source, Busiest day/week/month, Won so far) → **New leads per
day/week/month** (stacked by source) → **By source** → **What became of them** →
**By exec** → **Office and product** → the **New leads** list (Latest/Biggest).
Load-bearing:
- **Membership is the card's rule**: `created_at` in the range (`parseTimestamp` —
  the column is a naive UTC TIMESTAMP), pool leads out, only the sources the viewer is
  offered (an exec sees Scanning/Walk-in, so their own Lixil/referral leads are NOT
  counted — verified on the test exec's 3 + 2 August leads: card 2, popup 2). A test
  pins it. The previous period is the same rule over the previous range, read from
  the same `breakdownLeads` — no fetch of its own.
- **It opens by REQUEST** (`sourcesOpen`, derived in a memo with
  `breakdownSettled` → `panel.ready`), like Orders booked: the card knows the count
  at once, but names/owners/stages come from `breakdownLeads`, the slowest read on
  the page. Until then it says "Loading the new leads…".
- **A source (chip, By source row, What-became-of-them row) filters the whole popup
  in place; pressing it again clears it** (owner's choice over a deeper panel or a
  jump to All Leads). So do the exec / office / product rows. **A breakdown never
  filters by its own dimension** (By source ignores source, By exec owner, What
  became of them both source and status). Keys are strings (`String(ownerId)`).
- **Status = where a lead stands NOW**, five buckets that partition every lead
  (`leadStatus`): Won, Lost, On hold, **Quoted** (open + `quote_sent`, or at Quote
  Submission/Negotiation), Open. On hold is its own bucket (paused, not closed) — the
  owner's Open/Quoted/Won/Lost list gained it. "What became of them" is the cohort
  that arrived in the period; **"Won so far" carries no ▲/▼** (an older cohort has
  simply had longer to convert) and the old **all-time win rate (won ÷ every lead of
  that source) stays beside each source** as the steadier figure.
- **Import-dated leads are counted, tagged, and can be left out.** 843 of the 964
  imported leads carry the sheet's own date (stamped `00:00:00`); the other **121**
  carry the import moment (2–3 Sep, 18 Sep) and would draw two giant spikes that say
  when a file was loaded. `hasImportDate` = `legacy-` provenance + a non-midnight
  stamp. They count (the card does), get an "import date" tag, a footnote says how
  many — **in the comparison period too**, since "▼ 82% vs last month" against a
  month holding an import is arithmetic — and a **"Leave them out" switch** drops
  them from every figure, the chart and the previous period alike. **Whether to
  exclude them from the figure itself is still the owner's to decide.**
- **The chart is HTML, not SVG**: each column is a `<button>` (the whole column is
  the tap target; a tapped bar prints its mix and import count in the readout line),
  its stack a PERCENTAGE of the track (no pixel figure in JS), segments sized by
  `flex-grow` = count with a 1px gap, no axis or gridlines (the peak is printed). A
  day per bar to 31 days, a week to ~6 months, a month beyond. Measured: equal counts
  → equal heights, 5/7 of the peak → 5/7 of the track, nothing clipped, no sideways scroll.
- **Source colours are tokens, by SOURCE** (`--vip-src-1…5`, section 48, with dark
  values), the first five slots of the validated data-viz palette. The old
  teal/slate/purple/olive/grey set failed the colour-blind check (adjacent pairs under
  ΔE 8). Three light steps are under 3:1 on the surface, so a colour is only ever beside
  a visible label and count. The card's donut uses the same `sourceColor()` — it used
  to colour by position in the role's list, so an exec's Walk-in was a different
  colour from the owner's. Status colours reuse the existing won/lost/warn/navy/neutral
  tokens.
- A lead with several products counts under each (footnote says so, shares add up to
  more than 100%); an unquoted lead's value is `—`, never ₹0, and sorts last under
  Biggest. A facet with a single choice hides itself; an exec with no new leads stays on
  By exec at the bottom.

**The Today tiles' popup** (2026-10-07; "New leads created" and "Deals won" in the
day KPI strip) is its own panel kind, `dayTile` (`buildDayTilePanel` in
`dayReview.js` + `DayTileBody`). The strip is `buildDayKpis`'s, so **one change
covers every surface that draws it**: the owner's Today, the coordinator's Today
and the manager's "My team" tab (`TeamTodayPanel`), and Dashboard's Today range
for every role that has one (an exec's is a one-person view). Each caller passes
`buildDayKpis` a 4th argument, `onOpenTile(key)`; without it every tile stays
static — which is why Home's own "Done today" strip (a different tile set) and
the BDM screens are untouched, and why "Activities logged" / "Follow-ups" stay
static (owner's choice, 2026-10-07). It follows the day on screen. Sections:
four figures → **Created by / Closed by** (per person, busiest first; people with
nothing named in one line) → the list (latest first, "+N more"). Load-bearing:
- **A popup cannot total differently from its tile.** Both read `countedNewLeads`
  / `wonRowsOf`; `dayReview.test.js` pins count, value and the "quoted" line.
  **`countedNewLeads` is the leads created by someone ON THE ROSTER** — the count
  was always that, but the tile's "₹X quoted" sub-line used to sum every lead
  created that day, including ones a coordinator entered for a rep or a BDM
  brought in (creator off the roster, in no one's column). It now sums the
  counted set, so a figure can differ from before on such a day. Not a change of
  what is counted.
- **New leads are credited to who CREATED them** (the Day Review rule, so a later
  reassignment doesn't move them); **deals to the lead's current owner**, the
  attribution every booked figure uses. A deal whose owner isn't on the roster
  is filed under "Someone else". One row per `stage_history` 'won' row, as the
  tile counts them; a deal with no order value or quote shows "—", counts as ₹0
  in the total and is left out of the average.
- **Figures are drawn by the body (`panel.figures`), never as the panel's own
  `stats`.** A root-level `.vip-dd-stats` is a flex child of the fixed-height
  panel with `overflow: hidden`, so a long list below shrinks it to ~1px —
  seen live on this popup at 13 rows, and **already true of the Lead data
  completeness popup**. There are exactly 4 figures because the grid is 2
  columns on a phone and 4 on desktop; 3 leaves a hole at both.
- The eyebrow names the viewer's scope — "Your team" on the team screens even
  when a coordinator's team is one exec, the person's own name on a one-person
  view — and "Today" or the weekday and date.
- A tile reading 0 is a button too: the popup says "No leads created yet today."
  rather than draw an empty frame.

**The Office filter on popups** (2026-10-08; `src/lib/officeScope.js`,
`useOfficeDirectory`, `DrilldownPanel`'s `OfficeFilter`). Every popup built from
leads carries Office chips (All · Ludhiana · Amritsar · Jalandhar · Patiala ·
Others · Not set) above its stat tiles, on every screen that opens one — the
Sales Dashboard for all four roles, the BDM Dashboard, and the Today screens'
Needs Attention / Stale / Today-tile popups. **Picking an office rebuilds the
WHOLE popup** (header, tiles, charts, breakdowns, lists, every deeper level),
not just its list (owner's choice). Load-bearing:
- **One mechanism, no screen touched.** A builder is exported through
  `officeAware(build, { leadIds, narrow })`, which leaves `panel.office =
  { leadIds, rebuild(scope), hidesTargets }`. `DrilldownPanel` draws the chips,
  and on a pick runs `rebuild` — the SAME builder over inputs cut down to that
  office — so a screen opening a popup (`setPanel(buildX(…))`) is unchanged.
  The adapters live beside each builder (`drilldownBuilders.js`, plus
  `attention.js`'s `buildAgeingPanel` and `dayReview.js`'s `buildDayTilePanel`).
  **A new filterable popup = wrap its builder; a new lead-bearing input = add it
  to that builder's `narrow`.** `officeScope.test.js` pins each popup against
  the one built from that office's rows alone.
- **The office of a row comes from a directory, not from the row.** Stage
  history, activities, loss rows and RPC detail rows know their lead's id and
  nothing else, so `fetchLeadOffices()` (`id, office_territory`, two columns,
  `['office','directory']`) is read **only while a filterable popup is open** —
  a Today screen pays nothing until then — and remembered like any other read.
  A lead the directory has never seen counts as "Not set"; a row with **no lead**
  (an Office Day, an architect meeting) belongs to no office and is dropped the
  moment one is chosen, never filed under "Not set".
- **Chips are offered from the UNFILTERED popup's own leads** (the period's
  deals for Orders booked, the open leads for pipeline, the day's created/won
  leads for a Today tile) so an office with nothing in it is not a chip, and
  picking one never shrinks the row. One choice hides the row (an exec with one
  office), unless an office is already picked.
- **The pick belongs to one popup**, keyed on `kind|eyebrow|title`, not on the
  panel object — a screen refreshing its data rebuilds the same popup and must
  not drop the office chosen; a different popup opens at "All". A deeper panel
  (a stage's lead list) is rebuilt with its parent, and the chips are drawn on
  the root only.
- **Targets don't survive an office** (`hidesTargets`). A target is set per
  person across every office, so "12 of 40" for one office would compare a slice
  with a whole: Orders booked, Activities logged, the activity-log cell popups
  and Scanning leads attainment pass `targets: []` (and the log popup a no-desk
  `rfqCounting`) while an office is chosen, and the popup says so under the chips.
- **The Activities logged popup's "Latest entries" are filtered in the QUERY**
  (`fetchActivityEntries({ office })`: the lead embed becomes `leads!inner` only
  while it is on, like All Leads' Site stage — a plain embed with a filter keeps
  the activity and nulls the lead). The previous period is cut by lead like the
  rest. `fetchActivityLogForExec` now selects `lead_id` for the same reason.
- **Workload re-derives its rows from the leads** (`workloadRowsFromLeads`:
  open = not won/lost, on hold included, valued at `quote_value` — the SQL
  function's own definition), because `leads_workload_by_owner()` returns
  already-grouped owner rows with no lead to place. Dashboard passes
  `breakdownLeads` as the third argument; a caller that doesn't gets no chips.
- **Overrides go through the builder, not over its result.** BdmDashboard used
  to spread `{ ...buildFollowupGapPanel(…), queueActions: false }`; a rebuild
  would have lost it, so that is now a builder option. Do the same for any
  per-screen tweak to a wrapped builder.
- **Left out on purpose**: the heatmap's Overall popup (`buildOverallAttainPanel`
  — a blended attainment against per-person targets), Architects to meet
  (architects, not leads), the Day sheet (one person's day, with Reschedule
  buttons that mutate state a rebuild would not see), Home's follow-up reminder
  lists (editable work lists), and the New leads by source and RFQ popups, which
  already carry their own Office chips.
- **Verified 2026-10-08** as the owner at 375/590px and 1280px (Pipeline, On-hold,
  Stale, Data completeness, Follow-up gap, Workload, Concentration, the five Needs
  Attention rows, Orders booked, Activities logged, Win rate, Forecast, area/site
  stage/product, Why we lose, a heatmap call cell, New leads created) against an
  independent query of `leads` — Ludhiana read 388 open leads, ₹20.28 Cr, 320
  active, a top-32 at 83% and Vishal Kumar's 140, all matching — and as the test
  coordinator, exec and manager (My team). **Not driven: the BDM** (no session on
  its port), nor a real phone.

**The business development manager's popups** (2026-10-08; `src/lib/bdmPopups.js`,
`RecordsBody` in `DrilldownPanel.jsx`). Every figure on the owner's Architect
Network BDM card opens the list behind it: the three **target rows** (Architect
meetings, Joineries received, Leads generated) and the tiles **Open pipeline,
Waiting in pool, Handed over, Won, Win rate**. The same three target rows on the
BDM's own Dashboard (`BdmTargetsCard`'s `onOpenMetric`) open the same popups.
A tile is a button once its own source has loaded (`ready`), with a `›` when
there is something behind it; a target row is a button through `TargetRow`'s
`onOpen` (a real `<button>` of spans, so its markup stays valid). Load-bearing:
- **A popup is the list its figure counts**, so they can't disagree: targets
  reduce through `computeBdmTargetActuals`' own rule (`inRange`, the frozen BDM
  tag, `joinery_received`), Won/Win rate through `buildClosedRows` →
  `summariseClosedRows` (the Closed card's rows), Handed over through
  `buildHandedOverRows`. `bdmPopups.test.js` pins each against that rule.
  Nothing is fetched except below.
- **Won and Win rate open ONE popup** (owner's choice) — won and lost leads for
  the period with the win rate worked out; `focus` only decides which figure
  heads it. `buildClosedRows` says "You" for a lead the BDM worked themselves,
  right on their own Dashboard and wrong on the owner's, so the owner's call
  passes `selfLabel` (the BDM's name).
- **Open pipeline reuses the pipeline popup** (stage bars, biggest leads, Owner /
  Stage / Office filters) over that BDM's leads, pool leads labelled "Awaiting
  assignment" (`labelPoolOwnerLeads`, now shared from `poolLeads.js` with
  BdmDashboard). Its lifetime-funnel figures need stage history, and an owner's
  `fetchStageHistoryForFunnel` would download the whole company's, so
  `fetchBdmStageHistory(bdmId)` pushes the tag filter into the query
  (`leads!inner` + `.eq('leads.bdm_employee_id')`). This is the only fetch.
- **Office chips** (see above) are on every lead-based one — pool, handed over,
  closed, joineries, leads generated — wrapped in `officeAware`; the
  architect-meetings popup is about architects, not leads, and has none. The two
  target popups drop their target while an office is chosen, as every popup
  that compares against one does.
- **Figures use the tone tokens** (`TONE_INK` / `TONE_BAD_INK` / `TONE_WON`),
  never a hex: the first version used `#101617` and printed near-black on the dark
  surface (caught only because the popup was looked at in dark mode).
- **Not driven against live data** — see Verified below.
- **Verified 2026-10-08** with the real components over a stubbed Supabase client
  (a throwaway harness, deleted) at phone width, desktop width, dark and light:
  every popup's figures, sections and rows, the chips, no horizontal overflow, the
  tile grid (3×2 at desktop, 2×3 on a phone) and the target rows. **Not run as a
  signed-in owner or BDM** — neither session was available — so the real rows
  behind it, and the Open pipeline fetch, are untested live.

### Colour tokens

**Never redeclare a hex constant locally.** Shared tone tokens
(`--vip-status-warn`/`-good-soft`/`-warn-soft`/`-bad-soft`/`-neutral`/
`-neutral-soft`/`-mid`, with `--vip-teal`/`--vip-lost` doubling as good/bad
foreground) live in `vipsar-theme.css` and are exported from
`statusColors.js` as `TONE_GOOD`/`TONE_WARN`/`TONE_BAD`/etc. That is the one
place a health/status pill or deal-stat colour comes from. `LeadDetail.jsx`
and `DrilldownPanel.jsx` were converted; **`EmployeeProfile.jsx` and
`MyTeam.jsx` still carry the old pattern** (locally redeclared, and formerly
mutually disagreeing, traffic-light constants) — a known follow-up.

**A drill-down stat strip's `color` is a token, never a hex** — `TONE_INK`,
`TONE_BODY`, `TONE_BAD_INK`, `TONE_WON`, `TONE_GOOD` or `TONE_OLIVE`
(`statusColors.js`; identical to the old hex in light mode). Near-black ink
measured 1.19:1 on the dark surface. `TONE_BAD_INK`, not `TONE_BAD`, for these
16px figures: `--vip-lost` is 4.2:1 in dark, `--vip-status-bad-ink` 5.7:1.
**Known gap, left on purpose:** other literal hex remains in
`drilldownBuilders.js` (conversion rows, owner-rollup bars, `probColor` — pinned
by a test — `CATEGORY_PALETTE`, `convColor`) and in `attention.js` (bucket tile
colours, owner-rollup bars); none is a stat strip.

### Dark mode (`src/lib/theme.js`, section 22)

A `@media (prefers-color-scheme: dark)` block plus a `:root[data-theme]`
override — possible only because the theme is fully tokenized, so nearly
everything repaints for free. Two ways in: system preference, and a
Light/Dark/System control in Profile's Appearance card (`system` removes the
attribute and falls back to the media query).

The dark block's selector is `:root:not([data-theme="light"])` *inside* the
media query. That guard is what lets one token list serve both "system dark,
no override" and "system dark, user picked dark" without a third block —
forcing light only needs to *suppress* the media query, not redeclare the
file's own light defaults.

`index.html` has a tiny inline script, before any CSS/JS, that reads the same
`vip-theme` localStorage key and sets the attribute pre-paint so a stored
choice never flashes. **Keep it in sync with `theme.js` if that key changes.**

The choice also follows the account, via the `employee_preferences` table —
deliberately a new table rather than a column on `employees`, whose UPDATE
policy is owner-only with no self-update exception, so a column there would
let only the owner save their own theme. `fetchAccountTheme`/
`saveAccountTheme` layer over the localStorage functions rather than
replacing them: `AuthContext` applies the account value best-effort after
login, and a failed save shows an inline warning while the local choice still
applies, so a network hiccup never blocks the control.

The 11 `.vip-chip-<stage>` pairs got hand-picked dark equivalents (they were
never tokens — nothing else reuses a single stage's colour).
`--vip-shell-*`/`--vip-on-shell-*`/`--vip-amber` are deliberately untouched.
**Known gap:** `DashboardHeatmap.jsx`'s attainment-tier colours and the
activity-mix sparkline/rhythm tints never went through a token and aren't
re-tuned for dark — legible, but not deliberate.

### Login and loading screens (sections 13 + 29 + 33, 2026-12)

Redesigned on the Claude Design canvas "VIPSAR CRM – Loading screen"
(direction A plus the Login artboard), the first step of moving the app onto
the real VIPSAR brand. The owner's logo (`VIPSAR_LOGO.pdf`, a raster) was
traced to `public/vipsar-wordmark.svg` (ink) and
`public/vipsar-wordmark-light.svg` (for the dark shell); the earlier "V" mark
was invented and is no longer used on these screens. Its strokes are thin:
below ~200px wide use a heavier cut (the canvas has one), not the original.

- **Three copies of one layout must stay in step:** `index.html`'s inline
  first-paint splash, `LoadingScreen.jsx` + section 29, and the 40svh brand
  block in section 13.
- **The wordmark never jumps between them.** `--vip-login-lift` (30svh at both
  widths) is how far above screen centre the login wordmark sits; the login
  page rises from centre by it and the after-login loading screen slides back
  down by it. Change the brand block's height and change it too.
- **Desktop has no card** (section 33): the whole window is the shell, as on a
  phone, with the form in a 380px column. `.vip-login-page` is `display: block`
  there and `display: contents` on a phone. **Section 16's centred card (220px
  brand band) and section 29's 135px desktop lift are still in the stylesheet,
  overridden by section 33** — editing them changes nothing on screen.
  Input borders use `--vip-shell-field-line` (3:1, for sunlight).
- **`LoadingScreen` stages:** `session` (AuthContext `loading`; Try again =
  reload) and `profile` (employee lookup; Try again = `retryEmployee`, plus
  Sign out). After 8s it swaps the status line for a "taking longer than
  usual" panel.
- **The splash outlasts the loading** (owner's ruling, 2026-12: they like the
  animation). `src/lib/splashTiming.js`: the bar always completes one 1.4s
  pass; the app opens then if the first screen's numbers are in (saved ones
  count), otherwise at the end of a second pass (2.8s) with the rest filling
  in. An account that loads later than that opens at once. The app is mounted
  UNDER the splash (`inert`), so its queries start meanwhile — no extra
  requests, no prefetch of other screens (declined: 25P02 risk). Applies on a
  fresh page load and after login, never between screens. `window.__vipSplashAt`
  (index.html) is the clock start and keeps the bar in phase. The splash and
  the app are siblings in a fragment in ProtectedRoute so the splash stays one
  element; the 450ms fade is `SPLASH_FADE_MS` ↔ `.vip-loading-leaving`.
- **Colours and type are brand v2.** The accents (`--vip-shell-accent`
  `#4a6cd0`, `--vip-shell-action` `#3b5fc4`, `--vip-shell-error`,
  `--vip-shell-field-line`) are at the top of section 29; the charcoal shell
  (`#1d1c1a`) and Figtree are in section 33. Change them there, not per rule.
  Neither goes through `useBrandV2Page` (see Brand v2 rollout).
  `index.html`'s splash and `vite.config.js`'s PWA theme/background colour
  repeat `#1d1c1a`.
- No placeholder text in the login fields — the company doesn't use a
  `vipsar.in` address, so the old `you@vipsar.in` hint was wrong.

### Brand v2 rollout — one screen at a time (sections 30 + 31, 2026-12)

The owner approved a new brand on the Claude Design canvas (brand board +
per-screen boards): warm charcoal `#1d1c1a` / stone `#f5f2ec`, Warm
Architect Blue `#2a4a9e` (tint `#e6ebf6`), **Figtree** (self-hosted in
`public/fonts/figtree-*.woff2`, latin-ext carries ₹), 12px corners on cards
and buttons, 8px on tags, soft shadows instead of outlines (dark mode: a
lighter card with a faint edge instead). Chart order: blue `#2f5bc4`, amber
`#c47510`, teal `#1c9a8a`, terracotta `#c9553d`, plum `#8a5cc2`, olive
`#5f9230` (dark steps on the Details board).

**Rolled out screen by screen, each going live when done** (owner's call).
Process per screen: design phone + desktop on the canvas → owner approves →
build only that screen. A redesigned screen calls `useBrandV2Page()`
(`src/hooks/useBrandV2Page.js`), which puts `vip-v2` on `<html>` while it is
mounted; section 30 redefines the `--vip-*` tokens under `:root.vip-v2`
(light + both dark paths). Screens not yet redesigned keep the old look.
When all are done, fold section 30's tokens into sections 1/22 and delete
the hook.

* **Screen 1 — Today (sales exec), `Home.jsx`:** target + Done-today tiles
  in one block (`.vip-t2-hero`); the target bar is **rust `#a8402a` until
  100%, then green** — fixed shade, owner's choice, deliberately insistent.
  Reminders use `FollowUpList quickActions`: **Call** (when a number exists)
  and **Log & close** on the row, `···` opens the row for Just mark done /
  Reschedule / Cancel / History — keeps FOLLOWUPS.md Rule 4.4 (owner
  confirmed; don't add a one-tap Done). Stale leads + Closing next (rarely
  used, per owner) live under "Also worth a look" as two expandable rows.
  `ManagerToday`'s embedded "My day" gets the new layout but not the v2
  palette (no `useBrandV2Page` when `embedded`) until the manager screen's
  own turn.
* **Screen 2 — Today (owner), `OwnerToday.jsx`, section 32 (`.vip-o2`):**
  desktop-first, "who's doing what today" leads: BDM pool (only when leads
  wait) → one hero card (headcount, "N of M have logged something today",
  the 4 team tiles) → the full team table → Needs attention (the 2 buckets,
  "Whole company") and Your reminders side by side. The table is the shared
  `DayReviewCard`, restyled only under `.vip-o2`: group headings centred over
  their columns, a thin line at each group start running from the headings
  to Team total, busiest first. **No "quiet exec" flag/tag** (owner's
  choice) — the sort already sinks an empty row. Reminders use
  `quickActions` like screen 1 (the owner has no Log here, so a row without a
  number shows Mark done).
* **Loading + login screens (section 33, unscoped):** same layout, wordmark
  and motion as before; the shell is warm charcoal `#1d1c1a` with Figtree,
  the loading bar and focus rings `#4a6cd0`, the Log in button `#3b5fc4`
  (the Details board's dark-mode button blue). Not done through
  `useBrandV2Page` — they show before/over pages that add and remove that
  class. `index.html`'s first-paint copy and `vite.config.js`'s PWA
  theme/background colour carry the same `#1d1c1a`; keep all three in step.
  **Desktop login has no card** (owner: "the box makes the page look like a
  newbie made it"; option A on the canvas): full-window charcoal like the
  phone, form a 380px column, `--vip-login-lift` back to 30svh at desktop.
  **Desktop rail logo** (option A2 on the canvas): `RailWordmark.jsx` draws
  the wordmark as one path per letter; closed rail shows only the V, and on
  hover I-P-S-A-R unfold from behind it (CSS in section 31). The old typed
  "V" tile (`.vip-sidebar-mark` / `.vip-sidebar-word`) is gone.
* **Screen 3 — Today (sales manager), `ManagerToday.jsx`, section 34
  (`.vip-m2`):** the two tabs stay (My day default, not remembered). My day is the embedded Home
  (screen 1); My team is `TeamTodayPanel` in the owner Today's look, so the
  page wrapper takes `.vip-t2 .vip-o2` on that tab. **The coordinator's Today
  is the same panel and got the same look at the same time** (owner's
  choice). ManagerToday calls `useBrandV2Page()` itself; the embedded Home
  does not.
* **Screen 4 — Today (BDM), `BdmToday.jsx`, section 35 (`.vip-b2`):** one
  notices card at the top holds the lead-updates line and the
  "waiting for the owner to assign" line (side by side on desktop, stacked
  on phone; hidden when both are empty). To get the updates line into that
  card, `TodayGreetingHeader` takes `hideBdmUpdates` and BdmToday mounts
  `BdmUpdatesLine` itself. Then Done today (4 tiles), and two columns:
  Follow-ups due left; Architects to meet (list still uses the 14-day
  rule, the day count turns red at 30+ days, no initials) and Today's
  activity right. BdmToday calls `useBrandV2Page()`.
* **Screen 5 — Today (estimation exec), `EstimationToday.jsx` /
  `EstimationQueues.jsx`, section 37 (`.vip-e2`):** option A2. Desktop:
  month card on top, then "Waiting for estimation" and "With Lixil" as two
  cards side by side, each with "N late · oldest first" in its head. Phone
  (< 1024px): a switch ("Waiting for you" / "With Lixil", with counts) shows
  one list at a time, and the month card moves to the bottom. Buttons
  renamed: "Mark raised with Lixil" and "Record quote" (the quote form now
  has a "Record Lixil's quote" title). Waiting is words only: grey, nearly
  late in bold ink, late in rust with " · late"; the stage shows as plain
  text. **`RfqQueueRow` markup is shared** with TechnicalQueueCard and
  RfqDesk: its new classes (`vip-rfq-qrow-stage`, `-scope`, `-from`,
  `vip-rfq-wait-n`, `vip-rfq-wait-lateword`) are harmless there because the
  new look is scoped under `.vip-e2`, and the late word is hidden outside it.
  EstimationToday calls `useBrandV2Page()`.
  **The production exec's Today got the same rows at the same time**
  (`ProductionToday.jsx`, `TechnicalQueueCard.jsx`, wrapper `.vip-e2 .vip-p2`):
  one queue, so from 1024px it takes the left and the month card sits on the
  right (300px, tiles stacked); phone: queue first, month card last. Approve's
  two-tap confirm is solid teal with a quiet Cancel. "Sent back later" turns
  rust above 0 (owner's pick; was amber). The head note ("N late · oldest
  first") is `queueHeadNote` in rfqDesk.js, shared by both screens.
* **Screen 6 — Lead detail, `LeadDetail.jsx`, section 38 (`.vip-l2`):**
  canvas boards "0A · same cards, finished" (desktop) and "phone P1 · tabs".
  **Header** (`pageHead`, above both columns): desktop shows avatar, name,
  subtitle, tags (stage, then status only when it isn't plain "Open lead",
  then health) and the value on the right; phone shows name, then one strip
  with Stage / Value / Owner. The value is **Deal value** until the lead is
  won with an order value, then **Order value** with "won {date} · quoted
  ₹x". `OrderValueEdit` (owner, won) moved under it from the old Deal value
  tile, which is gone — Deal progress has three tiles now (Probability,
  Close date, Last touch). **A won lead (any, every role) has no Deal progress
  card at all** (owner, 2026-12-21 — the header's date is what's left), and on a
  computer **Products in scope is a small box at the top of the right column**
  (`productsInRail`, one tile per product, theme section 57). Phones, open and
  lost leads, and a page with no right column keep the list in the main column. **Quotes & orders card removed**: the sent date
  was already on the RFQ card ("Sent to client {date}"), the order value is in
  the header. Products in scope says "split of the {R1} quote" when the desk
  has a quote. **Rail** is one People card (deal owner, client, on-site
  contacts, Site / Source / Created) and one **Details** card: the four
  sections as summaries with **Edit at every width** — Edit opens the form in
  `.vip-dd-panel` (side panel at desktop, full screen on a phone), inside the
  `editsLocked` fieldset. **Phone tabs** (Overview / Quote / Activity /
  Details; "History" for the RFQ desk; no Details tab for a read-only
  viewer, who has no rail): every section carries `data-l2tab` and section
  38 hides the others below 1024px; the tab bar is sticky under the app
  header. Overview adds a short "Latest" card (`LeadActivityTimeline`'s
  `limit` + `onShowAll`). **Phone action row replaces the sticky bar and
  its ⇄**: Call · WhatsApp · Log · More, each by the same flags as before
  (Call/WhatsApp unless RFQ desk, Log = `canLogActivityHere`, More =
  `canQuickAct`, opening the same `LeadQuickActions` sheet). **WhatsApp is
  new and phone-only** (owner, 2026-12-05): `src/lib/whatsapp.js` turns the
  client's mobile into a `wa.me` link (adds 91 to a 10-digit number); it opens
  a chat and logs nothing, and shows disabled when the number won't parse.
  The More sheet now renders in the read-only branch too — a manager on a
  team lead had a ⇄ button with no sheet behind it. LeadDetail calls
  `useBrandV2Page()`.
  **The cards inside, as drawn (second pass, 2026-12-05 — the first pass
  only restyled them and the owner caught it):** *RFQ card* — each row is a
  title ("RFQ R1 · quote in from Lixil", amount on the right), one detail
  line (quote: Lixil ref · windows · quote in · sent / not sent; open: raised
  by · windows · products · waiting), a step track of the **real steps**
  (owner's call: Raised · Technical check · Estimation · With Lixil · Quote
  in; a price revision is Started · Estimation · With Lixil · Quote in; each
  step dated by when the RFQ arrived there, "Tech check" on a phone), and
  "Mark quote sent" (tint button) + "Start a price revision" (link). Sent
  back = a rust box with the note, withdrawn = a grey line, no track; older
  quotes and replaced RFQs get no track either (`rfqTrack`, tested). Desk
  actions and Withdraw unchanged. *History* — `LeadFeedRow.jsx` draws every
  row (round icon, title, when on the right, note under); `buildFeedEntries`
  merges activities, stage changes, owner changes and remarks newest first.
  Desktop: a **Remarks** card with the "Add a remark…" box on top and a
  **Timeline** card (5 rows, "Show all N"); phone: **Latest** (2, remarks
  included) on Overview and one **Activity feed** on the Activity tab (box,
  filters All · Calls & visits · Remarks · Stage — owner changes only under
  All). Remarks are read once by `useLeadRemarks` and shared. *Products* —
  name and value only (owner's call: there's no per-product count; the
  windows are on the RFQ). *Follow-ups* — count badge, "+ Set follow-up"
  (desktop), flat rows, the due date as the chip ("Open" hidden, Today /
  Missed kept). *Deal progress* — every stage named under its segment on
  desktop, equal widths; a phone shows "{stage} · since {date}" on one line.
  *Desktop buttons* carry icons (LeadQuickActions' too, and in the sheet).
  *People* — a row each with a round icon: owner ("Reassign" beside them
  when `canReassign`), client (call button), on site, site (stage · source ·
  created). Reassign / "+ Set follow-up" open the quick-actions panel through
  `LeadQuickActions`' `openRequest` (desktop: the row's panel, scrolled to;
  phone: the More sheet), cleared once handled. The row's own "Reassign
  owner" is hidden at desktop only where the rail shows
  (`.vip-l2-actions-noreassign`, canEdit) — a manager's team lead has no
  rail and keeps it. The owner-history list under the owner is gone (the
  Timeline has those rows).
* **Screen 7 — Log activity, `ActivityLog.jsx`, section 39 (`.vip-la`):**
  canvas boards "Log activity · phone 1 / 2" and "Log activity · desktop".
  **The lead comes first**: a "Logging on" card with Change (from a lead's
  Log, or once picked) or a "Which lead?" search (from +). Architect Meeting
  puts the architect card / picker in that place; a BDM's Call shows the
  "A lead / An architect" switch there until one is picked; Office Day has
  no box ("Office day isn't on a lead…" line under the tiles). Then the 8
  types as **icon tiles** (`LogActivityIcons.jsx`, 4 across, sentence-case
  labels; desktop 2 rows of 4, icon beside the label), then **one card**
  holding the type's facts → Notes → hairline → Next follow-up. "Logs as …"
  hints sit in a soft box (`.vip-la-say`). The Log button **names the type**
  ("Log site visit", "Log RFQ"; "Log it" greyed before a type is picked) and
  is pinned at the bottom on a phone; on desktop it closes the card,
  right-aligned. **Desktop is form + a 360px column about the lead**
  (`LogActivityLeadPanel.jsx`, reading the same `['lead', id]` query as Lead
  Detail): stage track, Value / Close / Last touch, open follow-ups, the
  latest 3 feed rows (`LeadFeedRow`), "Open the lead". Other states: no lead
  picked, Office Day, and an architect anchor (not drawn — same note card).
  Pairs share a row on desktop only (Site stage + Accompanied by; follow-up
  date 220px + its note). **Success** is a card: check circle, "<Type>
  logged", "on <lead> · today, <time>", fact rows, then "Back to the lead"
  (tint) and "Log another" (stone); status lines (stage moved, desk,
  withdrawn, reminder closed, warnings) sit under the facts. After a log the
  lead query is invalidated so the column refetches, and the new row is
  tinted (`.vip-la-fresh`). Helpers in `src/lib/logActivityPanel.js`
  (tested). **`rememberedLead`**: switching type restores the lead the rep
  last picked (it used to snap back to the `?lead=` one after a Change).
  Inputs stay 16px on a phone (iOS zoom), 14px on desktop as drawn. The
  phone has no bottom nav on this route (drilled, as before) — the board
  drew one; the Log bar sits at the very bottom instead.
* **Screen 8 — New lead, `LeadQuickCapture.jsx` / `BdmNew.jsx` /
  `NewArchitectForm.jsx`, section 40 (`.vip-nl`):** canvas boards "New lead ·
  phone 1 / 2" and "New lead · desktop". Title "New lead" (22px) + "Required
  fields are marked *"; a BDM's "+ New" draws "New" and a Lead / Architect
  switch instead (`LeadQuickCapture` takes `embedded`, so it skips its own
  title there). **Two cards**: the first holds the two choices that decide the
  rest — Where from and Office territory — as **plain wrapping buttons**
  (`.vip-nl-opt`, picked = tint), the second holds what the source asks for in
  the same order as before (coordinator's Call notes first on Lixil; Site
  nickname + Site stage share a row on desktop only). A coordinator's "Who is
  this for?" is its own card above. The picked client / referrer / other / firm
  shows as a filled card with Change **and the field's label above it**
  (`PartySearchOrCreate`'s new `labelWhenSelected`); matches are a white list.
  Save is pinned at the bottom on a phone (greyed until valid, label never
  changes; a BDM's two buttons "Work it myself" / "Send to owner" split the bar)
  and on desktop closes the details card, right-aligned under a hairline.
  **Desktop is ONE centred 640px column** — no lead exists yet to show beside
  it. The duplicate-check note is rendered twice (under the card on a phone,
  inside it on desktop). **Success** is a card: check circle, "Lead captured" /
  "Lead sent to the owner" / "Lead captured — it's yours to work", "<client> ·
  today, <time>", fact rows (Lead ID in blue), the BDM pool note, then "Open the
  lead" (tint) + "Add another" (stone). The Architect side's success uses the
  same card with one button, "Add another architect"; its "already in the CRM"
  box is the rust-tinted `.vip-arch-exists`. Inputs stay 16px on a phone, 14px
  on desktop. No bottom nav (drilled route). Not changed: every rule in the
  LeadQuickCapture section below (what each source asks, what is required, what
  is written).
* **Screen 9 — Search, `Search.jsx`, section 41 (`.vip-sr`):** canvas boards
  "Search · phone 1 / 2" and "Search · desktop". In-page title "Search / Leads,
  parties, sites" (also in the top bar, as on screens 7 and 8), a white box with
  a clear (x), then three lists as cards: **Leads · N** (initials avatar, title +
  BDM tag, "site · owner", a tint stage pill — one colour for every stage, no
  more per-stage chips), **Parties** (avatar, name + Yours / With tag,
  "Type · mobile", owner names muted on the right) and **Sites · N** (pin
  avatar). **Phone** stacks them and four scope chips (All · Leads · Parties ·
  Sites) narrow to one; the chips carry counts only once every list has
  answered; an empty list is left out of 'All' (`.vip-sr-none-all`). The
  `scope` key replaced the old `mobileTab` in the persisted filters. **Desktop**
  is three columns side by side, no chips; nothing typed shows a hint card in
  the Leads and Sites columns, and nothing found is one card across. The
  **type chips are always showing** under the Parties heading (no Filters
  button) and are capitalised ("Architect firm", "PMC") from a local
  `PARTY_TYPES` list. Lead rows now carry the owner (`searchAll` selects
  `owner_employee_id, employees!owner_employee_id(name)`). The phone keeps its
  bottom nav with no tab lit. Inputs 16px on a phone, 14px on desktop. Not
  changed: what each role sees, the BDM pool rule, architects opening their
  profile (not for the RFQ desk), the 50-party cap and its note.
* **Screen 10 — All leads, `LeadsListCard.jsx` (the Leads tab of Dashboard,
  `/dashboard?tab=leads`), section 42 (`.vip-ll`):** canvas boards "All leads ·
  phone 1 / 2" and "All leads · desktop". Title "All leads" (owner), "Team
  leads" (coordinator, manager on team) or "My leads" (exec, BDM, manager on
  mine); Excel sits top right. `Dashboard.jsx` turns the v2 look on only while
  `?tab=leads` (`useBrandV2Page(tabParam === 'leads')`), and the page is 1320px
  wide on that tab only (`.vip-wide-leads`). **Phone:** a search box, a chips row
  (Stage + Owner; exec and BDM get Source as the second chip) and a "More
  filters" sheet (every facet incl. Product, "Show N leads" just closes it;
  filters apply live). Rows are two lines, no avatar: name (+ "AB" BDM tag,
  Imported tag) and a per-stage chip; then "site · owner" (pool leads: site +
  "Awaiting assignment") with value and recency on the right. The site-stage,
  office and source tags and the product are NOT on the phone row. **Desktop:** a
  labelled dropdown filter bar (Owner, Stage, Site stage, Product, Source, BDM,
  Office; wraps to two rows at 1024-1279) over a 10-column table with a sticky
  header (below 1280px the table scrolls sideways and the header is not sticky).
  Product column = first product + "+N". **No pages: infinite scroll** (50 at a
  time, IntersectionObserver sentinel, "Loading more…", retry on error, "That's
  all N leads"); the persisted `page` filter is gone, so Back returns to the
  first page. The Product filter is `product_ids && ids` (`query.overlaps`) in
  `applyLeadsListFilters`, shared with the Excel export (About sheet has a
  "Product" row); `fetchLeadsList` now selects `product_ids`. Not changed: the
  Excel panel (`LeadExportPanel`), `useCanExportLeads`, the desktop dropdown
  panels (`MultiSelectFilter`), what each role sees. The old `.vip-lead-row*`,
  `.vip-leadrow*`, `.vip-leads-*`, `.vip-filter-chip`, `.vip-awaiting-tag` CSS is
  now dead and left in place.
* **Screen 11 — Profile, `Profile.jsx` (`/profile`), section 43 (`.vip-pf`):**
  canvas boards "Profile · phone 1 / 2" and "Profile · desktop". A header card
  (initials via `getInitials`, name, role tag, Mobile, Email; all read-only,
  mobile says "Not set"), then ONE grouped list: Notifications (a switch;
  blocked / unsupported show the same two notes with the switch greyed),
  Appearance (Light / Dark / System, under the label on a phone, beside it on
  desktop) and Change password (opens in place, `ChangePasswordForm` unchanged
  apart from its look), then Log out. No in-page title (the header card is the
  heading). The owner also gets an **Admin** block: Test accounts (a switch),
  Manage employees, and on a desktop Add employee and Delete a party (still
  desktop-only). Order is Test accounts, Manage employees, Add employee, Delete
  a party. **Desktop:** the settings are a 480px column; for the owner, from
  1280px, Admin is a second column beside it, below 1280 it stacks under the
  settings (640px). A non-owner's page is just the 480px column. `Switch.jsx`
  is a real checkbox (`role="switch"`) styled as a pill: Notifications, Test
  accounts and "Can download leads as Excel" now use it instead of a checkbox.
  `ManageEmployeesSection` rows are the same fields as before; on a desktop they
  sit in two columns (mobile | role, coordinator | manager) and the search box
  has a clear (x). The reset-password and role-change panels keep their text
  (the reset-done message is now two lines). The old `vip-lede` ("Owner-only
  tools…") line is gone. Not changed: what each role sees, every query, the
  delete-party confirm, Add employee's form.
* **Screen 12 — My Team, `MyTeam.jsx` (`/team`), section 44 (`.vip-tm`):**
  canvas boards "My Team · phone 1 / 2" and "My Team · desktop". Owner: the
  whole roster but themselves; sales manager: their own reports (unchanged).
  No in-page title (the top bar says My Team). The wrapper is
  `vip-wide vip-wide-team vip-ll vip-tm`, so it reuses the All leads pieces
  (search box, chip, sheet, dropdown, card) and adds its own rows and table.
  **Simple on purpose:** no open leads, open pipeline or needs-attention
  numbers (they only apply to salespeople, so they were dropped 2026-12-16);
  the page reads only the team list and no longer touches lead data.
  **Phone:** search, one **Role** chip (opens a sheet: All roles + the roles on
  the team, one choice, tap to pick), a count, then one card with a row per
  person: name (+ "Inactive" tag), role · office, and the mobile number in blue
  (tap to call, `tel:`; left out when there is none). The row's link covers the
  whole row (`::after`) and the number sits above it, so there is no anchor in
  an anchor. No avatar. **Desktop:** search + a **Role** dropdown (single
  choice, "All roles" clears it, Clear link), a count, and a table (Name, Role,
  Office, Mobile, chevron). The headings sort it: first click A to Z, second
  click flips; opens on Name A to Z; the sort is not remembered and the phone
  has none. The Role filter is hidden when the team has only one role (a
  manager's reports), and a remembered role that is no longer on the team is
  ignored. Empty / Loading / error / "No team members found." wording is
  unchanged (the empty text still says "from Settings"). Not changed: who sees
  whom, the team query, the link to `/employees/:id`. The old `.vip-team-*`
  classes stay: TeamTodayPanel and TeamReport still use them.
* **Screen 13 — RFQ desk, `RfqDesk.jsx` (`/rfq-desk`, owner only), section 53 (`.vip-rd`, on top of `.vip-e2`'s rows):** calls `useBrandV2Page()`. A phone shows ONE lane at a time behind a three-way switch ("Technical | Estimation | With Lixil", each with a count; the lane cards are hidden with CSS, not unmounted); from 1024px all three sit side by side and the switch goes. Lane hint reads "Nearly late from N working days, late from M". Turnaround and Send-backs are the same `<table>` markup: a table from 1024px, below it each row is a small card (CSS only, `data-label` on each cell, a separate `.vip-rd-go` chevron cell). The four KPI tiles sit in one white card (`.vip-rd-tiles`, reusing `DayKpiStrip`). The date range (`DateRangeSelector` / `PeriodStepper`) is restyled in section 53 **scoped to `.vip-rd`** (pill switch, ‹ › stepper, From/To fields; switch + stepper on one line from 1024px) — Dashboard, BDM Dashboard and Architect Network keep the old look until their own screens are done; when they are, move that block out from under `.vip-rd`. The `DrilldownPanel` popups were NOT redrawn (they get restyled with the Dashboard's Reports tab). Every figure still opens its popup; exec names still link to `/employees/:id`. Check the owner at phone and desktop (other roles can't reach the page).
* **Follow-ups numbers on v2 Todays:** the Follow-ups tile shows ONE number
  (done), with "N still open" in the line under it, like every other tile
  (owner's pick, option D; exec, BDM, owner, manager, coordinator). Home and
  BdmToday build that tile themselves; owner / team panel wrap
  `buildDayKpis` in `withSingleFollowUpNumber`. The per-exec table keeps
  "done / open" but in v2 colours (section 36): done ink, open grey, missed
  rust (`--vip-v2-pace`), no green / amber. Today's counting is unchanged:
  open follow-ups only become "missed" once the day is over.
* **Navigation (section 31) changed for every screen at once**, with
  Today: white phone bar (charcoal in dark), current tab icon on a blue-tint
  pill, + as a rounded square; **phone tabs are Today, Leads, +, Dashboard,
  Follow-ups** — Search left the phone bar (owner's call) and is now a
  magnifier on Today's greeting bar and in AppNav's top bar (sales roles,
  phone only). Desktop: charcoal rail, current page a blue rounded square.

## Screens

### Today — `/` (`Today.jsx` → `Home` / `OwnerToday` / `CoordinatorToday` / `ManagerToday` / `BdmToday`)

The landing page after login, and the one route `AppNav` renders nothing for.
**Five separate screens, not one component branching on role.** `Today.jsx`
is a thin wrapper picking one. It's a wrapper *around* `Home`, not an early
return *inside* it — `Home` fires a dozen hooks and several fetches before it
renders, none of them scoped to data an owner or coordinator owns, so an
early return would still pay for all of them.

All five share `TodayGreetingHeader.jsx`: a time-of-day greeting
(`greetingForTime`, falling back to "Hello" late at night), a SYNCED/OFFLINE
`.vip-sync-pill` from `useOnlineStatus()`, an avatar `Link` to `/profile`,
`AssignedLeadsCard` and `BdmUpdatesLine` (renders nothing unless the viewer is
a BDM) — mounted here, once, so every Today screen gets them and a sixth would
too (see Lead assignment notifications). `OwnerToday` also leads with the BDM
pool card; `BdmToday` is described under Roles → Business Development Manager.

The first four follow one **Hero → Act now → Recap/Overview → Outlook**
grammar, with team-shaped content standing in for personal content on the
supervising screens.

* **`Home.jsx` — `sales_executive` only.** Hero is the W/M/Q/Y "Order value
  vs target" bar plus 4 "Done today" tiles (Activities, Follow-ups
  done/pending, Leads touched, Quotes sent) off the same
  `fetchDayReview(todayISO())` → `buildDayRows` pipeline Dashboard's team
  table uses, for this employee alone. **Follow-ups render done/pending via
  `DayKpiStrip`** — a not-yet-due follow-up is amber-pending, never red.
  Act now is one "Needs your attention today" card: every open follow-up via
  `FollowUpList` (every row carries every action), then the 3 lead-ageing
  buckets under a "Stale leads" subhead, then a Tomorrow row. Recap is
  `buildSignificantEntries` ending in a link to the same `daySheet` panel the
  owner sees. Outlook is "Closing next".
* **`OwnerToday.jsx`** — Hero is "Your team today" (headcount + team-wide
  total). Overview is the literal `DayReviewCard` table over
  `fetchActiveSalesExecs()`. Act now is **2 of `computeAttentionBuckets`'s 5
  categories** (stale leads, overdue follow-ups), org-wide — confirmed with
  the owner rather than defaulting to all 5, to keep a screen billed as brief
  actually brief. A small secondary "Your reminders" card carries the owner's
  own occasional follow-ups. **No target bar** — an owner carries no quota.
* **`CoordinatorToday.jsx`** — a thin roster fetch
  (`fetchMyTeamExecs(employee.id)`) around `TeamTodayPanel`.
* **`ManagerToday.jsx`** — two tabs, **My day / My team**, defaulting to My
  day (personal work first; team review a deliberate tap). Deliberately
  **not persisted** — the answer was a fixed default, not "remember the last
  choice". "My day" renders the **real `Home`** embedded (via its `embedded`
  prop, which only skips the greeting bar and page wrapper), so a manager's
  personal day cannot drift from an exec's. "My team" is `TeamTodayPanel`.
* **`TeamTodayPanel.jsx` is the ONE implementation both supervising roles
  render.** Its defaults are the coordinator's behaviour; a manager passes
  all 5 attention buckets and `rowActions`. The coordinator's own added
  capability is **"+ Assign follow-up"** (pick a team exec, then the same
  `FollowUpForm` `EmployeeProfile` uses) — without it a coordinator has no
  "Set follow-up" action anywhere, since `LeadQuickActions` only mounts under
  `canEdit`.

Every screen shows only what RLS returns; the rosters come from
`fetchActiveSalesExecs()`/`fetchMyTeamExecs()`, not a client-side role check,
so nothing needs gating beyond which component renders.

**Today screens get their attention buckets from ONE server call**
(`useAttentionBuckets`, 2026-09-21). Home, OwnerToday and TeamTodayPanel used
to download every visible lead, activity and stage change (~4,700 rows in 6
paged requests for the owner) just to compute these buckets — the core of
the 10am burst behind the 25P02 outage. The hook calls
`leads_needing_attention()` (RLS-scoped per role, so no role branching;
Home passes `onlyOwnerId` for its personal queue) and falls back to the old
downloads only if the function errors. Verified identical, row for row, for
owner / coordinator / manager (both tabs) / exec. **Don't reintroduce a
whole-table download on a Today screen.**

**Deliberately not here on the coordinator screen** (matching Phase 4 scope):
a date picker (Dashboard already owns past-day review, already team-scoped)
and a team target/attainment card (a coordinator carries no personal quota).

### Search-before-create components

`PartySearchOrCreate` and `SiteSearchOrCreate` share one UX pattern and the
`sanitizeForIlike` helper (strips `%_,()` before building a PostgREST `.or()`
ILIKE filter — comma/parens are filter-syntax delimiters, `%`/`_` are
wildcards). **Neither uses an inner `<form>`** (Create is a button + onClick)
because the intake screen embeds both inside one larger form and nested forms
are invalid HTML.

**Reuse these for any future party/site picker — don't write another search
input.**

* **`PartySearchOrCreate`** — debounced ILIKE search on `parties`
  name/mobile, pick existing or create inline, `onSelect(party | null)`.
  - `typeOptions` narrows the create form's Type dropdown; a single-value
    list hides the Type field entirely and uses that value.
  - **It clamps the chosen type back into range whenever the offered list
    changes.** A `<select>` whose value has no matching `<option>` displays
    the *first* option while React state keeps the old one — so without this,
    picking a type and then changing the source shows one type on screen and
    inserts a different one.
  - `initialSelected` is a **seed, not a controlled value** — pass a `key`
    that changes when the source does, so it re-seeds.
  - `required` draws the ` *` marker. **Pass it rather than appending an
    asterisk to `label`**, because `label` is also spoken in the "New {label}"
    heading and the "+ Add new {label}…" button, where an asterisk reads as a
    typo. It is a marker only; the caller's Save gate does the enforcing.
  - `createdByEmployeeId` sets `parties.created_by`. **A coordinator acting
    for an exec must pass the exec's id** — `parties` UPDATE is
    "own data or owner role", so the coordinator's own id would leave the
    exec unable to edit their own client.
  - `deferCreate` holds the insert until save, so a name typed and abandoned
    never becomes a permanent `parties` row.
  - **Party-only, deliberately.** An employee is never a `parties` row and
    this component doesn't know employees exist. A field that can point at
    either renders its own type toggle and switches to `EmployeeSearchSelect`.
  - **Search returns parties of every type** regardless of `typeOptions`,
    which narrows the *create* form only.
* **`SiteSearchOrCreate`** — Area picked first (from `areas`), then debounced
  search on `sites.locality`/`house_no` scoped to that `area_id`.
  `onSelect(site | null)`. Optional `discoveredVia` passes `source_type`
  through without exposing it as a field.
* **`EmployeeSearchSelect`** — search-only, no create, over real `employees`
  rows (every active employee, any role, excluding the current user). No
  create escape hatch, so a rep typing a colleague's name can't spawn a
  duplicate `parties` row for someone who already exists as an employee.
* **`LeadSearchSelect`** — select-only, searches the database as you type
  (350ms debounce, 2-char minimum, both shared with `searchQueries.js` so
  every free-typed search feels the same). Two-step: resolve the term against
  `parties`/`sites`, then fetch leads pointing at the matched ids via `.in()`.
  It embeds `sites(id, nickname, locality, house_no, site_stage)` so a picked
  lead carries enough for Site Visit's stage field.
  - **Never fetch-then-filter-client-side here.** It once fetched
    `.limit(100)` and filtered in the browser, which made 28–55 leads per
    legacy-import rep unselectable at all. `LOOKUP_CAP` (150) on the
    party/site lookup is deliberately generous for the same reason: a
    company-wide lookup gets narrowed to one employee afterwards.
  - `hasAnyLeads` (a cheap `head: true` count on mount) keeps "you have no
    leads yet" distinguishable from "nothing matched".
  - A sequence counter discards stale responses so a slow reply for a short
    prefix can't overwrite a longer one's results.
  - `employeeId` scopes to one person's leads; `allLeads` drops that filter
    (needed when an **owner** picks a lead for their own reminder, since they
    personally carry few or none).

### Search (`src/pages/Search.jsx`)

Global search across parties, leads and sites, reachable from `BottomNav`'s
Search tab on every device. **The one place in the app to find or browse a
party** — the old `/dashboard?tab=parties` view and `PartiesCard.jsx` are
deleted, not merely hidden.

Deliberately **not** built on `PartySearchOrCreate`/`SiteSearchOrCreate`:
this searches three entities at once and creates nothing. It's a lookup
screen, not an intake screen.

Below 1024px four scope chips (All / Leads / Parties / Sites, `.vip-sr-sc`)
narrow the stacked lists to one (`.vip-sr-off`); desktop lays the three out
side by side. See "Screen 9" above.

* **Parties** — `fetchAllParties`/`fetchLeadsForPartyDirectory` load on
  mount, independent of the search box. (Older text: the list is now
  fetched server-side — `fetchPartiesDirectory`, 50 most recent or 50
  matching — and the Type filter is the always-visible `.vip-sr-tc` chips.)
  - **`fetchLeadsForPartyDirectory` is one query replacing two** full `leads`
    scans that differed only in selected columns; both `employeeMap` and
    `partyLeadMap` derive from it.
  - A **"Worked with"** list per row shows which employees own a lead
    connected to that party (`party_id`, `other_party_id` or
    `referred_by_party_id`). **RLS caveat:** a sales exec's `leads` query
    returns only their own leads, so they only ever see themselves there.
    Full multi-employee associations are visible to the owner alone.
  - Each row links to that party's **most recent lead**
    (`mostRecentLeadByParty`, `party_id` only), else stays non-clickable.
* **Leads / Sites** — `searchQueries.js`'s `searchAll(term)` gates on
  `MIN_QUERY_LENGTH` (2) and a 350ms debounce, since these hit the DB. It is
  a **two-step query, not embedded-relation ILIKE filtering** (no precedent
  for that here, and it's fragile PostgREST syntax): resolve the term against
  `parties` and `sites` directly, then fetch leads via
  `.or('party_id.in.(...),site_id.in.(...)')`.
  - **Lead** results link to `/leads/:id`. **Site** results are read-only —
    **there is no `/sites/:id` page anywhere in this app.**

### LeadQuickCapture (`src/pages/LeadQuickCapture.jsx`)

`/leads/new` — deliberately not a structured form. Allowed to `owner` too,
deliberately: an owner can personally log leads.

**Validation is exactly `lead_needs_an_anchor`**: at least one of client /
site nickname / other party filled. Walk-in is the exception — see below.

**Field order:** (coordinator's "Who is this for?" card) → Where from +
Office territory (one card) → [Lixil handoff: Call notes] → Client name →
Address → Referral from → Site nickname + Site stage → Other's name → Firm →
(BDM: Joinery, Remark). Source first, because it decides what the rest of the
form shows. Layout and styling are Brand v2 screen 8 (see the rollout list):
a sticky Save bar at mobile widths, Save inside the card on desktop.

* **Where from** (required) — a 5-button tap-select over
  `sourceTypeOptions.js` filtered through `CAPTURE_SOURCES`: Scanning, Lixil,
  Referral, Architect referral, Walk-in. Renders as `.vip-nl-opts` buttons.
* **Office territory** (required, every source, all roles) —
  `territoryOptions.js`: Ludhiana / Amritsar / Jalandhar / Patiala / Others.
  A lead has both a source and an office; they're independent facts.
  `.vip-nl-opts`. Nullable at the DB layer, required only in the UI:
  leads predating the column have no honest value, and a territory guessed
  from the owner's `office_location` would be a fabricated fact sitting in
  the same column as real ones.
* **Choice-grid classes — the option count picks which, and you apply
  exactly one.** `.vip-choice-row` (2 options, split evenly),
  `.vip-choice-grid` (4), `.vip-choice-grid-5` (5: 2 columns with the last
  spanning on a phone, 5 equal columns on desktop). Pairing two of them puts
  two `display` declarations on one element at equal specificity — the same
  cascade trap as `.vip-leads-layout`.
* **Address** — optional, every source, every role (reversed 2026-09-16; was
  Scanning/Walk-in only, on the reasoning that only those two sources meet
  the site in person — the owner overturned that: a rep or BDM taking a
  Lixil or referral call may already know it). **One `asksAddress` flag
  drives both the field and the write**, so the question asked and the value
  saved can't drift; it is now unconditionally `true`. It writes the
  **site's** `locality`, not `parties.address`: the address in scanning is
  the site's, and Lead Detail's Site details reads and writes that same
  column. `parties.address` is left in the schema, unused.
* **Site nickname** — Scanning only. A rep who walked past a site can
  describe it; a Lixil or referral lead is a phone call about a site nobody
  has seen. A direct insert, not `SiteSearchOrCreate` — nicknames are free
  text with nothing structured to search.
* **Site stage** (required, Scanning only) — a dropdown offering
  `SITE_STAGE_OPTIONS` and **nothing else**. The `Other…` escape hatch was
  removed at the owner's ruling; it "only brings ambiguity". **Don't restore
  it.** One free-typed stage re-fragments Dashboard's "Leads by site stage"
  and puts a value in the column All Leads' facet cannot offer.
  `resolvedSiteStage` is computed **once, next to `canSubmit`**, not again at
  submit time — a required field whose emptiness is decided twice eventually
  disagrees with its own button.
* **EVERY lead creates a `sites` row, unconditionally — this is
  load-bearing.** Nothing else in the app could create a site after capture
  until Lead Detail's "+ Add site details" existed, so a lead saved without
  one could never get a stage, locality, area or site contact for the rest of
  its life. Both columns are nullable, so the row is an honest empty record,
  not a stage guessed about a site nobody has seen. Consequence: those leads
  count under **"Not set"** on Leads by site stage, not "No site". **If a
  future change reintroduces a guard here, it must come with a way to create
  a site from Lead Detail.**
* **Referral is two sources**, and the split is the point: **Referral**
  (`referral_other` — a client sending a neighbour) and **Architect
  referral** (`referral_architect`). A referral lead created before the split
  is not evidence it came from an architect.
* **"Referral from"** (required on both referral sources) — writes
  `leads.referred_by_party_id`. On an architect referral it's locked to
  `typeOptions={['architect']}`. A general referral offers
  client/builder/pmc/other, **deliberately not `architect`** — that's what
  the other source is for.
  - **`key={sourceType}` on that picker is load-bearing.** Flipping between
    referral sources swaps `typeOptions` under an already-selected party, and
    unlike the create-form's own type, a *selected* party isn't re-validated.
    `selectSource()` clears the parent's copy for the same reason.
  - **It can also be an employee** (general referral only). A plain `<select>`
    above the field asks the TYPE first — client/builder/pmc/other plus
    **Employee** — and that decides what renders below, before any name is
    typed. Employee swaps in `EmployeeSearchSelect` and writes
    `leads.referred_by_employee_id` instead; the two columns are mutually
    exclusive, and an employee referrer is never treated as `party_id`.
    Architect referral doesn't get this dropdown at all — there's no real
    choice to make.
* **Firm** — its own `PartySearchOrCreate` (`typeOptions={['firm']}`),
  writing `parties.firm_party_id` on the **architect** via the shared
  `setPartyFirm`, not onto the lead. It renders under whichever field
  produced the architect. At most one can exist at a time, since the two
  fields never both offer that type, which is why one firm state serves both
  paths. Scanning and architect referral only — **don't widen it without
  asking.**
* **Walk-in** asks **Client name (required) and Address, and nothing else.**
  No site nickname, no site stage, no referrer, no firm, no other party.
  Client name is required *only here* because with nothing else offered it is
  the only thing that can satisfy `lead_needs_an_anchor` — better to grey Save
  out than surface a Postgres constraint error.
* **`selectSource()` clears `otherParty` too.** "Other's name" can unmount
  while its value is still held in the parent, and `PartySearchOrCreate` is
  uncontrolled, so on remount it would come back blank while state still
  carried the old party — writing an `other_party_id` the rep can't see. The
  accepted cost is re-asking when switching between two sources that both
  show the field. Note this is the opposite treatment from `siteStage`, which
  is safe to merely resolve away because its `<select>` is controlled.
* `party_id` = the client if given, else the referrer, else the other party.
  `other_party_id` is always set when an "other" party is resolved,
  regardless of source, purely so Lead Detail can later suggest linking that
  party as a site contact.
* **No DB transaction wraps the site + lead inserts.** If the site succeeds
  and the lead fails, the site row is orphaned; the error surfaces the site
  id but nothing auto-cleans up.

### LeadDetail (`src/pages/LeadDetail.jsx`) — the Lead Profile

`/leads/:id`, reachable from everywhere a lead or client appears. A client
and their lead are the same record in this app's UI (a confirmed decision,
not a schema merge — `parties`/`leads` are still separate tables).

The four edit sections are summary rows with Edit at every width (brand v2,
2026-12); Edit pushes the *same* section component into `.vip-dd-panel`. Below
1024px the page is four tabs and Call · WhatsApp · Log · More sit under the
header; desktop keeps Log activity, Call client and the quick actions in one
row under the header. See "Screen 6" in the brand v2 notes.

**Permissions.** `canEdit` = owner, coordinator, or the lead's own exec. The
coordinator test is the bare role with no team check beside it, deliberately:
`leads` SELECT only reaches a coordinator through `coordinator_team_select`,
so a lead they can load is by definition their team's. A `sales_manager` on a
team lead gets `canQuickAct` but **not** `canEdit`, mirroring the database
lock — plus, since 2026-10-09, a stand-alone **Quote value** card
(`QuoteValueCard`, see Sales progress) because quote value is the one detail the
lock now lets them set. **`canLogActivityHere` gives a manager "Log activity" on a team lead too**
(owner's ruling, 2026-10-07 — it used to withhold it). They step in on a visit
or meeting when a rep needs help, and the activity is the **manager's own**:
see ActivityLog → "A manager on a team member's lead". One flag, read by the
desktop row and the phone action row alike.

**Both mounts of `LeadQuickActions` spread one `quickActionsProps` object.**
They used to build props separately — the same drift shape that cost a
coordinator the desktop nav. Don't re-split them.

**"Log activity" is a `<Link to="/activity?lead=<id>">`, not a bare `<a>`.**
A bare anchor forces a full document reload in an SPA (re-downloading the
shell on a poor field connection) and lands on an empty anchor picker.
"Call client" stays a real `tel:` link — not an in-app route.

**Identity band** (`pageHead` since brand v2) — avatar, name (via
`leadDisplayName`), a status pill (`Customer` once won / `Lost` / `At risk` /
`Open lead`, derived, not stored; v2 hides it while it reads `Open lead`)
and a health pill from days-since-touch, using `attention.js`'s own
`STALE_DAYS`/`ATTENTION_DAYS` constants rather than repeating the numbers.
**`showTouchHealth = isOpen && !isOnHold`** — a won, lost or paused lead
shows no staleness colour or day count at all.

#### Quick actions (`LeadQuickActions.jsx`)

Each behind its own toggle, so at most one is open.

* **Change stage** — mounts the same `LeadStageSection` rather than
  reimplementing it. Open to all three editing roles, but **a sales executive
  may only move a lead forward.** `src/lib/stageProgress.js` holds the rule
  (`isBackwardStageMove`); the picker greys blocked chips out with a reason
  rather than hiding them. **That is a UI convenience, not the boundary** —
  `enforce_owner_only_stage_change()` enforces it server-side.
  **Ranking an on-hold lead at the stage it paused at is load-bearing in both
  copies**: `on_hold` has no rank of its own, so without it
  `negotiation → on_hold → calling` reads as two legal moves and launders a
  reversal.
  **The RFQ desk gate (owner's ruling, 2026-10-31):** while the desk is live,
  a lead before RFQ Raised (Calling / Presentation / Joinery follow-up) can't
  be moved by hand to RFQ Raised **or past it** (Quote submission,
  Negotiation) by anyone but the owner (`canSkipRfqDesk`) — only an approved
  RFQ moves it. On hold / Won / Lost stay open, and a lead already at RFQ
  Raised or later is untouched. Found by the 31 Oct audit: every RFQ Raised
  logged since launch had reached the desk, but 12 leads had been tapped to
  RFQ Raised with no RFQ logged at all — "I raised it and it never reached the
  technical check". Rule: `isPastRfqGateMove` (`stageProgress.js`), switch:
  `useRfqDeskLive()` (unknown reads as live); the chips are greyed with a note
  linking to `/activity?lead=<id>&type=rfq_raised`. Enforced by
  `enforce_owner_only_stage_change()` (`migration_rfq_desk_stage_gate.sql`),
  which `stageProgress.test.js` reads to keep the two in step.
  **A disabled `.vip-chip-select` is faded** (opacity .4): its reason is a
  `title` tooltip a phone never shows, and at full colour a backward chip used
  to read as a button that silently did nothing.
* **Set follow-up** — mounts the **same `FollowUpForm`** Home uses, so a
  reminder set from a lead is a real `follow_ups` row with a real push. Two
  differences: `lead` is passed in so the picker isn't rendered, and
  `assignedTo` is the **lead's owner**, not whoever clicked — an owner
  setting a reminder on a rep's lead is reminding the rep, and it's the rep's
  device the push should reach.
* **Reassign owner** — owner + coordinator only (a sales exec who owns the
  lead gets the other two but not this; moving a lead between people is an
  oversight action). A coordinator's bounds come from the database:
  `coordinator_team_update`'s `WITH CHECK` keeps the new owner inside their
  team, and `is_my_team_member()` is false for their own id, so they can't
  assign to themselves. Writes `leads.owner_employee_id` and inserts into
  `lead_owner_history`; the two writes are independent, so a failed history
  insert still reassigns and surfaces an inline warning.
  **Known gap:** the dropdown lists every active rep. For a **coordinator**
  that's misleading, since the database refuses an out-of-team target. For a
  **manager** it is correct — they may hand a lead to any active exec.

#### Deal progress stepper

Built off `FUNNEL_STAGES` (`LEAD_STAGE_OPTIONS` minus `on_hold`/`won`/`lost`).

* Every reached segment is coloured by its own stage (`stageFg`); stages
  still to come stay neutral grey rather than previewing a hue they haven't
  earned.
* **Only the current stage's column widens and shows its label + date**;
  every other is a colour-only strip with a native `title` tooltip —
  otherwise 10-11 labels crowd into illegible truncated text.
* **`on_hold` is not a fixed column.** It's spliced in at whatever position
  the lead actually paused at (the most recent non-on-hold `stage_history`
  row, falling back to `calling`/`created_at`).
* **`won`/`lost` are never both shown.** A single trailing outcome column is
  appended only once a lead reaches one; an open lead shows none.
* Header note reads `stage X of Y` (Y varies with the above),
  `closed won · {date}`, or `on hold · resumes {date}`.

Beside it, 4 deal stats: Deal value (`max(order_value, quote_value)` — a
lifetime headline figure, deliberately a different formula from
`pipelineValue.js`'s aggregate rule), Probability, Expected close (rendering
`slipped` when past and open), Last touch.

**Probability is never inferred from stage** (the owner's ruling). A
`STAGE_PROBABILITY_DEFAULTS` map used to fill an unset value in, so a lead
nobody had assessed showed a confident "70%" for sitting at negotiation, with
no way to tell it from a typed one. An unset probability renders `—` in
`TONE_NEUTRAL` with the sub-line `not set` — **including on a won lead**.
Same "blank means blank" rule as `dealValueOrNull`.
**Deliberately NOT changed, flagged for the owner** (both move dashboard
figures): the weighted-forecast totals still treat a null probability as 0,
and `buildForecastPanel`'s "At risk" tile still counts `(prob ?? 0) < 40`, so
unassessed leads pool in with genuinely at-risk ones there.

#### Main column and rail

**Quotes & orders** — at most 2 real rows (one from `quote_value`/
`quote_sent_at` if `quote_sent`, one from `order_value` if set, dated via the
`stage_history` `'won'` row since `leads` has no order-date column). Not a
fabricated multi-document list. Its 5-column grid is `.vip-only-desktop`;
**mobile gets a separate two-line stacked row** (`.vip-linegrid-mrow`) with
no header, because 296px of fixed columns doesn't fit a phone track and the
Scope column computed to 0 width and printed on top of Value.

**Products in scope** — one real row from `product_id`, since this app tracks
one product per lead, not per-SKU line items.

Then `LeadActivityTimeline` (merges `stage_history` + `activities` +
`lead_owner_history`). Right rail: **Deal owner** (links to `/employees/:id`,
plus ownership history, plus "Added by sales coordinator {name}" when
`created_by_employee_id` differs from the owner) and **Contact**, then the
four edit sections.

**Known RLS asymmetry, not a bug:** `stage_history` SELECT is open to every
active employee while `activities` SELECT is own-data-or-owner, so a
non-owning exec sees stage history but an empty activity feed.

**Every section's save merges, never replaces** — the save queries have no
`employees` embed, so a wholesale replace would drop `lead.employees`.

#### The Client card (`ClientDetailsSection.jsx`)

Three states, **always rendered** (the old `party &&` gate hid the row on
exactly the leads that needed it):

* **a client on file** — Name / Mobile / City, plus **Change client**. A
  blank name is refused: the lead would have nothing to be called. Editing
  the name renames that party on every lead they appear on, which the card
  says.
* **a non-client party in the slot** — says so plainly.
  **`leads.party_id` is not "the client"** (capture resolves it to the
  client, ELSE the referrer, else the other party), so this card was
  routinely showing an architect under the heading "Client details".
* **no party at all** — the picker alone.

**`handleSetClient` promotes the client into `leads.party_id`** rather than
adding a `client_party_id` column: that column already means "the most
identifying person on this lead", so promoting makes `leadName.js`'s priority
resolve on every screen at once, with no migration and no display query
embedding a second party.

* **It is lossless.** Whatever `party_id` fell back to was also written to
  its own column at capture. A legacy-imported lead is the exception
  (`party_id` set directly, no `other_party_id`), so an outgoing party
  recorded nowhere else is parked in `other_party_id` — never over an
  occupied one.
* **A displaced CLIENT is deliberately NOT parked**, and that distinction is
  the whole of this control: promoting a client over an architect is a
  *promotion* and the architect is still attached; replacing one client with
  another is a *correction*, and filing the wrong name away as an "other
  party" would leave a permanent contact nobody meant to record.
* The party is created with `created_by` = **the lead's owner**, not whoever
  clicked (see `PartySearchOrCreate`'s `createdByEmployeeId`).
* Picking an architect shows an inline note that the save will name the lead
  but leave it with no client. **Warn and allow** — an architect really can
  be the buyer on their own house.
* **A `sales_manager` doesn't get this card on a team lead**, correctly:
  `enforce_manager_lock()` permits only stage / follow-up / order value /
  owner, so a promote would be refused by the database anyway.

#### "+ Add site details"

`siteDetailsEditor` is a ternary, not `site && …`: with no site linked it
renders a card whose button inserts a `sites` row and links it with no
reload. The mobile summary row lost its own gate for the same reason.
`discovered_by` is **the lead's owner, not whoever clicks** — it's their
site, and it's what keeps the write legal for all three editing roles, since
Postgres applies the SELECT policy to `INSERT … RETURNING` and `sites`'
policy falls back to `discovered_by = current_employee_id()` for an exec. The
row is created deliberately empty. **Expect this card to be unreachable** —
every lead has created a `sites` row since 2026-08-17 and the legacy stranded
leads were backfilled. It is a safety net for a state that can no longer
arise.

#### SalesProgressSection

Reads in four groups, in the order a deal moves: **Product → RFQ → Quote →
Closing** (Probability, Estimated close), separated by `.vip-section-split`
hairlines and deliberately **without** group headings — four labels cost more
height than they buy on a phone, where this opens as a full-screen panel.

* **Quote value is typed only by an owner or a sales manager** (owner's
  ruling, 2026-10-09 — it reopens a field the 2026-10-06 ruling had closed:
  everyone else still reads it, the RFQ desk's quote, read-only). One rule file,
  `src/lib/quoteValue.js`, read by Sales progress and by `QuoteValueCard`:
  `quoteControl(role, deskQuote)` → `edit` / `locked` / `none`, built on the two
  `roles.js` flags `canSetQuoteValue` (owner + manager) and `canOverrideDeskQuote`
  (owner). **A manager can type only while NO Lixil quote is on file** — once the
  desk has recorded one the row is `locked` ("only an owner can change it"); an
  **owner can override it**, and the override writes `quote_value` AND clears
  `quote_lines` (the per-product split no longer adds up; the by-product figures
  then say "Not split yet"). Load-bearing:
  - **The write goes out only when the figure changed** (`quoteValuePatch`
    returns no patch otherwise), so saving Sales progress never rewrites a quote
    nobody touched and never clears a desk split by accident. A blank box clears a
    typed value but **cannot clear a desk quote** (it would just show the desk's
    figure again).
  - **A manager on a TEAM lead has no Sales progress card** (`canEdit` stays
    false for them), so `LeadDetail` renders the stand-alone `QuoteValueCard` —
    the quote value and nothing else — above the read-only note, at both widths.
    `enforce_manager_lock()` allows `quote_value`/`quote_lines` and refuses them
    once a desk quote is on file, on a manager's own lead too
    (`migration_manager_quote_value.sql`); the UI lock is the mirror.
  - **After an owner override the lead's figure and the Lixil quote differ.** The
    read-only row then says "· Lixil quote LX-… is ₹X" instead of "from Lixil
    quote", and the RFQ card still shows Lixil's own number as the record of what
    Lixil quoted. The next desk quote overwrites the lead's figure as ever.
  - Not driven against live data: verified with the real components over a
    stubbed Supabase client (payloads, both widths, dark mode, the phone keypad);
    **no signed-in owner or manager session was available**, so the real write
    under RLS and the trigger is untested.
* **There is no Order value field here, and don't re-add one.** It existed
  briefly and was removed at the owner's ruling: the `won`-stage prompt
  demands the figure at the one moment it becomes a fact, and keeping the
  field as well meant asking for a booked value on every still-open lead —
  exactly how leads end up with `order_value` set while not won. It is absent
  from `handleSave`'s payload too, not just the form, so saving this card
  leaves a booked lead's real figure untouched.
* **The RFQ block is read-only**, two derived rows from
  `summariseRfqHistory(activities, lead)` (`src/lib/rfqKind.js`). Logging an
  RFQ Raised activity already stamps the date and advances the stage, so a
  checkbox was a second place to record one fact — and they disagreed, since
  `ActivityLog` rewrites `rfq_raised_at` on *every* RFQ while the card is
  meant to lead with the first.
  - **Fresh RFQ · {date}** — the earliest RFQ Raised activity **not tagged
    `revised`**. **This date never moves**, however many revisions follow —
    the owner's stated invariant, and why revisions are excluded from the
    calculation rather than it just taking the first row of any kind. A lead
    whose first *logged* RFQ is a revision shows no fresh row at all rather
    than relabelling it.
  - **Revised RFQ · {date}** — only when revisions exist, showing the latest
    plus `(N revisions)` from 2 up.
  - **A revised row needs an explicit `rfq_kind = 'revised'` tag.** Untagged
    legacy activities never produce one; nothing is inferred from ordering.
  - **With no RFQ activity at all it falls back to the lead's own
    `rfq_raised_at`/`rfq_raised`** — the legacy imports wrote those columns
    directly on hundreds of leads whose RFQ was never logged. `rfq_raised`
    true with no date renders "date not recorded" rather than inventing a day.
  - **It never trusts the caller's order** — `LeadDetail` fetches activities
    newest-first, so trusting it would report the newest RFQ as the fresh one.
  - The columns are still maintained by `ActivityLog` and still read by Needs
    Attention's `pending_rfq` bucket. This form simply stopped writing them,
    which is why they're absent from `handleSave` — leaving them in would
    null a real `rfq_raised` on every save.

#### AdditionalContactsSection

Both firm inputs are `PartySearchOrCreate` firm pickers writing
`firm_party_id` via the shared `setPartyFirm`, shown **only when the contact
is an individual `architect`** (a client or builder has no practice behind
them). **`addSiteContact` must keep its `.select()`** — an unchecked
`.update()` can no-op silently under `parties`' own-data-or-owner RLS on a
party another rep added, and nobody would ever know; it returns a warning now
and the contact saves either way.

### Lead stage taxonomy (`leadStageOptions.js`, `statusColors.js`)

`current_stage` is free text at the DB layer (locked in, see DECISIONS.md).
The app-layer list, grouped in sales-team language:

* **New** (blue, light→dark): `calling` → `presentation` →
  `joinery_follow_up`
* **Warm** (amber): `rfq` ("RFQ Raised") → `quote_submission`
* **Hot** (green): `negotiation`
* **Won** (deeper green) / **Lost** (red — reserved for a genuinely lost deal)
* **On hold** (grey) — independent of the funnel, reachable from any stage

`LEAD_STAGE_OPTIONS` values are the literal `current_stage` strings and
double as CSS chip-class suffixes, so they stay single-token slugs.
`LEAD_STAGE_LABELS`/`stageLabel()` are what's shown. `FUNNEL_SEQUENCE` is 6
stages. Every `?? 'calling'` fallback across the codebase matches — including
`pipelineValue.js`'s `isOpenLead`, the most load-bearing instance.

`measurements` and `design_discussion` are **retired** (folded into
`joinery_follow_up` and `rfq`). The picker has **no free-text "Other…"
option** — every stage a rep can pick is a real chip. The app-wide fallback
rendering for an unrecognised stage stays, for values predating that.

**On Hold's write flow** is gated like `lost`, per DECISIONS.md's "no
skip-for-now escape hatch" rule, but demands a reason **and** a compulsory
follow-up date. The panel has exactly two inputs — a reason textarea and a
plain `<input type="date">`, deliberately **no** preset quick-pick chips,
since a hold can resume in days, months or years. On confirm, in order:
(1) `createFollowUp` inserts a real `follow_ups` row (reusing the Follow-ups
feature rather than inventing a second reminder mechanism), then (2) only
once that succeeds, `applyStage('on_hold', { next_followup_date })` writes
the stage and date together. A lead can therefore never be `on_hold` with no
reason or reminder on file. `LeadDetail` also shows the reason inline as soon
as a lead is on hold, so opening it doesn't require waiting for the push.

`on_hold` is excluded from `buildPipelinePanel`'s stage-to-stage
`progression` chain (like `lost`) — a parallel pause isn't "the next step
after" anything, and including it produces a nonsensical conversion rate.
Neither is excluded from breakdowns that just count leads per bucket: an
on-hold lead is still open pipeline, just paused.

#### LeadStageSection — the three gated stages

`current_stage` is a row of tappable `vip-chip-select` pills tinted via
`stageFg`. Tapping one applies it immediately **except `lost`, `on_hold` and
`won`**, which all withhold the write until their own prompt is confirmed.

**Nothing is written until confirm, and that ordering is the fix for a real
bug**: `applyStage` used to commit `current_stage`/`stage_history` for `lost`
*before* the reason prompt opened, so closing the sheet left a lost lead with
no reason on file. Every prompt has a Cancel that writes nothing at all.

* **`lost`** requires a loss reason from `LOSS_REASON_OPTIONS`.
  **Its `loss_reasons` insert deliberately has no `.select()`** — that
  table's SELECT is owner-only while its INSERT is open to any active
  employee, and Postgres applies the SELECT policy to `INSERT … RETURNING`,
  so adding one would break marking a lead lost for every non-owner.
* **`on_hold`** — see the On Hold write flow above.
* **`won`** requires an order value, pre-filled from the lead's existing
  `order_value`/`quote_value` so re-confirming an already-quoted deal is a
  one-click accept rather than a re-type. This exists because `order_value`
  used to be writable from exactly one place (the exec-only Booking Update
  activity), so an owner could work a lead to won and contribute ₹0 to every
  booked-value metric.

**Re-tapping Won on an already-won lead opens the same prompt as a
correction** ("Save order value" instead of "Save & mark won"), and
**must not route through `applyStage`.** That is the whole point: `applyStage`
writes a `stage_history` row, and booked value is attributed to the date of a
lead's most recent `'won'` row — so logging one today would silently move an
old deal's value into this month's booked figure. It UPDATEs `order_value`
and nothing else, calling `onStageChanged(data, null)`.
**The same-stage no-op guard is therefore `won`-only**; every other stage
still no-ops on a re-tap. Moving the stage off `won` and back is the wrong
workaround for the same reason, and shouldn't be suggested to anyone.

### Lead naming (`src/lib/leadName.js`)

**How a lead is referenced, everywhere. One definition — do not hand-roll
another.** There were fourteen copies before, which had drifted into three
different answers for the same lead.

**The rule:** a lead is referenced by the most identifying thing known about
it, and that answer **moves as the record fills in**, with nothing stored and
no per-lead setting:

1. the lead's party — `leads.party_id` → `parties.name`
2. the site's address — `sites.locality`, plus `house_no` when set
3. the site's nickname — `sites.nickname`
4. `Lead #<id>`

* **Tier 1 is ONE tier, not three, deliberately.** The owner's priority names
  client, then other party, then referrer — but **`leads.party_id` already
  resolves exactly that order** at capture. So the person half costs one
  column and **no display query has to embed three parties**. The price is
  that promoting a later-added client is a **write**, not a change of read
  order.
* **Address beats nickname.** This reversed every previous call site. A
  scanned lead's nickname is often the address typed again with extra on the
  end, so the old order showed the worse copy of the same fact.
* **`leadSiteLabel` returns ONE descriptor, the best one the NAME didn't
  take** — never both joined, never the nickname by default. Joining them is
  the obvious version and it is wrong on real data (one cell read
  `DUGRI, 450-D · 450-D, DUGRI, LUDHIANA · plot upto 200 sq yds`). Caught by
  looking at the rendered list; the unit tests were green.
  `LeadDetail`'s rail facts row is the deliberate exception — it answers
  "what is this lead's site", so it prints both, **deduped**.
* **A query missing its `sites` embed silently loses tiers 2 and 3** and
  falls to `Lead #id`. Every lead-naming query must select
  `sites(nickname, locality, house_no)`.
* `leadNameTier()` says which tier answered, so a surface can tell "named
  after a person" from "named after a place" without re-deriving the chain.
* `dayReview.js`'s `leadName` and `FollowUpList`'s `followUpLinkLabel` keep
  one extra step: an activity or reminder can be anchored on a **party with
  no lead at all**, which `leadDisplayName` knows nothing about.

#### Telling a client's leads apart (`src/lib/leadLabel.js`, 2026-12-17)

A client can have several leads, and renaming the client renames them all
(one `parties` row), so a lead is told from its siblings by a **label the CRM
works out, never one anyone types**: the products if they differ, the site if
it differs, then "started 23 Nov", then "#id" — whatever it takes for no two to
read alike. A client with one lead gets no label. Drawn as a muted line beside
the name on **the lead page (a tag), All leads' phone rows and Search**; the
desktop All leads table has Site and Product columns already, so it draws none.
`useLeadLabels(partyIds)` reads every lead of those clients in one
`fetchLeadSiblings` call (the viewer's own RLS and business only, so a client's
other-business lead is the "Also with" line's job, not this). Same client = the
same `party_id` record; duplicate records of one person are not joined. A typed
"lead name" that would override the label was discussed and **not built** — add
it only if two identical leads (same product and site) turn out to be common.

### Meeting buckets (`src/lib/meetingBucket.js`)

Every Client Meeting belongs to one of two umbrellas, decided by the CRM when
it is logged:

* **Old Meeting** (`client_meeting_old`) — the lead was at **RFQ or later**:
  `rfq`, `quote_submission`, `negotiation`, and also `on_hold`, `won`, `lost`.
  Those last three have no funnel rank (`stageRank` returns null), so they're
  listed explicitly rather than given one — ranking them would misrepresent
  the funnel everywhere else that helper is used.
* **New Meeting** (`client_meeting_new`) — anything earlier. **An unset or
  unrecognised legacy stage falls back to New**, not Old.

`meetingTypeForStage(stage)` derives from `FUNNEL_SEQUENCE`'s own order so it
can't drift from the taxonomy.

**The bucket is FROZEN at logging time, not derived live — this is the whole
point.** An activity records what a rep did on a day. Computing it from the
lead's *current* stage would let a stage move next week silently rewrite last
month's report. So the bucket **is** the stored `activity_type`, which also
means every meeting-showing surface splits in two for free, with no
per-site special-casing. **Expect Old meetings sitting on below-RFQ leads and
vice versa: that is correct, not drift — don't "fix" it.**

**Two targetable metrics, not one** (the owner's ruling over a combined
quota — a single meeting target would hide the very split the buckets exist
to show).

**The rep still taps ONE "Client Meeting" button.** Log Activity renders
`LOGGABLE_ACTIVITY_TYPES` (8 entries, one Client Meeting) while every
*display* surface renders `ACTIVITY_TYPES` (9, the two buckets). **Don't
collapse those two lists back together** — the split exists so the CRM
classifies the day rather than asking a rep on a phone to do it.
`client_meeting` survives only as `PICKABLE_MEETING` (the button value, never
stored on an activity, still legal on `follow_ups`) and as an
`ACTIVITY_LABELS` key so a stray legacy row renders a label, not a slug.

### EmployeeProfile (`/employees/:id`) — the Sales Exec Profile

**Who can open it** (enforced inside the component, not by `ProtectedRoute`):
`owner` → anyone; a `sales_manager` → their own reports; anyone else → **their
own page only**, redirected to `/dashboard` otherwise. A sales exec viewing
their own page never sees the rank pill or any peer-relative element.

**Gate the fetches on the same flag as the redirect.** They used to fire
before it, because the guard was its own `useEffect` and React runs every
initial-mount effect in one pass, so `navigate()` doesn't preempt them.

A Week/Month/Quarter filter (default Month, reflected as `?period=`) drives
every figure. Identity band: avatar, name, a **rank pill** (position by
blended attainment among active sales execs, tinted by tertile), and a
sub-line using `office_location` for "territory" and `created_at` for "with
VIPSAR since" — **both flagged in the UI copy as approximations**, since this
app tracks neither a real territory nor a hire date.

Then 5 head stats (Attainment / Booked / Open pipeline / Win rate / Stale
leads) and 6 metric tiles (Order value / Site visits / Calls made / RFQs
raised / Offers sent / Bookings). **That 6 is a separate list from
`METRIC_OPTIONS`** — don't merge them; only the attainment cap constant is
kept in step. "Offers sent" and "Bookings" compute from
`computeQuoteSentActuals`/`computeWonCountActuals`, exported from
`TargetsVsActualsCard.jsx` so this page and `SetTargetForm` read one
definition.

**Stale leads uses `computeStale7Bucket`** (STALE_DAYS/7), matching its own
copy — it used to read the 14-day queue bucket while labelled "7+ days".

#### The Activity card (theme section 27, `vip-actx-*`)

Three parts, one card: a **hero total** in display type (keyed on
`${preset}-${selectedType}` so it re-animates when the question changes), a
**rhythm strip** of one bar per bucket (working day / ISO week / calendar
month, per the period filter) with **no y-axis, no gridlines, no legend**,
and **chips** for all 9 `ACTIVITY_TYPES` sorted high to low, tinted by share,
with a never-logged type shown as a dashed ghost rather than hidden.

**The chips ARE the filter** — clicking one re-scopes the strip and hero to
that type. That reuse is what earns them their space; a legend that only
labelled would not have.

Strip and chips read the same `myActivities` array partitioned two ways, so
their totals structurally cannot disagree — the class of bug that started the
rebuild.

**Three things here are load-bearing and easy to undo by accident:**

1. **The bar height is a PERCENTAGE of a flexed track, never a pixel
   figure.** JS owning pixels while CSS owned the container silently clipped
   the tallest bar's value label at both widths. Measuring said "76px,
   correct"; only looking showed the missing number.
2. **Magnitude is a tint, not a length.** Two length encodings were built and
   both lied. Don't reintroduce one without equal-width columns behind it.
3. **Entry animations use `backwards`, never `both`, and never animate a
   dimension that carries data.** A backgrounded tab freezes animations at
   frame 0; with `both` the whole strip measures 0px tall.

**"Offers sent" and "Bookings" are deliberately absent here** — they were
never `activity_type` values, just `quote_sent_at` and a won transition, and
the tiles above already show them. Mixing them into "activity mix" is a
category error.

**`fetchActivityCounts()` must select `created_at`.** Omitting it made every
`inBucket(a.created_at, …)` compare `undefined`, so two series rendered zero
for every exec at every period — caught only because the tiles directly above
showed the right numbers.

Below: a **Leads assigned** table (open leads, worst-touch-first), and a rail
of **Conversion funnel** (computed bottom-up so it can't contradict the
Bookings tile — both read the same won-count query), **Pipeline owned**,
**Activity log** and **Follow-ups**.

### My Team (`/team`)

**owner + sales_manager.** A card-grid directory, reached from the desktop
sidebar and, on mobile, from an owner-only `.vip-tile` row at the top of
Dashboard (its only mobile path since Home's tile grid was removed).

* **`fetchTeamMembers()` returns every employee including other owners.** It
  used to `.neq('role', 'owner')`, so a co-owner never appeared. The only row
  that must never appear is the **viewer's own**, excluded client-side by id,
  not by role. A `sales_manager` viewer is further filtered to
  `manager_id === employee.id`; an owner row has no `manager_id`, so a
  co-owner never surfaces for a manager.
* **Inactive employees still show**, with a muted "Inactive" pill — deactivate,
  never hide, same as everywhere else in this app.
* Name search and a role filter built from `[...new Set(employees.map(role))]`
  rather than a hardcoded list, so a new role appears as its own chip
  automatically. Labels come from `roles.js`'s `roleLabel()`, never a local map.
* Per-card stats (Open leads, Open pipeline, **Needs attn.** — the sum of all
  5 `computeAttentionBuckets` counts, red at 5+) computed client-side from
  the same shared `fetchLeadsForBreakdown()`. No dedicated per-employee query.
* **`.vip-team-grid` uses `auto-fit`, not a fixed column count** — headcount
  is open-ended, unlike Needs Attention's always-5 buckets. `auto-fit`
  collapses unused tracks so filtering down to one result still fills the row.
* Each card is a `<Link>` to that employee's profile — no `EmployeeLink`
  needed, the whole card is the one click target.

### Team Report (`/team-report`, 2026-10-12)

**Owner, sales coordinator, sales manager** (`canSeeTeamReport` — the route, the
sidebar link after My Team and a phone tile on the Dashboard all read it). The
numbers of the people who work for the viewer, for the periods they tick, as a
briefing on screen and an Excel download. Pure rules: `src/lib/teamReport.js`;
the workbook: `teamReportFile.js`; reads: `teamReportQueries.js`
(`fetchTeamReportData`). The owner's rulings:

* **Periods are TICKED FROM A LIST** (Week / Month / Quarter / Year, newest
  first, gaps allowed, "Show older" adds more). Not a from–to range. The data
  read covers every LISTED period, so ticking never fetches. Ticks are not
  remembered (they're relative to today); the period type, the measures and the
  people UNticked are (localStorage `vip-team-report`, so a new team member
  arrives ticked).
* **Eleven measures**: Scanning / Referral / Architect leads, Calls, Site
  visits, New / Old meetings, Architect meetings, Fresh / Revised RFQs, Order
  value booked. "Other meetings" was dropped at the owner's word; Site visits is
  its own measure.
* **Every figure is an existing rule** — so the report can't disagree with the
  Targets card: calls, both meeting buckets and Fresh RFQs through
  `computeActivityActuals` (Fresh = the RFQ target's rule: once per lead on
  approval, by logging day before the desk), leads through
  `computeSourceLeadsActuals` (current owner, day created — Scanning Leads'
  rule; `computeScanningLeadsActuals` now delegates to it), order value through
  `computeOrderValueActuals` (current owner, day won). Revised RFQs, Site visits
  and Architect meetings are plain tallies by logging day. `teamReport.test.js`
  pins each against its source. **A new measure must reuse a rule, not write one.**
* **Who's on it is the Dashboard's own scoping** (`reportPeople`): the owner
  every exec and manager, plus the BDMs **in a section of their own**, credited
  by "brought in by" (`keyOf` = `bdm_employee_id`, pool leads included) and
  **left out of the team total** (a lead a BDM brought in also counts for the
  exec who owns it). A coordinator their team; a manager themselves first, then
  their reports. Active employees only. Names link to `/employees/:id` only
  where that page would open (owner; a manager's own reports) — plain text for a
  coordinator and for BDMs.
* **Targets sit under the actual** wherever one was set for that person and
  period (`targets` rows for every listed period in one `.in()` read). A total
  target appears only when EVERY ticked period has one — "65 calls of a 40
  target" would set three weeks against one week's target. A Year has no target
  period. A BDM's Architect meetings reads `bdm_architect_meetings`; a salesperson's
  reads `architect_meeting`. Since 2026-10-19 Site visits, Architect meetings,
  Referral leads and Architect leads carry targets too (the Dashboard's target
  metrics); Revised RFQs still has none.
* **The screen**: a choices card (period type, the period chips, People and
  Measures opening in place, Download Excel), the **Summary** table (everyone ×
  measures, totals over the ticked periods; zero is an em-dash except in total
  rows), one person's **period-by-period sheet** (picked by tapping a row or the
  dropdown; "of 40 · 88%" under a targeted figure), and "How these are
  counted". Both tables scroll sideways **inside their card** on a phone with the
  name column pinned (`position: sticky`, `border-collapse: separate`); the
  section labels stick through an inner span, since a row-spanning cell scrolls
  away with the row. Theme section 50, tokens only.
* **The file** (owner's pick of sheets): **Summary**, **one sheet per person**
  (measures down, periods across, a "Target" and "% of target" line under a
  measure only where a target exists), and **About this report** (periods,
  exporter, the notes). Sheet names are made legal and unique (`sheetNamesFor`).
  write-excel-file is imported dynamically, as for All Leads' export. Names and
  counts only — no client phone numbers — so it isn't gated like that export.
* **The notes** say what a figure can't: a still-running period is "so far";
  before September 2026 most of the team wasn't logging in the CRM yet (activity
  exists from April for a few people, so no single start date is claimed);
  import-dated leads and wins are counted and footnoted (`hasImportDate`,
  `hasImportWinDate` — the popups' own tests), never hidden.
* **Verified 2026-10-12** as the owner (desktop and 375px, light), the test
  coordinator (375px dark, 1280px) and the test manager (375px, 1211px):
  Vishal Kumar's 209 calls / 18 site visits / 13 old meetings / 4 revised RFQs /
  6 scanning leads over 21 Sep–18 Oct, the BDM's 14 architect meetings, and
  October's Fresh RFQs and order value per exec all matched independent queries;
  the test exec read the same through the coordinator's and the manager's RLS;
  week 37–38 targets showed (calls 155 of 250 = 62%). The workbook was written
  by write-excel-file/node from the real modules and read back with openpyxl
  (frozen header + name column, ₹ format, target lines). **Not observed:** a
  real download in a browser, nor the file opened in Excel itself.
* **Known data issue, left for the owner:** lead #1499 is won at an order value
  of ₹1 (the BDM's own lead) — the BDM row reads ₹1.

### My RFQs (`/my-rfqs`, `MyRfqs.jsx`, 2026-12-23)

**Sales executive and sales manager** (`canSeeMyRfqs`; Tostem only): a sidebar
link, and on a phone a tile on the Dashboard only (owner's choice). Three
sections: **Needs you** (per open lead, its newest RFQ when sent back with
nothing re-logged, or quoted and not sent to the client — `rfqBackWithExec`,
without Needs Attention's wait), **With the desk**, and **History** (every
finished RFQ; All / Quoted / Sent back / Withdrawn). A manager switches My RFQs
/ My team. Actions: **Mark quote sent** (the lead owner's own rows only) and
**Withdraw** (`canWithdrawRfq`). Scope is RLS; the split is `src/lib/myRfqs.js`;
rows are the desk's `RfqQueueRow`. Verified with sample data only (375px and
1280px); not yet as a signed-in exec or manager.

### Follow-ups (personal + owner-assigned reminders, with push)

> ⚠️ **SUPERSEDED by `FOLLOWUPS.md` (repo root).** Read that file before
> touching anything that creates, shows, completes or counts a reminder. Its
> rebuild **shipped** (commit `d484c58`, 2026-08-22): one create path,
> `open`/`done`/`cancelled` status, `leads.next_followup_date` trigger-derived,
> "Log activity & close" as the primary completion, and a reschedule re-arms
> the push via a trigger. Where this section disagrees with it, it wins.
>
> **Architect follow-ups (BDM Step 7):** a lead-less follow-up on an
> architect/firm party is completed the same way — `logActivityPathFor(f)`
> (`followUpQueries.js`, THE one builder for that link) sends it to
> `/activity?type=architect_meeting&party=<id>&followup=<id>`, and Architect
> Meeting's Next follow-up saves `activity_type = 'architect_meeting'`.
>
> **Owner's rulings, 2026-09-16** (all in `followUpQueries.js`):
> - **"Log activity & close" only on a reminder the viewer may close by
>   logging** — `canCloseByLogging`: their own, or any team row for a
>   coordinator (who logs in the exec's name). Never an owner (no
>   `/activity`), never a manager on a rep's reminder (the activity would be
>   credited to the manager). Any list holding other people's reminders
>   passes it as `FollowUpList`'s `canLogActivityFor`. `ActivityLog` also
>   closes `?followup=` only if it's assigned to the credited employee.
> - **The assignee can't cancel a reminder someone else assigned**
>   (`isCancelBlockedForViewer`; they can still complete or reschedule it).
>   The real boundary is a trigger in `migration_followups_cancel_rules.sql`.
> - **Winning or losing a lead cancels its open reminders** (same migration),
>   reason "Lead marked won/lost". Reopening the lead doesn't reopen them.
> - `?followup=` closes the reminder **only if the activity is on the same
>   lead (`?lead=`) or architect (`?party=`)** — `followUpAnchorMatches` in
>   `ActivityLog`, with a note before saving and a warning after when it
>   won't. A real close says "Reminder closed." on the success card.
> - **Taking a lead off hold cancels its open hold review** ("Lead taken off
>   hold"), same trigger as won/lost. The hold review is still identified by
>   `activity_type = 'other'` + title `On hold%`, in both the trigger and
>   Lead Detail's `holdReview`; change one, change both.
> - **Lead Detail lists the lead's reminders** (`LeadFollowUpsCard`, main
>   column between Products in scope and Remarks — owner's placement):
>   open ones with every action, closed ones behind "Show closed (N)", no
>   card at all when there are none. Its "Log activity & close" is gated on
>   `canLogActivityHere && canCloseByLogging`. Every write goes back through
>   `handleFollowUpSaved`, which upserts and re-derives the lead's date.
> - "on hold · resumes {date}" reads **the hold review's** due date, not
>   `leads.next_followup_date` (the earliest of *any* open reminder).
> - A list that won't show a just-saved reminder (Today screens, the team
>   panel) says so with `reminderSavedMessage`.
> - `status` is fetched **descending** (open → done → cancelled);
>   `compareFollowUps` is the same order client-side.

`follow_ups` (self-service reminders, not tied to logging an activity) plus
`push_subscriptions` (one row per browser/device). Required on the form: a due
date. Optional: a linked lead, type, time, notes. **No title anywhere (owner,
2026-12-26)**: rows, the day sheet and the push show who it's about, the type
and the notes. `follow_ups.title` is still written (required column, and the
hold review is found by it) but never shown. **The create form
(2026-12-26, owner's rulings; theme section 61, `.vip-nf`)** reads Lead → Type →
When → Time → Notes, opens inside the card, and is the same on every
mount. Date buttons show the day they land on; time is 12 pm / 3 pm / 5 pm /
Other (none = 10 am). The stored title is written from the type and lead
(`followUpTitle.js`); a type can be picked with no lead.

* **`FollowUpForm`/`FollowUpList`** are the shared create form and row list,
  reused by all four surfaces. Date presets come from
  `followupDates.js`'s `FOLLOWUP_OPTIONS`/`followupDateFor`.
  - **Linking is by lead, picked explicitly.** It used to be a party picker
    whose most recent lead was silently resolved behind the scenes, so a
    party with no lead linked nothing and a party with several linked
    whichever was newest. `party_id` is still written, derived from the
    chosen lead. The lead stays optional.
  - If a lead is linked, saving **also** sets that lead's
    `next_followup_date`, so this doesn't create a second out-of-sync
    "when's the next touch" field.
  - `FollowUpList` names the linked lead through the same `leadName.js` chain
    as everywhere else; `FOLLOW_UP_SELECT` embeds `leads(...)` for that.
  - Activity type reuses `ACTIVITY_TYPES` plus `other`, not a parallel
    taxonomy.
* **Four mounts:** Home ("Your reminders", locked to yourself),
  EmployeeProfile ("+ Assign follow-up", locked to that exec — the real
  owner-to-exec entry point, showing "Assigned by {name}" when `created_by`
  differs from `assigned_to`), `LeadQuickActions` (lead preset, assigned to
  the lead's owner), and `TeamTodayPanel` (coordinator to team exec).
* **Profile** shows this device's `Notification.permission` state and a
  checkbox toggling its push subscription.
* **`NotificationPrompt.jsx`** — a one-time dismissible banner, necessary for
  discoverability: without it push never fires for anyone who doesn't
  independently find the toggle buried in Profile.

**`todayISO()`/`toISODate()` in `followupDates.js` are the one place this app
computes "today" as a date string.** Import them; never write
`new Date().toISOString().slice(0,10)` again — `toISOString()` converts to
UTC first, so between midnight and 05:30 IST it returns *yesterday*. Three
files had each hand-rolled their own identically-broken copy.

**Push delivery:**

* `pushSubscription.js` wraps the browser's `Notification`/`PushManager` APIs
  and upserts/deletes the matching `push_subscriptions` row keyed on
  `endpoint`, so a device re-subscribing updates rather than duplicates.
* **`vite.config.js` uses `injectManifest`, not `generateSW`**, specifically
  because `generateSW` can't add custom event listeners. `src/sw.js` is a
  real checked-in worker carrying the `push`/`notificationclick` handlers.
  Since the precache was removed, **push is the only reason it exists**.
* The Edge Function uses the `service_role` key — the one legitimate place in
  this app that reads across every employee's rows, since a cron job has no
  `auth.uid()`. It stamps `notified_at` only once a send was actually
  attempted (an employee with no subscribed device is retried next run, never
  silently marked notified), and prunes any subscription a send 404/410s
  against. `due_date`/`due_time` have no timezone, so it treats them as IST
  explicitly, defaulting to **10:00** (owner's ruling, 2026-12-17). **An
  overdue reminder nags once a day at that same time of day** (its own
  `due_time`, else 10:00) — `dueInstantToday()` anchors it to today. It used to
  compare against the stale due date, so every overdue reminder became eligible
  on the first cron run after IST midnight and the whole company got a burst of
  "Nd overdue" pushes at ~12:05 am. **Reminders are timed (their own time, else
  10:00). Assignment, RFQ, BDM and pool pushes go out the moment their row is
  written EXCEPT during quiet hours, 11 pm – 8 am IST (owner's ruling,
  2026-12-17; first said "any hour", then asked for quiet hours after the
  midnight pushes).** `isQuietHours()` gates the whole `drainAssignments` call, so
  the browser's instant call after a reassignment is held too; the rows stay
  unsent and the first run after 8 am delivers them (a night's wait is far inside
  the 48-hour expiry). **Reminders are NOT held** — they carry a time the person
  chose. Tune `QUIET_START_HOUR` / `QUIET_END_HOUR` in the function.
* **⚠️ A row nobody can deliver must never sit in the oldest-first batch
  (outage, 2026-11-26 → 2026-12-17).** `drainAssignments` takes the 50 oldest
  unsent `notifications`, and a row for someone with no subscribed phone is left
  unsent on purpose. Four people (Vishal Kumar, Raghav Gupta, Vipul Sharma,
  Aanchal Tripathi) never subscribed, their rows reached 50, and from then on no
  assignment / RFQ / BDM / pool push reached ANYONE — Harjot had 49 unsent
  `rfq_new`, Harpreet 30 `rfq_approved`, both with a phone. Reminders ran on
  their own drain and were fine. Fixed in the function: rows older than
  `ASSIGNMENT_MAX_AGE_HOURS` (48) are stamped handled without a push, and the
  fetch is restricted to employees who have a `push_subscriptions` row. **A new
  notification drain must do both**, and the in-app card (reads `seen_at`, not
  `notified_at`) is what keeps an expired or undeliverable one visible.
  Pushes now go out `urgency: 'high'`, and a failure other than 404/410 is
  logged (`push failed: employee …, status …`) — check the function's logs
  before guessing why someone missed one.
  **Not done:** re-saving a phone's subscription when the app opens (a phone
  whose push address changed stays unreachable until its owner toggles
  Notifications in Profile), and unsubscribing on logout (a shared phone keeps
  its previous owner's subscription). Both touch `push_subscriptions` RLS, which
  is own-row with no owner exception, so a naive upsert onto another person's
  row would fail — design it before building it.
* VAPID public half lives in `.env` as `VITE_VAPID_PUBLIC_KEY` (safe
  client-side, that's the point of VAPID); the private half is a Supabase
  Edge Function secret, never committed.
* **Test via `npm run build && npm run preview`, never `npm run dev`** — no
  service worker registers under `dev` at all, so everything SW-dependent is
  inert there.

**Not verified against a real device:** the full "grant permission → receive a
push on a locked phone" path.

### Lead assignment notifications (`notifications` table)

When a lead changes hands the person **receiving** it is told, on their phone
and in the app. **Only the new owner** (the owner's choice over also telling
the previous one), and **reassignment only** — creating a lead for somebody,
which a coordinator does routinely, deliberately does not fire this.

* **The row is written by a Postgres trigger, never by app code.**
  `owner_employee_id` is written from `LeadQuickActions`, from hand-written
  SQL, and from the Supabase table editor; the first call site anyone forgets
  is a rep who is never told they own a lead.
* **Bulk reassignments must opt out**, or one UPDATE touching 200 leads sends
  200 pushes: wrap them in
  `SET LOCAL app.skip_assignment_notifications = 'on'` (`SET LOCAL`, so it
  expires with the transaction). The Edge Function also caps itself at 50 per
  run, so a forgotten opt-out is a trickle someone can stop rather than a
  phone that won't stop buzzing.
* **`notified_at` and `seen_at` are independent.** The first means a push
  went out; the second that the recipient acknowledged it in-app. A rep who
  denied permission never gets a `notified_at` and must still be able to
  clear the card.
* **`notifications` has no INSERT policy for anyone**, and `REVOKE ALL` runs
  before its grants — a client that could insert here could fabricate a "you
  have been assigned a lead" alert for a colleague. SELECT/UPDATE/DELETE are
  own-row with **no owner-role exception even on read**. `service_role` is
  granted explicitly, without which the Edge Function fails with a plain
  "permission denied".
* **Delivery is instant AND scheduled, deliberately both.** The existing
  reminder Edge Function gained a second drain, so this needed no new cron.
  `LeadQuickActions` also calls it with `{ only: 'assignments' }` the moment a
  reassignment succeeds. **That call is never awaited and its result never
  read** — the lead has already changed hands, the cron is the guarantee, and
  a slow function must not hold up the UI. The two racing is harmless: the
  drain is idempotent.
* **⚠️ A browser-invoked Edge Function needs CORS headers; a cron-invoked one
  does not, and the two look identical in the source.** supabase-js sends an
  `Authorization` header, which makes the call cross-origin and therefore
  **preflighted with OPTIONS**. The first deploy had neither
  `Access-Control-Allow-Origin` nor an OPTIONS branch, so the instant call
  never happened at all. **The OPTIONS branch must return before any work is
  done**, or every browser call runs the drain twice. Origin `*` is
  deliberate: the function verifies a JWT, and even a caller holding one can
  only ask it to flush notifications a trigger already decided to create.
  It failed safe — the scheduled run still delivered everything minutes later
  — which is the design working rather than luck.
* **`AssignedLeadsCard` is not a nicety.** Push is the only signal that
  reaches a pocketed phone and the easiest to never receive: a rep who
  declined the permission gets nothing, and **on iPhone web push does not
  work at all unless the CRM is installed to the home screen**, which is most
  of this team. It is mounted **inside `TodayGreetingHeader`**, not by each
  Today screen — four call sites is exactly the drift this codebase keeps
  paying for, and a fifth Today screen would ship without it with nothing
  failing to say so. It returns null when empty, so no screen pays for it
  otherwise. Teal, not amber or red: being handed a lead is work arriving,
  not an alert.
* `src/sw.js`'s push handler passes `tag` (repeats about one lead collapse
  into a single banner) and `requireInteraction` through. Both are undefined
  for a reminder, so reminders behave exactly as before. iOS ignores
  `requireInteraction`, which is the other half of why the in-app card exists.
* **`src/lib/selfAssignTest.js` is OFF and should stay off.** "Reassign
  owner" offers `fetchActiveSalesExecs()`, which is `CARRIES_OWN_LEADS` only,
  so an owner is correctly absent — which also leaves them no way to test a
  push on their own phone. `withSelfAssignTestOption` appends the logged-in
  owner to that one dropdown; `SELF_ASSIGN_TEST_ENABLED` is the whole switch.
  **It is kept rather than deleted**: re-deriving *why* an owner is excluded
  is the expensive part, not the six lines. Its test reads the flag rather
  than assuming a value, so the suite is green in both states.
  Turning it on does not make the owner a rep — they still don't appear in
  the heatmap, Day Review, targets, ranking or All Leads' owner filter, so a
  lead parked there is invisible to every per-rep report until handed back.
* **Unexercised:** the `app.skip_assignment_notifications` suppression, and
  the whole feature for any role other than `owner`.

### ActivityLog (`src/pages/ActivityLog.jsx`)

`/activity` — **not the owner** (exec, coordinator and manager). Owners don't
do field work; they see every rep's activity through Dashboard and a lead's
timeline. `LeadDetail` hides "Log activity" from a `canEdit` owner for the
same reason. A sticky Log footer at mobile widths, named for the picked type
(brand v2 layout: see Brand v2 rollout, screen 7).

Tap one of 8 `LOGGABLE_ACTIVITY_TYPES` — Site Visit, Call, Client Meeting,
Architect Meeting, RFQ Raised, Design Sheet, Office Day, Booking Update. That
list's declaration order **is** the on-screen order, grouped so field and
meeting work sit together and paperwork sits together.

#### One grammar for every type: what happened, then what's next

Every branch reads **type → anchor → type-specific facts → Notes → [hairline
rule] → Next follow-up → "What's the follow-up for?"**. Office Day is the one
exception and needs none of it.

Reps were mixing up the two free-text boxes. **Three things caused it, and
fixing only the order would not have worked:**

- **The future question used to be asked first**, so the first box a rep hit
  collected the story of the call regardless of its label.
- **The follow-up note was the better-explained field.** It carried a
  concrete placeholder while Notes had `"Short note"`. **Whichever field is
  explained best is the one that gets filled in** — keep the two placeholders
  equally specific.
- **That placeholder taught the confusion**, reading as a next action
  followed by something that had already happened. `NOTES_PLACEHOLDER` and
  `FOLLOWUP_NOTE_PLACEHOLDER` are now one teaching device: the same subject
  written once in past tense and once in future. **Don't reword one without
  the other.**

**`FOLLOWUP_NOTE_PLACEHOLDER` must stay short, and that's a measurement, not
taste.** It renders in a single-line `<input>`: the fuller sentence this
started as measured 575px against 316px of available width at 375px, so more
than half was invisible on exactly the phone this form is built for. A
placeholder cannot wrap. Re-measure if it grows.

The follow-up pair sits in one `nextStepBlock` **defined once** near the top
of the render and spread into all three branches — it used to be copy-pasted
three times.

**Since brand v2 the rule is `.vip-la-next`'s top border, inside the white
form card**, so `--vip-line-soft` reads correctly there. (Before, the form sat
on the page background, where that token was invisible and `.vip-next-step`
used `--vip-line` instead.)

#### Anchoring

Every type except Office Day and Architect Meeting shows `LeadSearchSelect`,
scoped to the acting employee's own leads. Office Day skips the anchor step
entirely (matching the loosened `activity_needs_an_anchor` CHECK); Architect
Meeting anchors on a party instead.

**`?lead=<id>` preselects a lead on load**, collapsing the anchor step to the
"Logging on" card with a "Change" link rather than showing the picker. "Log
another" restores that preselection rather than clearing it, since a
rep logging a Site Visit then a Call against one lead is the common case.

**Party is not a fallback anchor.** Site Visit and Booking Update used to
accept "lead, party, or both", which silently hid Next follow-up / Order
value / Site stage — all of which write onto a lead — with no way to fill
them in. `activities.party_id` is now only ever set for Architect Meeting —
**and, narrowly, for a BDM's Call** (see the Business Development Manager
role section's `canAnchorOnArchitect`). Every other type, and every other
role on Call, stays lead-only — this is a role-gated exception, not a
reopening of the old rule.

#### Per-type fields

* **Site Visit** — lead → **Site stage** (preset + "Other…", shown only once
  the lead has a linked site, so a lead with no site shows nothing rather
  than a meaningless control) → **Accompanied by** (see below) → Notes →
  Next follow-up. Site stage is synced to the
  lead's current stage by its own effect and, on submit, writes
  `sites.site_stage` in a separate UPDATE — **skipped entirely if the value
  didn't change**, so picking a lead and submitting never fires a no-op write.
* **Client Meeting** — a **required** Site/Office tap-select
  (`meetingLocationOptions.js` → `activities.meeting_location`), directly
  under the lead picker and ahead of the follow-up/order-value fields, which
  are about the deal rather than the meeting. It renders via
  **`.vip-choice-row`, not `.vip-choice-grid`** — two options split evenly,
  where the grid's `repeat(4, 1fr)` would leave two quarter-width buttons.
  `resolvedMeetingType` (see Meeting buckets) is computed **once beside
  `canSubmit`**, not again inside `handleSubmit` — the bucket the form
  PROMISES in its hint and the one it WRITES have to be the same, or the
  confirmation lies.
* **Architect Meeting** — its own `PartySearchOrCreate`
  (`typeOptions={['architect', 'firm']}`, so the Type dropdown does show
  here) labelled "Architect name", then **Firm** (optional, shown **only when
  the picked party is an individual `architect`** — a `firm` party already
  *is* the firm), Notes, Next follow-up. Firm is gated on the selected
  party's own `party_type`, not the picker's dropdown, so it's correct for an
  existing party too. It's `key`'d on the architect's id with
  `initialSelected={architect.firm}`, so **picking a known architect brings
  up their firm on its own** — the behaviour the feature exists for.
  There's no lead, so "Next follow-up" creates a real `follow_ups` row via
  `createFollowUp` (`activityType: 'other'`, since the literal
  `'architect_meeting'` isn't in that table's CHECK) rather than a second
  reminder mechanism.
  **Its `notes` deliberately does NOT fall back to the activity's own
  notes.** It used to, so a rep who left the follow-up note blank got the
  story of the meeting they had just had copied into the reminder for the
  next one — the app performing, at the data layer, exactly the mix-up the
  form's ordering was reshaped to prevent. Blank stays blank.
* **RFQ Raised** — sets the lead's `rfq_raised`/`rfq_raised_at`, and is
  classified **Fresh or Revised at the moment it's logged**
  (`src/lib/rfqKind.js`). The first RFQ on a lead is fresh; one logged when
  the lead is already at `rfq`/`quote_submission`/`negotiation`/`won`/`lost`
  is revised. For an `on_hold` lead it uses the stage it actually *paused*
  at, not the literal `on_hold`, which has no funnel rank.
  **No retroactive classification** — everything logged before this keeps
  `rfq_kind = NULL`.
  **A Fresh RFQ the Production Executive sent back is set aside — its
  corrected version is Fresh again, not "R1"** (owner's ruling, 2026-10-09).
  The question is not "has an RFQ been logged before" but "does an earlier
  one still STAND": `hasStandingPriorRfq` (`rfqKind.js`) skips an earlier RFQ
  whose desk row is `sent_back` **from `technical`**, and `ActivityLog` feeds it
  from `fetchPriorRfqsForKind` (two plain reads — the lead's RFQ Raised
  activity ids + its `rfqs` rows). So it stays Fresh through a second and third
  send-back, until one passes. **Deliberately only a Production send-back:** one
  Estimation bounced had already passed (the lead has moved on, so its
  correction is a real revision), and an RFQ the exec withdrew still counts as
  prior. An earlier RFQ with no desk row (pre-desk, or logged while the switch
  was off) always stands. The rest follows from the kind with no extra rule:
  the desk label reads `kind` first (`revisionLabel` — a fresh RFQ is never
  "R1"), `rfqs.revision` counts only the earlier RFQs that stood
  (`rfq_from_activity()`, `migration_rfq_fresh_after_send_back.sql`, so the
  first real revision after the corrected one is R1), and Lead Detail's
  **Fresh RFQ date is the corrected one's** (`summariseRfqHistory` takes the
  lead's desk rows; if every fresh one was sent back it shows the latest
  attempt). The RFQ target was already right — approval credits "the fresh
  one it corrects" — and is unchanged.
  **A new RFQ REPLACES the one still waiting at the technical check** (owner's
  ruling, 2026-11-30 — six times since launch a second RFQ was logged while the
  first waited, putting both in the queue with the second reading "R1").
  `rfq_from_activity()` withdraws any `with_technical` RFQ on the lead
  (`migration_rfq_replace_waiting.sql`); RFQs past the check are untouched. A
  replaced RFQ never passed, so it is set aside like a technical send-back (the
  replacement of a Fresh one is Fresh; revision numbers skip it). **No column
  records it:** replaced = withdrawn, never approved, and `withdrawn_at` equals
  another RFQ's `raised_at` on the lead (one transaction) — `isReplacedRfq`
  (`rfqKind.js`) and the SQL read the same three facts; a hand withdrawal still
  counts as prior. Log Activity says "…is still at the technical check. Logging
  this one replaces it." before saving (desk on only), the success card says it
  was withdrawn, and Lead Detail's RFQ card reads **Replaced**.
  **A fresh RFQ auto-advances the lead to RFQ Raised**, writing a real
  `stage_history` row alongside the `leads` update (`changed_by` the real
  actor, which matters when a coordinator logs on an exec's behalf). It
  **never** fires for a revised RFQ or an `on_hold`/`won`/`lost` lead —
  silently resuming a paused lead or reopening a decided one as a side effect
  of logging an activity would contradict this app's own reason-gating. A
  hint above the button says so before the rep submits.
  **Only fresh RFQs count toward the RFQ Raised target** (the owner's ruling
  — a revision is real work, but not toward that quota); an untagged legacy
  row still counts. `ActivityCountsCard`'s raw tally is deliberately **not**
  filtered: "how much RFQ paperwork happened" and "how much fresh RFQ quota
  was hit" are different questions.
* **Booking Update** — an optional `order_value`, labelled **"Order value
  without GST" here and only here**, at the owner's direction. It's the same
  column; every other screen still reads plain "Order value". Don't "fix" the
  others to match without asking.
* **Office Day** — **What did you do?** (textarea, required) → **Time range**
  (From/Till, both required) → Notes. All three gated by `officeDaySatisfied`;
  Office Day used to save with nothing filled at all. **Till must be strictly
  after From**, which also blocks the equal case — a zero-length office day is
  a typo too. Compared as plain strings, since `<input type="time">` always
  yields zero-padded `"HH:MM"`, so lexical order is clock order and there's no
  `Date` and no timezone to get wrong. Deliberately **not** a DB CHECK: a
  constraint violation would surface as an opaque Postgres error on a form the
  rep can't argue with. The intended consequence is that an office day
  spanning midnight can't be logged as one entry.
  `work_summary` is its own column, not folded into `notes` — the screen asks
  both questions separately, so merging would make either unreadable alone.
  The old "Leads generated" input is gone, but `activities.leads_generated` is
  **deliberately not dropped**: entries logged while it existed are real, and
  the log drill-down still falls back to them.
* **Client Meeting and Design Sheet** fall into the generic branch and needed
  no code in this file. **The owner will specify further fields later —
  don't add any without asking.** Client Meeting is targetable; **Design
  Sheet is not** — it's a deliverable following from work already done rather
  than outbound effort a rep gets a number for, the same reasoning that keeps
  Office Day and Booking Update out.

#### Accompanied by (Site Visit, Client Meeting, Architect Meeting)

A colleague — typically a manager at a negotiation — often goes along on a
lead they don't own, and can't log against it. **The lead's owner logs it
once and tags them** (`activities.accompanied_by`, one person, every active
employee minus the credited one — the owner's rulings, 2026-09-18).
`ACCOMPANIABLE_ACTIVITY_TYPES` (`activityTypes.js`) is the one list; the
field (`accompaniedByField`, defined once), the type-switch reset and the
insert all read `offersAccompaniedBy`. The insert also refuses to tag the
credited employee (a coordinator can switch "Who is this for?" onto the
person already picked).

**It counts for both people** (owner's ruling, 2026-12-23, replacing "shown,
never counted"): the colleague gets the activity in every activity figure and
target (Today, Day Review, Dashboard and its popups, targets, Sales Exec
Profile, Team Report, BDM targets), as does whoever logged it, and **team and
company totals count it twice** — they are the sum of everyone's. In lists it
keeps the "Accompanied" tag and "with {name}"; the lead's name is plain text,
never a link, since they still can't open that lead.

* **Read only through the `accompanied_activities()` RPC**
  (`migration_accompanied_activities.sql`, SECURITY DEFINER), never an RLS
  policy. A permissive `accompanied_by = me` SELECT policy would leak these
  rows into every existing query that counts what RLS returns, crediting the
  colleague with the meeting. The RPC returns type, time, logger's name and
  the naming fields only (no notes, no values) and re-applies
  `hide_test_accounts` itself, since DEFINER skips RLS. Visible to the
  colleague, an owner, and the colleague's coordinator/manager.
* **Any figure that reads `activities` must add these rows**:
  `addAccompanied()` / `fetchCountedAccompanied()` (`accompaniedQueries.js`)
  credit each to the colleague (`employee_id` = theirs, id `acc{n}`); the Day
  Review does the same from its `accompanied` array (`scopeToEmployee`'s
  `counted`). Architect profile and firm page figures are about the meeting,
  not a person's count, and deliberately don't add them.
* **Fails soft** — an RPC error is treated as "none", so the app can run
  ahead of the migration.
* **Known gap:** the owner, a coordinator or the BDM can be tagged, but none
  has a personal activity surface for it to appear on (no Home recap, no Day
  Review row, no Sales Exec Profile). The tag still shows on the lead's own
  timeline ("with {name}").

#### A manager on a team member's lead (2026-10-07)

A sales manager sometimes makes the visit or meeting in place of the exec who
reports to them. They can now record their own activity against **any lead in
their team** — Lead Detail's "Log activity" (both widths, one flag) and Log
Activity's picker, which searches their own leads and the team's in one list,
each team lead tagged "{owner}'s lead" (`LeadSearchSelect`'s `showOwner`; RLS
hands a manager exactly own + team, so `allLeads` is that list). The owner's
four rulings:

* **It is the MANAGER'S activity** — `employee_id` is theirs, it counts toward
  their numbers, targets and Day Review. **Not** entry on behalf (no "Who is
  this for?", the rep is never credited). It needed no new write policy:
  `own_data_or_owner_role_insert` only checks `employee_id`.
* **The lead's exec sees it, and it counts as a touch** — a lead their manager
  visited yesterday must not read "14 days silent" on the exec's own Today. It
  **never counts toward the exec's own numbers**, which is why it is NOT an RLS
  policy: that would put the row into every query the exec runs, and several
  count whatever RLS returns (Activity counts, the KPI sparkline, the
  Activities logged popup). `activities` RLS is untouched. The only path is
  `manager_activity_on_team_leads()` (`migration_manager_team_activity.sql`,
  SECURITY DEFINER, re-applying `hide_test_accounts`): rows logged by **the lead
  owner's manager** (`employees.manager_id`), handed to the lead's exec and to
  that exec's coordinator — nobody else. **Both** `last_activity_per_lead()` and
  `leads_needing_attention()` UNION it in (they stay INVOKER), so every stale
  colour, All Leads' recency, the Needs Attention queue and the silent-quote
  rule follow with no client change. `fetchLeadDetail(id, withManagerActivity)`
  merges it into the lead's `activities` for `seesManagerActivityOnLeads` roles
  only (`shapeManagerActivityRow` / `mergeManagerActivity`, tagged `viaManager`),
  so the timeline, Last touch and the RFQ summary read it with no special case.
  It follows the **reporting line**, not the date: an exec moved to another
  manager stops being handed the old one's rows (same "follows the person" rule
  as a coordinator's team view). **A fetch of the shape
  `useCachedQuery(key, () => fetchLeadDetail(id, flag))` must keep its extra
  argument a plain boolean** — `cachedQueryShape.test.js` rejects an object.
* **`loggingOnTeamLead` (ActivityLog) is the ONE flag** for "a manager, on a lead
  that isn't theirs". Everything that would write onto the lead stands down,
  because `enforce_manager_lock()` permits only stage / follow-up / order value /
  owner and `sites` UPDATE is creator-or-owner: **Site stage is hidden** (Site
  Visit) and not written; **RFQ Raised's products are still asked** (the desk
  needs them) but saved **on the RFQ only** (`activities.rfq_product_ids`) — the
  lead's own product list stays the rep's, and the field says so; with the desk
  off the lead's `rfq_raised`/`rfq_raised_at`/stage are not written (a warning
  says so — one refused column would sink the whole UPDATE). **Booking Update's
  order value is still written** — it is on the lock's allowed list.
* **The "Next follow-up" reminder goes to the lead's OWNER**, not the manager —
  the rule `LeadQuickActions`' "Set follow-up" already follows (the rep carries
  the relationship; it is their device the push should reach). `createdBy` stays
  the manager, so the row reads "Assigned by". The field's hint says so.
  `?followup=` still closes a reminder only if it is assigned to the credited
  employee, so a manager can't close a rep's reminder by logging.

**Verified (2026-10-07):** the database half as real sessions —
`Schema/verify_manager_team_activity.sql` T1–T10 all PASS (manager inserts and
reads back; the exec and coordinator still read 0 activity rows through RLS;
both are handed the row by the function; a 30-day-stale lead stops being stale
for both; an exec moved off that manager is handed nothing). The manager's
screens were driven in the browser (Lead Detail's button at 375 and 1280px, the
picker, the three form variants, no horizontal scroll).
**A real submit, as the test manager `sm` on the test exec's lead #443** (Site
Visit + notes + Next follow-up): activity 4479 landed with `employee_id` = sm
(not the exec) and no warnings; follow-up 1554 was `assigned_to` the exec,
`created_by` sm; the lead's derived `next_followup_date` followed; **the site's
stage stayed "Plaster"** (the hidden field wrote nothing). The manager's and the
owner's Lead Detail both show the row in the timeline, the health pill went
"Needs attention · 47d" → "Active · 0d", and the owner still gets no "Log
activity" on a lead.
**Lead Detail's "Last touch … by {name}" used to print the lead OWNER's name
whoever made the touch** — true while only the owner (or a coordinator logging in
their name) could log on a lead; the manager's visit read "by exec". It now names
the latest activity's logger when that activity IS the latest touch
(`lastTouchBy`); a later stage change, and a coordinator's on-behalf entry
(`employee_id` = the exec), still read as the owner's.
**The exec's and the coordinator's own screens, as real sessions (2026-10-07):**
RLS returned 0 activity rows on the lead while `manager_activity_on_team_leads()`
returned the manager's; each lead page showed the row in the timeline, "Last touch
0d · by sm" and an "Active" pill (it had read "Needs attention · 47d"); the lead
left the stale list on both Todays. **Whose count goes up: the manager's, and
only the manager's.** `sm`'s Today read Activities 1 ("0 calls · 1 visits"),
Leads touched 1; the exec still read 9 rows over 60 days, all their own; the
coordinator's team panel read the exec at 0 and the team total at 0. The test
rows were deleted afterwards from an owner session (switch on, then off) and lead
#443 read back exactly as before (follow-up date null, site stage "Plaster").

#### Change lead stage (optional, 2026-12-23)

A dropdown above Next follow-up on every lead-anchored activity, default "Keep
at {stage}". **Pipeline stages only** (owner's choice): On hold, Won and Lost
ask for more and stay on the lead page. `loggingStageOptions`
(`stageProgress.js`) applies the lead page's own rules — forward only except a
coordinator, the RFQ desk gate, nothing on a won or lost lead — so a role with
no legal move sees no field. The pick is written after the activity, as its own
`leads` update plus a `stage_history` row, and beats the desk-off RFQ
auto-advance. A meeting's Old/New bucket is still decided by the stage BEFORE
the change.

#### Rules that hold across every type

* **Switching activity type clears every type-specific field group**, and so
  does "Log another activity" — so a required value typed and then abandoned
  can't be written by a form that never showed it.
* **Lead/site/follow-up side effects run as separate calls after the
  `activities` insert succeeds.** A failure in any surfaces as a warning on
  the success screen without blocking the activity from being logged.
* **Not in scope here:** lead stage changes beyond the RFQ auto-advance
  (that's Lead Detail's job), and browsing past activities.

#### The architect → firm tree

A firm is a real `firm` party, not a typed label, so it can be walked both
ways. `partyQueries.js` owns all of it — `PARTY_COLUMNS`, `attachFirms`
(resolve `.firm`) and `setPartyFirm` (the one writer, owning the
no-op-when-unchanged case and the silent-RLS-rejection warning). Three screens
use it: Architect Meeting, New Lead, and Lead Detail's Contacts.

**`parties.firm_name` is legacy text, still read only as a fallback.** Nothing
writes it. A display that reads the link and a display that reads the fallback
look identical when the two agree — so verify with an architect whose stored
`firm_name` and linked firm **differ**.

**⚠️ PostgREST cannot embed a self-referencing FK by column hint — use two
queries.** The same FK describes both directions, and
`parties!firm_party_id(...)` **silently resolves the REVERSE one**, returning
an empty array for an architect whose link is genuinely set, with no error at
all. The constraint-name form fails outright with `PGRST200`. `attachFirms()`
selects `firm_party_id` and resolves those ids in one bounded follow-up query
instead — the same "two plain queries beat one fragile piece of PostgREST
syntax" reasoning `searchQueries.js` already documents.

### Dashboard (`src/pages/Dashboard.jsx`)

One page at `/dashboard` for every role. Role branching is one derived
boolean, **`seesOthersData`** — reuse it; don't write a fresh role check.

**`isOwner ? … : …` is the recurring bug shape on this page.** The
"not an owner means a rep" assumption shipped repeatedly: the Leads header
said "My leads" to someone who owns none, Reports said "Your performance",
drill-down eyebrows carried the coordinator's own name, and
`sourceOptionsForRole` hid a coordinator's own team's Lixil and referral
leads. Related: `employees` comes from `fetchActiveSalesExecs()`, which
returns **every** rep in the company (RLS on `employees` is deliberately
open), so **scope it once at that fetch** and let the Day Review table, the
per-exec breakdowns and All Leads' owner filter follow. Don't re-add a
per-consumer role check.

**No in-page tab buttons.** `activeTab` (`'reports' | 'leads' | 'followups'`)
is driven purely by `?tab=` — `?tab=leads` reaches All Leads, `?tab=followups`
the Follow-ups tab, anything else means Reports. `LeadsListCard` fetches
independently of the Reports effects, since it isn't date-range-scoped.

**Reports-only fetches are gated on `wantsReports`**, a latch set the first
time Reports is actually shown (read off `searchParams`, since `activeTab` is
still `'reports'` on the first render). Before, `?tab=followups` fired every
Reports query too, and the manager's Follow-ups query timed out in the crowd.
`fetchLeadsForBreakdown` has its own `wantsBreakdown` latch because the Leads
tab's header reads it. **A new Reports fetch effect must check `wantsReports`.**

**A `sales_manager` gets a page-level My / Team switch**, defaulting to My,
applied **once** to the fetched rows (`all*` state + scoped `useMemo`s) rather
than taught to twelve cards. `inScope()` returns true immediately unless the
viewer is a manager, so it's an exact no-op for the other three roles.
`seesOthersData` follows the **switch**, not the role.

#### Pipeline / deal value (`src/lib/pipelineValue.js`)

**The canonical "how much is this lead worth" figure.** At least nine call
sites each hand-rolled their own version before this existed, and they drifted
into different numbers on screen at the same moment for one concept.

The rule: `order_value` is only ever written once a deal is booked, so for a
lead that is **still open** (not `won`/`lost`) `order_value` is deliberately
ignored even if present, and the lead is worth its latest `quote_value`
alone. A `won`/`lost` lead keeps `order_value ?? quote_value ?? 0`.

* **`dealValueFor(lead)` is for SUMS; `dealValueOrNull()` is for DISPLAY.**
  The first coerces unknown to `0`, which is right for adding up and wrong
  for showing — a lead nobody has quoted is not a deal worth ₹0. Every
  per-lead display site used to read `dealValueFor` and print ₹0, which on
  real data was most of All Leads. **Don't "simplify" by making
  `dealValueFor` return null** — `sumOpenPipelineValue` and the four
  category cards add its result, and null would poison every total.
* `sumOpenPipelineValue(leads)` is the open-leads-only total.
* `LeadDetail`'s own "Deal value" stat is deliberately a separate formula —
  a single lead's lifetime headline number, not a pipeline aggregate.

#### Date range (`DateRangeSelector.jsx`, `src/lib/dateRanges.js`)

**Today** (the Day Review — it *replaces* the card grid rather than
re-filtering it) / **Week** (Monday–today) / **15D** (rolling, not
calendar-aligned) / **Month** / **Quarter** / **Custom**. An incomplete
custom range returns `null` and the page prompts instead of querying.

Week/Month/Quarter line up with a `targets.period_type`. **15D and Custom
render Targets vs. actuals not at all**, rather than with a fallback message
— 15D is a rolling window with no fixed `period_value` identity a target
could be keyed by. The gate is `isTargetPeriod = targetPeriodFor(preset,
offset) != null`, reusing `periodForPreset` rather than a second
week/month/quarter check that could drift from it.

**The ‹ › period stepper (2026-10-05).** Week / 15D / Month / Quarter can be
stepped back one whole period at a time, like Today's day stepper. It is
`PeriodStepper.jsx`, drawn by `DateRangeSelector` itself from the same
`preset`, so **Dashboard (all four roles), the BDM Dashboard and Architect
Network's BDMs tab all get it from one place** — and a fourth screen mounting
the selector would too. Today keeps `DayDateBar`; Custom has its own From/To,
so neither steps. Load-bearing choices:
- **State is `offset`, "periods back from now" (0 = current), in
  `usePeriodOffset`** — persisted beside the preset (same
  `vip-filters:dashboard` key, so a Back from an exec profile returns to the
  week you were reading and a fresh nav-link visit starts at the current
  period). `onPresetChange` resets it, so tapping a preset (even the active
  one) is the way home; 3 weeks back never carries over as 3 months back.
- **`rangeForPreset(preset, cs, ce, offset)` is the one place that turns an
  offset into dates.** Offset 0 is the to-date range it always returned;
  above 0 it is the COMPLETE past week / month / quarter (15D: a fixed block
  of 15 days counted back from today, never overlapping). The stepper's
  middle slot names the whole period ("28 Sep – 4 Oct", "September 2026",
  "Q3 2026") over an invisible native date input — any day jumps to the
  period holding it (`offsetForDate`); › is disabled on the current period.
- **Labels:** `rangeLabelFor` — current keeps `RANGE_LABELS` ("this week"), one
  back is "last week/month/quarter", anything older (and every 15D window) is
  named by its dates. `previousRangeFor(preset, range, offset)` takes the
  offset too: stepped back it names the dates (a "vs last week" beside last
  week would name the period on screen) and sets a whole month against the
  WHOLE month before it, not its first N days.
- **Targets follow the stepper** (`targetPeriodFor(preset, offset)`): last
  month's targets sit beside last month's actuals, and `SetTargetForm`/
  `BdmTargetsForm` seed from the period on screen as they already did.
- **Snapshot cards stay as they are and say so** (owner's ruling): Needs
  attention, Deal pipeline, Sites & product and Why we lose carry a
  `SnapshotTag` ("Snapshot · as of today") while stepped back — they read every
  lead as it is now and the CRM keeps no history, so last month's pipeline
  can't be redrawn. The KPI band drops its sparklines and week-over-week deltas
  when stepped back (they are the recent cadence as of NOW, which would describe
  a different time from the total above them) and Weighted forecast reads "as of
  today". The Right-now strip sits above the selector and never changes.
- **The Follow-ups tab ignores the offset** (it has no stepper, so a stepped-back
  window there would be one nobody could see how to change), as do its header sub
  and `FollowUpsCard`.
- Architect Network's "What the BDMs did today" keeps its own day stepper; the
  period stepper below it drives the BDM cards, their targets and Top 5
  architects.

#### Needs Attention (`NeedsAttentionCard.jsx` + `src/lib/attention.js`)

Five queues: no activity in `ATTENTION_DAYS`, quotes sent 5+ days ago with
nothing since, overdue follow-ups, slipped close dates, and RFQs raised 3+
days ago with no quote. Thresholds are named constants at the top of
`attention.js` — **tune there, never inline.**

* **`STALE_DAYS` (7) and `ATTENTION_DAYS` (14) are two different questions.**
  `STALE_DAYS` is when a lead starts *reading* as neglected and drives labels
  and colour only; `ATTENTION_DAYS` is when it actually *enters the queue*.
  Re-confirmed verbatim by the owner. `attention.test.js` pins the invariant
  (a lead at exactly `STALE_DAYS` must not be queued), so merging them back
  fails the suite rather than quietly changing every dashboard.
  **Any new surface that colours or labels by staleness must import these
  constants — never repeat the literals.** That mistake has now been made
  three separate times (Lead Profile's health pill, `EmployeeProfile`'s
  `touchColor`, and `RightNowStrip`'s "Stale" tile, which reused the 14-day
  bucket under a 7-day label). `computeStale7Bucket`/
  `computeStale7BucketFromRpc` give STALE_DAYS its own real bucket with its
  own `stale_7d` key.
  **The Phase 9 brief's separate 10-day red-flag figure does not exist in
  this codebase and must not be reintroduced from it.**
* **An `on_hold` lead is excluded from the stale bucket outright**, however
  long the pause has run — On Hold deliberately takes a lead off the clock.
  When it resumes, the clock restarts from that day: the "since touch"
  reference is `GREATEST(last activity, last stage change, created_at)`, so
  the very stage change that ends the pause counts as a touch.
* **A lead with a follow-up lined up is not stale** (owner's ruling,
  2026-12-09). "Lined up" = `next_followup_date` (the trigger-derived earliest
  OPEN reminder) **today or later** — `hasFollowUpLinedUp()` in `attention.js`.
  An **overdue** reminder does not exempt the lead (it keeps its own "overdue
  follow-ups" row, and a lead with one overdue plus one future reminder carries
  the overdue date). One rule, every role, applied to every stale surface: the
  14-day Needs Attention row, the 7-day Stale leads tile + popup, All Leads'
  "Nd silent", Lead Detail's health pill and the Sales Exec Profile (via
  `staleGateDays`, which returns -1 like on-hold). Silent quotes, overdue
  follow-ups, slipped dates and RFQs-back are untouched. SQL twin:
  `f_stale`/`f_stale_7d` in `migration_stale_skips_followup_lined_up.sql`; the
  two RPC consumers also re-test it in JS, so the app is right before that file
  runs. `fetchLeadsList` now selects `next_followup_date` for the label.
  `attention.test.js` pins every surface and the SQL text.
* **The day a lead entered the CRM counts as a touch** (owner's ruling,
  2026-09-21). It only matters for a sheet imported AFTER `HISTORY_STARTS_AT`
  with back-dated history — Pawan's Ludhiana import (18 Sep, stage history
  from 2025): the client path called 46 of its untouched leads 14+ days
  silent three days after they arrived, while `leads_needing_attention()`
  (always `GREATEST(…, created_at)`) did not — Today said 455, Dashboard 409.
  `staleSinceTouch` now includes `created_at`; both paths match row-for-row.
* **`HISTORY_STARTS_AT` (`'2026-09-02'`) — the legacy-import reset.** The
  imports brought in 431 leads with real dates back to 2023 but **no activity
  history at all** for 306 of them, so the `created_at` fallback stopped
  answering "when was this last touched?" and started answering "when did our
  records start?" — measured, Needs Attention would have gone 165 → 396 rows
  overnight, 334 of them stale. **A blank record is not evidence of neglect.**
  On an imported lead, a signal dated before the floor is treated as though
  it arrived on the floor, and each bucket's own threshold then does its
  normal job. Three things about it are load-bearing:
  - **It is scoped by provenance, not by date** — `isImportedLead` tests
    `external_reference_id LIKE 'legacy-%'`. A global date floor also silenced
    an app-created lead whose follow-up was genuinely overdue. Both
    `fetchLeadsForBreakdown` and `fetchLeadsList` must keep selecting
    `external_reference_id`, or the clamp silently stops applying there.
  - **Only the threshold test is clamped, never the displayed age.** A lead
    silent since 2023 still reports its true age when it surfaces.
  - **The label surfaces clamp too**, via the exported `staleGateDays`. All
    Leads shouting a red "847d silent" while Needs Attention reports nothing
    to do is the contradiction the STALE/ATTENTION split exists to end.
  It self-expires once every lead has real history. Deleting it restores the
  flood.
* Every row opens the `ageing` drill-down; the KPI row's "Stale leads" tile
  reuses the identical call.
* `wide` switches the 5 buckets to a tile grid, **fixed at `repeat(5, 1fr)`,
  not `auto-fit`** — `attention.js` always produces exactly 5, and an
  `auto-fit` count that doesn't divide 5 leaves a visible empty cell. **Its
  rule is two classes (`.vip-dd-attn-list.vip-dd-attn-grid`)**: the element is
  also `.vip-only-desktop`, whose `display: block` sat later at equal weight
  and silently won, so the tiles never showed (found 2026-10-19) — the
  `.vip-only-*` cascade trap again. `wide` is used for 15D/Custom and, since
  2026-10-19, whenever the targets heatmap takes the full width.
  Below 1024px it caps to 3 buckets + a "+N more" link regardless of `wide`.

#### Report cards

* **"Right now" strip** (`RightNowStrip.jsx`) — time-independent
  point-in-time counts, unaffected by the date-range selector. Its "Stale
  Leads" tile reads `computeStale7Bucket` (STALE_DAYS/7), **not** the
  ATTENTION_DAYS queue bucket it once reused under a 7-day label. Background
  in `TIME-INDEPENDENT-METRICS-LOG.md` (repo root).
* **KPI band** — `KpiSparkRow.jsx`'s 6 tiles at every width (Order value
  booked / Activities logged / Open pipeline / Win rate / Stale leads /
  Weighted forecast). **Only the three with real per-event timestamps to
  bucket by week carry a delta and an 8-week sparkline**; the other three are
  point-in-time snapshots with nothing stored over time and render value-only
  rather than fabricate a trend. Open pipeline is the one exception, reusing
  the delta slot for a lead count with `up: null` so it renders plain and
  muted rather than as a green/red trend.
* **Activity counts** — one row per `ACTIVITY_TYPES` entry, a fixed height
  regardless of headcount. Its old "by exec" matrix was dropped for exactly
  that reason; per-exec counts live on the heatmap, and "Details" opens the
  Activities logged popup (`activities` kind — see Drill-down plumbing), where
  the by-exec view now lives on purpose: a popup can afford the height a
  card can't.
* **New leads by source** — a sales exec sees only `SALES_EXEC_SOURCES`
  (Scanning/Walk-in); Lixil and referrals are distributed by the owner, not
  something a rep sources, so showing all 5 was mostly zeros. Donut + legend
  at ≥1024px, bar rows below. "Details ›" opens the `sources` popup (see Drill-down
  plumbing).
* **Closure forecast** — not-won/not-lost leads with `quote_sent` or a
  probability set, sorted by `estimated_close_date` ascending (nulls last).
  Deliberately **not** date-range-scoped: a snapshot of the current pipeline,
  not of when leads were created. Capped to the soonest 6 rows with a
  "+N more" into the `forecast` drill-down.
* **Leads by area / site stage / product** — one generic
  `LeadsByCategoryCard` reused 3×, fed by the shared `fetchLeadsForBreakdown`.
  Pipeline snapshots, **not** date-range-scoped. `categoryOrder` pins a fixed
  bucket set shown even at zero count (Site Stage only); Area and Product
  discover buckets from the data and sort by count. `maxRows` caps Area and
  Product, **not** Site Stage, whose pinned list is already short.
  **When a `categoryOrder` card runs longer than its fixed list, suspect the
  data before reaching for `maxRows`** — a cap on a pinned-order card hides
  whichever duplicate sorts last, not the overflow you meant. Site Stage once
  grew to 13 rows from casing variants of the same stage, where capping would
  have hidden the *larger* duplicate and made the card read more wrongly
  while looking tidier. Normalising the column fixed it.
* **Pipeline by stage** — inline in `Dashboard.jsx`, count + value per stage
  as a plain bar-row list, all buckets shown even at zero, plus a
  "Details ›" link.
  Each bar opens a `stageLeads` sub-panel (every lead at that stage, with an
  owner `<select>`), **prebuilt eagerly** by `buildPipelinePanel`.
* **Sales funnel** — reach-count + avg-days-in-stage per stage. One team-wide
  table, deliberately **no** per-employee breakdown: funnel shape is a
  whole-pipeline metric. **No "Details" link** — it used to open the identical
  `pipeline` panel Pipeline by stage already opens.
  **`stage_history` only logs the destination of an explicit change**, so a
  lead going straight `calling → lost` gets one row and never a `calling`
  one, and a lead untouched since creation has zero rows. Reading it alone
  undercounts. Each lead's reached-set is therefore **seeded** from its own
  `current_stage` plus the schema default before being widened with actual
  history. Avg-days is unaffected — it should only reflect real transitions.
  `stage_history` SELECT is open to everyone, so the embedded `leads` comes
  back `null` for rows a sales exec doesn't own and is dropped client-side to
  get the same scoping every other card gets for free.
* **Why we lose** (`LossReasonsCard`) — **owner-only in RLS itself**, so this
  is a hard constraint, not a UI nicety; the fetch is skipped entirely for a
  sales exec rather than firing a request RLS would return empty.
  **It counts CURRENTLY-lost leads, not loss events.** `loss_reasons` is
  append-only, so a lead marked lost and later reopened keeps its reason
  forever and used to keep being counted, making this card total higher than
  the `lost` stage count. **The filter lives in `Dashboard.jsx` where the
  fetch resolves**, not in the card — the same array feeds the card and
  `buildLossPanel`, so filtering once at the source is what stops the two
  disagreeing. **The two figures should now always match**; if this card ever
  again totals more than the `lost` count, that filter has been lost.
  **Named competitors are in the Details popup only** ("Lost to competitor",
  `buildLossPanel`), not on the card — owner's choice, 2026-09-21. The
  competitor field is free text and reps type whole sentences into it (up to
  ~100 characters, 61 distinct entries), so the card's one-line chips ran off
  the edge and let the whole page slide sideways on a phone. The popup's
  cards wrap. Don't bring the chip list back to the card.

#### Targets vs. actuals (`TargetsVsActualsCard.jsx`)

Only mounted for Week/Month/Quarter. **`metric_name` is a closed list**
(`src/lib/targetMetrics.js`), deliberately not the "suggested + Other…"
free-text pattern used for `current_stage`/`site_stage` — an arbitrary metric
would have a target but no computable actual.

**Eleven metrics in three groups (owner, 2026-10-19 — the H2 targets
workbook's per-person plan)**, in this order everywhere a target is listed
(heatmap columns, the Set a target dropdown's `<optgroup>`s, a person's list on
a phone, an exec's own card):

* **Results** — `order_value` ("Order Value Booked" **here specifically**; the
  column and every other screen say plain "Order value"), `quote_sent` (New
  Quotes Sent), `rfq_raised`.
* **Activity** — `client_meeting_new`, `client_meeting_old`, `site_visit`,
  `architect_meeting`, `call`.
* **Leads** — `scanning_leads`, `architect_leads` (source Architect referral),
  `referral_leads` (source Referral) — new *leads*, not activities, counted by
  the lead's owner on the day created.

**Two rulings narrow it (owner, 2026-10-19, "not significant"):**
* **Orders won (`won_count`) is not a target for any period.** It was added
  and taken out the same day; the Sales Exec Profile's "Bookings" tile still
  counts orders (`computeWonCountActuals`), it just has no target behind it.
* **Order value is not a WEEKLY target** (`notWeekly`): one order can be a
  month's bookings. `metricsForPeriod(periodType)` is the ONE list for the
  period on screen — the card computes it from `displayPeriod` and hands it to
  the heatmap's columns, the phone list, an exec's card, `blendedAttainmentFor`
  (its 4th argument) and `buildOverallAttainPanel` (`metrics`), so a week has no
  Order value column, line or Overall share, and its popup no Order value tile.
  The Set a target dropdown offers the same list for the period type picked
  (`chosenMetric` falls back to the first offered one, so the value saved is
  always one the dropdown shows).

Site Visit and Architect Meeting were dropped on 2026-09-08 and **brought back
on 2026-10-19 at the owner's word**. A `targets` row from before 2026-09-08 keyed
on one of them shows again when that old period is stepped back to; rows keyed
on the retired combined `client_meeting`, and any `won_count` row, compute
nothing.

**Every metric names the ONE existing rule that counts it** (`kind` in
`targetMetrics.js`): `computeOrderValueActuals`, `computeQuoteSentActuals` ("Offers
sent"), `computeActivityActuals` (RFQ Raised: fresh only, the desk's approval
rule), `computeSourceLeadsActuals` (the Team Report's leads). The metric keys
`site_visit` / `quote_sent` are keys the Sales Exec Profile's tiles already
read, so a target set here shows there too, and the Team Report's
Site visits / Architect meetings / Referral / Architect leads now show their
targets. **`computeTargetActuals(inputs, showByEmployee)` is the one call** the
card, the heatmap and `buildOverallAttainPanel` make, read per metric through
`actualFor(m, actuals, id)` — a new metric = an entry in `METRIC_OPTIONS` with a
`kind` (and, if it's a new kind, one branch in each). `TargetsVsActualsCard.test.js`
pins each metric against its source function.

**Actuals.** The activity metrics count straight from the same `activities`
array `ActivityCountsCard` already fetched — no duplicate query. `order_value`
has no timestamp of its own, so it's approximated via `stage_history`: sum
`order_value` for leads whose most recent `'won'` row falls inside the period
(deduped client-side to one row per lead, since the query is pre-sorted). A
deliberate, discussed approximation — see DECISIONS.md.

**Attainment is capped per metric at 100% before averaging** (`ATTAINMENT_CAP`
— the owner's ruling: a metric wildly over target counts as fully met, no
extra credit). `blendedAttainmentFor` is the one implementation; the heatmap's
"Overall" cell and `buildOverallAttainPanel` both **call it** rather than
re-deriving an average — they used to have their own uncapped inline versions,
which showed 63% where the capped rule gave 43% for the same person and
period. `EmployeeProfile`'s rank pill iterates a deliberately different metric
set but keeps the same cap constant. A panel's "Line by line" rows still show
the honest uncapped ratio; only the blended headline caps.

**Views.** Owner, coordinator and a manager's Team view at ≥1024px get
`DashboardHeatmap` (one row per exec, one column per metric plus a blended
Overall). `--vip-heatmap-cols` is fed `COLS.length` (12 for a month or quarter,
11 for a week), so adding a metric scales it. **Every target for the period,
always, under Results / Activity / Leads headings** (owner's choice,
2026-10-19), a 6px gutter on each later group's first column on every row
(theme section 51). Twelve columns need the page's width, so **when the
heatmap shows, the card spans the full width and Needs Attention sits under it
as its 5-tile row** (owner's choice); a one-person view keeps the side-by-side
`.vip-featured-row`. The grid's minimum width is computed from the column count
(`calc(176px + cols × 55px + 18px)`, 854px for a month): it fits from about
1050px and scrolls sideways INSIDE its card below that, the name column pinned
(`position: sticky`, card background). An order value cell reads crore past
₹1 Cr ("₹1.2/2.0Cr"). Cells open: activity → `buildLogPanel` (fetched on
demand); order value → the Orders booked popup; the four lead counts
(scanning, architect / client referral leads, quotes sent) → one
`buildLeadCountAttainPanel` (`buildScanningLeadsAttainPanel` is now a thin
alias); Overall → `buildOverallAttainPanel`. Verified 2026-10-19 as the owner at
1366 / 1100 / 1024 / 375px: October's site visits, architect meetings,
architect / client referral leads and quotes sent matched independent reads for
four execs (lead #1572 carries a quote-sent date of 21 Oct, in the
future, and counts from that day). A sales exec keeps a plain
bar-list at every width, with every metric shown even at zero and
`no target set` rendered explicitly rather than the row being omitted. Below
1024px the owner gets one collapsed `ExecAttainmentRow` per exec (name ·
blended attainment · one bar) expanding to the full breakdown — the flat
employee × metric list measured 3,388px on this card alone.
**Below 1024px the "whose targets" picker is a dropdown** (All + full names,
every role that sees others' data), not a row of buttons — owner's choice,
2026-09-21. With seven execs the button row ran ~90px past a 375px phone and
let the whole page slide sideways; a list has no width to outgrow.

**Drill-downs.** Activity cells fetch that exec's log entries **on demand**,
never preloaded for everyone. Scanning Leads builds synchronously from state
already on the page; **Order value opens the Orders booked popup** (see Drill-down
plumbing) on that exec, via `onOpenBooked`.
**The entry list is scoped to the selected period**, matching the panel's own
headline count — it used to list everything fetched (up to ~60 days) with
nothing on screen to say the entries fell outside the period. The
"Logging rhythm · last 20 working days" section is deliberately **unchanged**:
a separate, clearly-labelled rolling window.

**"Cancel this target"** appears on any single-employee cell with a real
target, as a plain link expanding to a two-step confirm — **never a native
`window.confirm`**. **Gated on `isOwner` specifically, not `seesOthersData`**:
`targets` DELETE is owner-only in RLS with no "own data" exception, unlike
INSERT/UPDATE, so offering it to anyone else is a button that always fails
with a 42501. The blended Overall column never gets it — there's no single row
to cancel.

#### Set a target (`SetTargetForm.jsx`)

Collapsed behind a "+ Set a target" toggle. **Gated purely by
`showByEmployee`** — there is no separate `isOwner` check, which is why it
correctly opened to coordinators and managers the moment `seesOthersData`
grew to include them. The employee dropdown is narrowed to their own team by
the same roster scoping every other team-scoped card reads.

**`period_value` is a stepper, never a text box.** It used to auto-prefill an
ISO code (`2026-W37`) but stay editable, which is both unreadable at a glance
and an easy way to save a target under the wrong period. A `‹`/`›` stepper
walks one whole week/month/quarter at a time and **its middle slot shows the
human date range** ("14 – 20 Sep 2026" / "September 2026" / "1 Jul – 30 Sep
2026 (Q3)"), not the underlying start date, which signified nothing on its
own. A real `<input type="date">` stays functional underneath
(`.vip-period-picker-input`, invisible, layered over the visible label), so
tapping opens the native picker and can jump anywhere. `period_value` on the
wire is unchanged; this is display/input only.

**The form seeds from the period the dashboard is SHOWING**, not a hardcoded
Week. The argument is failure mode, not convenience: both defaults cost the
same one dropdown change when wrong, but the old one could silently write a
*weekly* target while the owner was looking at monthly ones. Seeding from
`displayPeriod` can only land a target under the period already on screen,
where a mistake is visible immediately. **Seeded, not controlled** — they're
`useState` initialisers, so changing the range while the form is open
deliberately doesn't move the period under someone mid-entry; the form
remounts on every open.

**`mergeTargetRow` owns the merge contract, and this is the bug worth
knowing.** A target set for next week really did show up under the current
week, and **the database was right the whole time; only the screen lied.**
Two defects with one root cause:

- **`fetchTargetsForPeriod` didn't select `period_type`/`period_value`**,
  omitted as redundant since the query already filters on both. That
  redundancy was load-bearing: **every fetched row carried `undefined` for
  both.**
- The inline merge compared those two columns to decide replace-vs-append, so
  the test never matched and it **always appended** — a next-week row landing
  in the array holding this week's targets. `targetFor()` has no period filter
  (the array is supposed to be period-scoped already), so it returned it.

Its quieter twin: correcting a current-week target appeared to do nothing,
because `insertTarget` is an upsert, the correction came back as the same row
id, and `targetFor` returns its FIRST match — the stale copy.

**The fix is one enforcement point.** `mergeTargetRow` **drops** a row whose
period isn't the one on screen, and for one that is, matches on **employee +
metric alone** — never re-reading the period off a stored row.
`fetchTargetsForPeriod` selects both columns so the array is at least
homogeneous, and `Dashboard.jsx` reads one `targetPeriod` memo from the fetch,
the render gate and the merge. Eight tests pin it, confirmed to fail against
the old merge rather than merely to pass now.

**It was only ever wrong in the session that pressed Set** — a reload
refetches scoped to the displayed period and washes it away, which is why an
earlier reproduction across a reload found nothing.

**`SetTargetForm` always names the period it saved for** ("Saved for 14 – 20
Sep 2026."), adding "The table above is showing …, so it won't appear there."
when they differ. Without that, correct behaviour reads as a second bug.

**"Already set for {range}"** lists what exists for the period the stepper
points at, from a **local** fetch kept deliberately out of `Dashboard.jsx`'s
own period-scoped `targets` array. **It exists because there is nowhere else
in the app to see a future period's targets** — every Week/Month/Quarter in
the product resolves against `now()`, so a target set for next week is
invisible everywhere until next week begins. Fixing the merge without this
would have read as the targets vanishing. It's scoped to the selected employee
once one is picked, filtered to the `employees` the card was handed (not
whatever RLS returns), refetched after a save, debounced 250ms, and rendered
in `METRIC_OPTIONS` order so it doesn't reshuffle as rows are added.

**Flagged, not changed:** `insertTarget` is an upsert, so re-entering a target
replaces rather than duplicates.

#### All Leads (`LeadsListCard.jsx`, `?tab=leads`)

A browsable, filterable list of individual leads, ordered `created_at` desc,
paginated. Deliberately **not** wired to the Reports date-range selector —
it's a browse tool, not a period report. The whole page is `.vip-wide` for
both tabs.

**Every facet applies server-side** via `fetchLeadsList({ employeeId, stage,
siteStage, source, status, minValue, maxValue })` — correct under the row
cap, unlike filtering client-side would be. Search is client-side over the
fetched page, same precedent as Search and My Team.

**Layout: a horizontal filter toolbar above a full-width 8-column table**, the
standard CRM list-view shape. Search and a Status segmented control
(All / **Active** / **Closed** — "Inactive" was renamed because it always
meant won-or-lost, while *stale* is what "inactive" means everywhere else
here) sit permanently visible at both widths; the rest is a one-row
`.vip-leads-filterbar` on desktop and stays behind the Filters toggle on a
phone.

* **Stage is a dropdown, not a nine-chip cloud** — that wrap was the tallest
  thing in the old rail. Owner likewise lost its segmented-button variant: a
  different *kind* of control among five dropdowns is what makes a filter row
  hard to scan.
* **`filterFields` is not one monolithic block** — each facet is its own
  const composed into the two arrangements. Still one definition per field,
  but a field can sit in the toolbar at one width and the panel at the other.
* **Column tracks are MEASURED, not guessed.** Every cell on a real page was
  cloned and sized to content; the mins sit just above what must never
  truncate and well below site, where a full address is 400px and truncating
  is correct. All eight fit at 1024px without touching `overflow-x`, which is
  a safety net rather than the normal case.
* **The Site stage filter needs `sites!inner(...)`, and that hint is
  load-bearing.** `site_stage` lives on the embedded row, and PostgREST
  applied to a *plain* embed keeps the parent lead and merely nulls the
  embed — the filter silently does nothing to the rows OR the count. The
  select string swaps to `!inner` **only while the facet is active**; making
  it unconditional would drop every lead with no `sites` row from the
  unfiltered list. This is a plain equality filter on an embedded resource,
  deliberately **not** the "resolve ids first, then `.in()`" shape
  `resolveLeadsSearchFilter` uses — that exists because an ILIKE can match
  hundreds of ids and blow up the request URL, whereas one site stage matches
  a comparable number, so pushing the join into Postgres is simpler and
  bounded. **Not set** is `.is('sites.site_stage', null)` — a site row exists
  but carries no stage, which is the honest "nobody has recorded it" worklist.
* **Status is binary**, mirroring `fetchClosureForecast`'s own not-won-not-lost
  filter, since picking one exact stage is what the Stage facet is for.
* **Quote value filters on `quote_value` specifically**, not `order_value`, so
  a row's displayed figure can rarely sit outside a range that still matched
  it. Accepted edge case.
* **Owner renders only when `showOwnerFilter` is true.** That prop used to be
  named `isOwner`, which read as a role check and is exactly why a coordinator
  was denied the facet. The card's title is likewise passed in as `title`
  rather than derived from the same flag, so the card and `AppNav`'s header
  can't disagree about whose leads are on screen.
* **The BDM facet** (2026-10-09) answers `BdmChip`'s question as a filter: a
  multi-select of every active BDM by name plus **"No BDM"** (`BDM_NONE`,
  `bdm_employee_id IS NULL` — 1,361 of 1,385 leads on the day it shipped), sitting
  after Source. Every sales role **except the BDM** (`canFilterLeadsByBdm` in
  `roles.js`, the one flag for the field AND for whether a saved pick is applied —
  filters persist in sessionStorage, and a BDM has no control to clear a pick
  inherited from a previous sign-in). It is `applyBdmFacet` inside
  `applyLeadsListFilters`, so the Excel export filters identically and its "About"
  sheet and file name name the BDM pick. The roster is the shared remembered
  `['bdm','active-bdms']` query; the field hides while there is no active BDM to
  pick (a lone "No BDM" would be every lead) unless a saved pick must stay
  clearable. A BDM since deactivated cannot be picked (the roster is active-only,
  like the chip). Verified as the owner at 919px (phone layout) and 1280px against
  independent counts (Raghav Dhingra 24 · No BDM 1,361 · both 1,385), then as the
  test coordinator, exec and manager (Mine and Team) at 919px and 1280px against
  each session's own RLS-visible leads, and as the test BDM (no field; a BDM pick
  planted in sessionStorage and restored by Back reached no request). Those test
  teams hold 5 leads, none BDM-brought, so the positive case (a BDM's leads
  appearing) is verified only as the owner. At 1280px the manager's Team scope is
  the widest bar (Whose leads + Owner + 5 more): Office drops to the second row
  beside Quote value.
* **Mobile is a flat list**, one `.vip-lead-row` per lead carrying stage chip
  and site-stage tag in `.vip-lead-row-meta` with `site · source` beside them.
  **The two stages are tags rather than text for a measured reason**: folded
  into the text line, a long site name (routinely 300px+) truncated the site
  stage away on exactly the rows it was added for. `.vip-lead-row-side` is
  capped at 36% so the one long recency string this app produces ("no activity
  on record", true of every legacy-imported lead) can't take a third of the
  row from the party name.
* There is **no Delete-a-lead tool anywhere in the app**; cleaning up a stray
  lead needs direct Supabase access.

#### Download Excel (All Leads, 2026-09-22)

"Download Excel (N)" on the count line opens a column picker
(`LeadExportPanel.jsx`, a `.vip-dd-panel` slide-over), then downloads an
`.xlsx` of **every** lead matching the filters on screen, not just the 50 shown.
Pure shaping is `leadExport.js`, fetching `leadExportQueries.js`, the file
`leadExportFile.js`.

* **The owner, plus anyone the owner switches it on for — one person at a
  time, at both widths (owner's ruling, 2026-10-05; first granted to Aanchal
  Tripathi, a sales manager, for her own leads and her team's).** It was
  owner-only and desktop-only from 2026-09-22; both limits were lifted by the
  same ruling. The file carries every client's and architect's phone number,
  and once it's downloaded the CRM can't take it back — so **don't widen it to
  a whole role, and don't add a self-service way to switch it on, without
  asking.**
  - **One rule, read by both renderings.** `canExportLeads(role, granted)`
    (`roles.js`): the owner by role, anyone else only when `granted === true`,
    so `rolesWith(canExportLeads)` is still just `['owner']`. `granted` comes
    from `useCanExportLeads()` — the owner asks nothing; everyone else reads
    `employees.can_export_leads` through `fetchMyExportGrant`, in memory only
    (`persist: false` — a revoked permission must not linger on a device) and
    failing soft to "no button". `LeadsListCard` renders ONE button, no
    `.vip-only-desktop`; the picker is full-screen on a phone with a 2-column
    grid.
  - **The switch is `employees.can_export_leads`** (`migration_employee_can_export_leads.sql`),
    set from Profile → Manage employees (a switch on every non-owner sales
    row — not the RFQ-desk roles, who have no All Leads,
    saved the moment it's ticked). It is a column on `employees`, not
    `employee_preferences`, **because `employees` UPDATE is owner-only with no
    self-update exception** — the property that made it wrong for a theme is
    exactly what a permission needs: nobody can switch it on for themselves.
    **It is deliberately NOT in `AuthContext`'s employee lookup** — a column
    that doesn't exist yet fails that whole select, which runs for every user
    on every app open ("Account not linked" for everyone, 2026-09-21's
    outage). `EMPLOYEE_ROW` does carry it, so **the migration must run before
    the deploy** (only the owner's Manage employees list breaks if not).
  - **It is a gate on the button, not on data.** The export reads through the
    downloader's own RLS, so a manager's file holds what her All Leads lists.
    For a manager that is the **Mine / Team** switch on screen: Mine = her own
    leads, Team = her reports' leads (**not hers as well** — there is no
    combined view; she downloads each in turn). The file's "About" sheet and
    file name now say which (`Whose leads`: "Mine (name)" / "My team"), and
    for a non-owner the Owner row reads "Whole team" rather than "All owners".
* **One filter definition.** `applyLeadsListFilters` + `leadsListSitesEmbed`
  (`dashboardQueries.js`) are read by both `fetchLeadsList` and the export,
  and the export is handed the list's own `listParams`. So the file can't hold
  different leads from the screen. A new facet goes into that function, and
  both get it.
* **The Stale leads popup has the same download (2026-12-09)** — the way to get
  one exec's stale leads without a Stale filter on All Leads (owner's ruling:
  no more filters on that screen). `buildAgeingPanel`'s 7th argument
  `exportable` (only the Dashboard's Stale leads tile passes it) makes
  `AgeingBody` draw `AgeingExport`: a "Download Excel (N)" row under the list
  heading, N = the rows on show after the popup's own Owner / Stage / Office
  picks. Load-bearing:
  - **Same gate, same panel.** `useCanExportLeads` (owner + the per-person
    switch) decides who sees it, and it reuses `LeadExportPanel` — now taking
    `leadIds` instead of `listParams`, fetched by `fetchLeadsByIdsForExport`
    (same select and RLS, chunked `.in('id')`, the popup's longest-silent-first
    order kept). Stale is **STALE_DAYS (7)**, the tile's rule, not Needs
    Attention's 14. A new popup opts in the same way; don't give it a filter.
  - **The file names its list** (About sheet title "Stale leads export", List /
    Scope / Owner / Lead stage / Office rows; the file name carries the picks).
    The office comes from `panel.officeLabel`, which `DrilldownPanel` stamps on
    the rebuilt panel.
  - **"Last touch" is pre-ticked** (`alsoSelect`) and an id-list download does
    **not** write the remembered columns, so it can't change All Leads' picker.
  - The picker is portalled to `document.body` so it stacks over the popup.
  - **Verified 2026-12-09 as the owner** at 375px and desktop against live
    data: Vishal Kumar's 58 stale leads read back from the workbook matched the
    popup row for row, in order; Owner + Stage (Calling) gave 33 and the file
    name said so. **Not driven:** a granted non-owner (no session on the
    manager port) — their access rests on `useCanExportLeads`' own tests.
* **The owner picks columns before every download.** There are 32, in 10
  groups. The file keeps `EXPORT_COLUMNS` order whatever order they were
  ticked in, and the last set used is remembered per device
  (`vip-export-columns:leads`, localStorage). 13 are ticked by default: the
  owner's own list (client, number, architect, address, site stage) plus
  Lead #, **Lead name**, lead stage, owner and source.
* **Client is strict**: only a party whose `party_type` is `client` (the
  "`leads.party_id` is not the client" rule). Measured on Vishal Kumar's
  Presentation leads: 6 of 15 main contacts were an architect, builder, PMC or
  other. That is why **Lead name** (the Party column, word for word) is on by
  default, and why a non-client, non-architect main contact is listed under
  Other site contacts.
* **Architect** = every architect on the lead, first-credited first:
  `sourcingArchitect` (referrer, then other party), then `party_id`, then site
  contacts with the Architect role. Several are joined "; ", and the mobile
  and firm columns stay lined up with "—" for a gap. The firm is the linked
  firm party, falling back to the legacy `firm_name`.
* **Blank means blank** in every column: no ₹0 and no guessed date. Mobiles are
  Text cells (a leading 0 survives). Money uses a lakh/crore number format.
  Dates are real Excel dates. "Open in CRM" cells are real hyperlinks (a
  feature on write-excel-file's extension point), not `=HYPERLINK()`, because
  Protected View doesn't calculate formulas. The header has filter arrows and
  is frozen. A second sheet, "About this export", records the filters,
  exporter, time, count and any extra read that failed.
* **Extras are fetched only for ticked columns, one request after another.**
  These are firms, last touch, latest remark and last activity note. Ids go
  400 per `.in()` (~2KB URLs), and each extra fails soft: a blank column plus
  a note in the file. Measured: 15 leads, default columns ~0.6s; all 1,338
  leads with all 32 columns ~6.8s over 12 requests, 157KB file. Nothing is
  cached or remembered on the device.
* **write-excel-file is imported dynamically** in `leadExportFile.js` only. It
  builds as its own ~63KB chunk that nobody downloads until someone presses
  Download.
* **Verified** by opening a full 32-column file in real Excel (no repair log;
  filter arrows, 40 hyperlinks, frozen header, formats all read back) and by
  exporting live as the owner (15-lead and 1,338-lead files matched the screen
  row for row). The coordinator, exec and manager (Team view, leads on
  screen) show no button. The BDM test account has no leads, so its check
  rests on the `rolesWith(canExportLeads)` test. **Not observed:** a real
  browser save dialog, since the download was intercepted in the preview pane
  to keep client numbers off disk.
* **Verified 2026-10-05 (the per-person grant):** owner at 449px, 375px (forced)
  and 1280px — count line, one button, 2-column picker with the Cancel /
  Download row pinned, no horizontal scroll. **Not yet observed with the grant
  ON** (needs the migration run and a signed-in granted session) and **not on a
  real phone** — in particular an installed iPhone PWA, where a blob download
  may not save; if it doesn't, the fix is the Web Share API with the file.

### Day Review (Dashboard's `Today` period)

A **daily accountability read, not a report**: what each exec logged, what
they changed on each lead, which follow-ups closed, and how that compares
across the team. **Every number is bounded to a single calendar day**, and it
is deliberately **not a scored leaderboard** — raw counts only, no weighting,
no composite index, no ranking badge. Sorting is the only ordering.

Picking `Today` **replaces the whole Reports card grid** — a pipeline total or
a month's attainment says nothing about eight hours, so re-filtering the
standing cards would be worse than not showing them.

* **The audit trail is `lead_change_log`, written ONLY by a Postgres trigger
  on `leads`, never by app code.** There is no single lead-update service
  here (`leads` is written from four LeadDetail sections, `LeadStageSection`,
  `LeadQuickActions` and three side-effect paths in `ActivityLog`), so a JS
  helper would have to be called from all of them and the first missed call
  site becomes a silently absent audit row. The trigger also catches direct
  edits in the Supabase table editor. `field` is a closed set. **Append-only
  at both layers** — no INSERT/UPDATE/DELETE grant or policy for anyone.
* **Stage changes are NOT in that table** — they come from `stage_history`,
  which already records exactly that and has real history from the start of
  the project. Logging both would create two sources of truth for one fact
  and leave the day sheet blank for every date before the migration. Won/Lost
  are stages here, not a separate status field, so the handoff's `status` and
  `stage` change types collapse into one.
* **`leads.created_by_employee_id`** is what the "New leads" column counts.
  Using `owner_employee_id` would re-credit every reassigned lead to whoever
  holds it now, retroactively rewriting a day sheet for a date before the
  reassignment happened.
* **Deliberately not logged:** owner reassignment (`lead_owner_history` has
  it), contact/address/source edits, and lead notes — **there is no notes
  column on `leads` at all**, only on `activities`, which already show in the
  day sheet. The spec's pre-formatted `old_display`/`new_display` columns were
  dropped too: `format.js` already formats every rupee figure, and a second
  baked-in copy can drift from the renderer.
* **`dayReviewQueries.js`** runs seven parallel day-bounded fetches plus a
  second-round `fetchPriorStages` for the `old chip → new chip` diff
  (`stage_history` only records the destination). `dayBounds()` runs
  midnight-to-midnight in the **browser's** local timezone, matching
  `todayISO()`/`rangeForPreset()` rather than inventing a second definition of
  "today". The change-log query's error is surfaced separately
  (`changesUnavailable`) so a missing migration degrades that one block
  instead of failing the screen.
* **`dayReview.js`** does all shaping and no network calls, the same division
  of labour `drilldownBuilders.js` follows.
* **The pending vs missed rule:** an open follow-up is **pending** while the
  day is still running and only **missed** once it's over. There's no
  configured end-of-working-day, so the boundary is midnight. Calling an open
  reminder a miss at 10am would be a lie a manager acts on. The cell renders
  `done / pending` in amber during the day and `done / missed` in red after.
* **The team table** is a real grid with group headers, sortable headers, a
  Team total footer, and **a zero rendered as an em-dash** except in the Total
  column and the done/missed pair. A zero-activity exec is muted and sinks to
  the bottom on its own — no badge, no red band, no pinning. The handoff
  called this desktop-only; **that was overridden on purpose** (the owner
  works from a phone), so below 1024px the same rows render as stacked
  `.vip-daycard`s.
* **Columns (owner's rulings, 2026-12-04).** Activity: Total · Calls · Visits ·
  **Meetings** (Old + New + legacy `client_meeting`, one column —
  `CLIENT_MEETING_TYPES`) · **Arch mtg** · **RFQ** (the raw tally of RFQ Raised
  logged that day, revisions included — not the target's approval rule);
  Leads: Touched · New · Changes (**Quotes removed**); Follow-ups: Done/miss ·
  Tomorrow. Design sheets, office days and booking updates have no column but
  count in Total. Phone cards print only the types logged ("7 calls · 2 visits
  · 1 RFQ", "N other" for the rest). **A row click opens the day sheet popup —
  rows do NOT expand in place.** That was built and removed the same day at
  the owner's word: a busy person logs 50+ activities, too long for a table.
* **An Office Day shows its hours and "What did you do?" everywhere an
  activity is listed** (2026-12-04): the day sheet, the Activities logged
  popup, the activity-log popup and the Sales Exec Profile's Activity log, as
  "What they did:" then "Notes:" (line breaks kept). One reader,
  `officeDayDetail()` (`src/lib/officeDay.js`); **a query feeding an activity
  list must select `work_summary, start_time, end_time`**, or it silently
  shows notes only — the day sheet's read never selected them.
* **On the three Today screens the table is FULL WIDTH** (owner's choice,
  2026-12-04): eleven columns got 16px each beside Needs attention at 1024px.
  OwnerToday puts Needs attention | Your reminders in a `.vip-cols` row below
  it; TeamTodayPanel (coordinator, manager's My team) puts its attention card
  full width below. Phone order is unchanged. Between 1024 and 1180px the grid
  tightens (176px name column, 6px gaps, .04em header tracking) because
  "Done/miss" and "Tomorrow" measured 56–57px against 51px columns — section
  52; re-measure if a column is added.
* **The day sheet** is a `daySheet` drill-down kind, three blocks in the order
  a manager actually asks: follow-ups (missed first, with **the one action
  this panel allows** — Reschedule) → activities logged → changes made. Each
  block caps its list with a "+N more" line. `DrilldownPanel`'s head gained an
  optional `avatar` and its value row is conditional — a day sheet leads with
  a person, not a headline figure.
* **A sales exec sees only their own row.** Their queries are already
  RLS-scoped, so listing the whole team would render every colleague as an
  all-zero row.

### Profile (`/profile`)

The merged replacement for the old `Account` and owner-only `Settings`
screens. No tab or sidebar link — reached only by tapping an avatar.
Initials come from `getInitials` (`src/lib/initials.js`, first + surname
letter, falling back to the first two letters of a single-word name).

Top to bottom (Brand v2, screen 11): a **header card** with the identity facts
(read-only), one **settings list** (**Notifications** with the push switch,
**Appearance** Light/Dark/System, **Change password**), the owner's **Admin**
block, **Log out**.

The owner-only block is `.vip-only-desktop` — mobile Profile stays a lean
personal screen. **Manage employees is the exception**, deliberately moved
out of that block: reshuffling reporting lines is a phone-reasonable task.

* **Add employee** — collapsed behind a "+ Add" toggle. It creates the
  **CRM-side record only**; the actual Supabase Auth login still has to be
  made by hand in the Supabase dashboard and its UUID pasted in, for the same
  reason a `service_role` key must never reach the browser.
* **Manage employees** — search-only, nothing shown until a name matches. Per
  row: editable mobile, role dropdown, Active/Inactive toggle, a **"Can
  download leads as Excel"** checkbox (every non-owner sales-role row; see Download
  Excel), and a "Reports to" dropdown shown only when the *saved* role is
  `sales_executive`. Role and Active are disabled for the owner's own row, so
  an owner can't demote or deactivate themselves via RLS's caller-is-owner
  (not row-stays-owner) policy.
  **`updateEmployeeRole()` clears `coordinator_id`/`manager_id` in the same
  statement** when the new role isn't exec, or the validation trigger rejects
  the write. Demoting an exec who still holds data **warns with real counts
  and allows**; demoting a coordinator or manager who still has reports is
  **hard-blocked by the database** (an orphaned pointer breaks visibility for
  a whole team).
* **Delete a party** — search-only, then a two-step inline confirm. It
  replaced Delete-a-lead entirely; the actual need was cleaning up a wrongly
  added architect/PMC contact. **`leads.party_id`, `activities.party_id` and
  `site_contacts.party_id` have no `ON DELETE` clause** (plain `RESTRICT`) —
  only `referred_by_party_id`/`other_party_id` are `SET NULL`. So deleting a
  party who is anyone's actual lead anchor fails with a Postgres FK error,
  surfaced verbatim rather than pre-checked client-side. That's exactly why
  this tool works for a wrongly-added referrer and not for a real client.
* **Change password** — **re-authenticates with the current password first**
  (`signInWithPassword`) before `updateUser({ password })`, deliberately over
  the simpler "just call `updateUser`" that Supabase allows on any valid
  session with no old-password check. The point is to stop a password change
  from a device merely left unlocked. Client-side validation (≥6 chars, new
  === confirm) runs before the round trip.

### Mobile redesign (below 1024px)

Desktop is untouched throughout — every rule here is gated by
`.vip-only-mobile`/`.vip-only-desktop` or CSS scoped to
`@media (max-width: 1023.98px)`. No schema change and no new query: every
value shown was already produced by an existing query function.

* **Navigation** — 4 mobile tabs (Today / Leads / Dashboard / Search) plus a
  centre **FAB** opening `FabSheet.jsx` (New Lead / Log Activity, the latter
  omitted for an owner). The FAB sits in a **reserved 76px `.vip-fab-slot`
  gap between tabs, not an absolutely-centred circle over 4 equal tabs** —
  that clipped through the Dashboard label. **The slot div renders even when
  the button inside it doesn't**: it's the gap the tabs lay out around. It is
  dropped only when the tabs either side of it are (the RFQ-desk roles, whose
  bar is Today + Search — an empty slot pushed the pair off-centre).
  The new tab links sit right after Home in the DOM so the desktop sidebar's
  link order is undisturbed.
* **`.vip-drilled`** (added by `ProtectedRoute` for every route outside
  `TAB_ROUTES`) hides `BottomNav` entirely below 1024px, replaced by each
  page's own `.vip-sticky-footer` or nothing. A page using that footer gives
  its content `.vip-pad-sticky-footer` so the footer doesn't permanently
  cover the last field; the three tab routes that show the FAB use
  `.vip-pad-fab-overhang` instead, because the FAB pokes 14px above the bar's
  own top edge and the base padding only cleared the bar.
* **Lead Detail** collapses its four edit sections into `.vip-detail-row`
  summary lines derived from already-loaded state (no new fetch) — at every
  width since brand v2 (screen 6); tapping one
  pushes the *same* section component into a full-screen `.vip-dd-panel`,
  reusing the drill-down's backdrop and panel CSS for a form rather than a
  data view.
* **Queue drill-down row actions** — `buildAgeingPanel`'s `queueActions` flag
  makes `AgeingBody` render `SwipeAgeRow` instead of a plain `<Link>`: drag
  left (touch or mouse, **no drag library**) to reveal Log call and Set date,
  snapping open past 40% travel. Dashboard's own Needs Attention rows pass
  `false` explicitly and are unaffected.
  **`allowLogCall` defaults to `queueActions` but is separate**, because the
  two aren't the same kind of action: Set date creates a follow-up **assigned
  to the lead's owner** (a supervisor nudging a rep), while Log call inserts
  an activity crediting whoever clicked. Only the first belongs on a team
  queue.
* **There is no offline write queue.** A "saves on this phone, syncs later"
  note was added to New Lead's footer and removed, because it wasn't true — a
  save attempted with no signal just fails. `OfflineIndicator.jsx` is the one
  honest source of connectivity status; **don't reintroduce a second,
  conflicting one on a specific form without actually building the queue.**

### Numeric keypad (`NumPadInput.jsx`, mobile-only)

A CRM-styled on-screen keypad. **Mobile-only** — desktop renders the exact
original `<input>`, untouched.

* **Two variants:** `decimal` (money/target fields) and `integer`
  (Probability, and **mobile-number fields**, since a phone number has no
  decimal point either — reusing the variant rather than adding a third).
* **A drop-in swap, not a rewrite** — it takes the same `value`/`onChange` a
  plain `<input>` does and calls `onChange({target:{value}})` per keystroke,
  so every call site's existing state and `Number(x)` conversion needed no
  change.
* **`useIsMobile.js` mirrors the same `(max-width: 1023.98px)` breakpoint the
  stylesheet uses**, kept as one source. Needed in JS because desktop and
  mobile render genuinely different input behaviour, which a CSS-only switch
  can't express.
* **`inputMode="none"` at mobile widths only** suppresses the OS keyboard.
  The field stays a real, focusable, screen-reader-visible control, and a
  hardware keyboard or paste still reaches it through `onChange` — this
  component only ever ADDS a way to type, never removes one.
* It reuses section 9's `.vip-sheet` bottom-sheet chrome at a **higher
  z-index (60/61) than every other overlay** (FAB sheet 50/51, drill-down
  40/41), since a numpad field can be nested inside either. A readout in the
  sheet header keeps the value legible when the field itself is hidden behind
  the sheet, with a **Done** button beside it.
* **A `Paste` button sits beside Done**, because `inputMode="none"` makes the
  field's own long-press paste menu unreliable on several mobile browsers. It
  strips everything but digits (the decimal variant keeps one `.`), so a
  copied `"+91 98765-43210"` lands as `9198765432`. Clipboard failure shows
  an inline note rather than throwing, leaving the existing value untouched.
* **`maxLength` is enforced twice, and both are needed**: as the native
  attribute (typed entry, autofill, native paste) **and** by hand in
  `pressDigit`/`pressPaste`, since the on-screen keypad writes via a synthetic
  `onChange` the native attribute never sees. **Every phone-number field
  passes `maxLength={10}`.**
* Search boxes that filter by name-or-mobile (`DeletePartySection`, `Search`)
  are deliberately **left uncapped and unwired** — truncating a partial search
  term would break searching by a short digit sequence.
* Pressing a digit on a lone `"0"` replaces it rather than producing `"05"`.
* Two of the wired fields sit inside Profile's owner-only desktop block, so
  they never show the keypad today. Wiring them was still correct — nothing
  has to change if that block reopens to mobile.

### Roles

Eight roles — five sales roles, the two RFQ-desk roles and the accountant below.
**`src/lib/roles.js` is canonical** (`ROLE_OPTIONS`/`ROLE_LABELS`/
`roleLabel()`/`canHaveCoordinator()`, plus one function per capability) —
adding the third role found the same label table hand-rolled in four files,
two of them listing only two roles. Use it; don't write another copy.

**Nav gates on capabilities, not `role !== 'owner'`.** That shorthand means
"anyone who isn't an owner is a rep" and offered a coordinator the Activity
Log link and FAB row, both routing to a page they couldn't reach. Adding the
BDM found ~120 role checks that would have treated a fifth role as an exec by
default. `roles.js` exports `canCreateLead`, `canLogActivity`,
`logsActivityOnTeamLeads`, `seesManagerActivityOnLeads`,
`canSeeTeamDirectory`, `canOpenEmployeeProfiles`, `canSeeMyArchitects`,
`canSeeArchitectNetwork`, `canSeeBdmFollowUps`, `canOpenArchitectProfiles`,
`canExportLeads`, `canFilterLeadsByBdm`, `canSeeTeamReport`, `canSetQuoteValue`, `canOverrideDeskQuote`,
`canSkipRfqDesk`,
`canSeeSalesDashboard`, `canSearch`, `canOpenLeads`,
`canReviewRfqs`, `canEstimateRfqs`, `canSeeRfqDesk`, `isBdm`,
`isRfqDeskRole` and `rolesWith(capability)`; `BottomNav` and `App.jsx` both read them.
**These are ONE flag per capability — do not re-split them.**

#### Sales Coordinator

Oversight between owner and rep. Owns no leads, activities or targets of
their own, supervises a fixed set of execs via `employees.coordinator_id`,
and is fully isolated from every other coordinator's team.

* **`is_my_team_member(employee_id)`** is the one helper every team-scoped
  policy routes through. Coordinator policies are added as **separate,
  additively-permissive `coordinator_team_*` policies**, never edits to the
  existing `own_data_or_owner_role_*` ones, so owner/exec behaviour is
  byte-for-byte unchanged.
* **A coordinator's team view follows the person, not the calendar.**
  `coordinator_id` holds current state only and no history table records
  reassignment (deliberate). So when an exec moves between coordinators,
  **their whole history moves with them, retroactively** — work done months
  earlier under the previous reporting line appears in the new coordinator's
  aggregates and vanishes from the old one's. **This is intended. Don't "fix"
  it and don't report it as a mismatch.** The cure would be a
  `coordinator_history` table plus time-aware queries on every
  coordinator-facing screen — declined for the pilot, and **it must not be
  attempted piecemeal**: half the screens time-aware is worse than either
  consistent answer.
* **A sales exec's `parties`/`sites` read is scoped to their own leads**,
  reversing the earlier open-read decision. Company-wide dedup is no longer
  guaranteed and cross-team duplicates are accepted. **The
  `created_by`/`discovered_by` branch in those policies is load-bearing** —
  Postgres applies the SELECT policy to `INSERT ... RETURNING`, and
  `PartySearchOrCreate` does `.insert().select().single()` on a party that has
  no lead yet, so without it New Lead breaks outright.
* **`entered_by_role` on `leads`/`activities` is a LOCK FLAG, not an audit
  field** — the only one of its kind. `NULL` = the assigned exec hasn't saved
  it yet, so the coordinator who entered it may still edit;
  `'sales_executive'` = the exec has taken it over. Written **only by the
  `stamp_entered_by_role()` trigger**, never app code.
  **The lock on `leads` was removed; the one on `activities` remains.** A
  coordinator may edit a team lead's details at any time (the owner's
  ruling). **What that knowingly gives up:** an exec no longer has any
  guarantee that a record they saved can't be edited underneath them —
  `entered_by_role` is still stamped and readable, it just stops being a
  lock, and `lead_change_log` still records every value edit and who made it.
  The `activities` lock is deliberately untouched: an activity is a record of
  something a person did on a date, not a property of the lead.
* **Entry on behalf.** Execs often phone their coordinator to log a visit or
  hand over a lead. `/leads/new` and `/activity` both render a mandatory
  **"Who is this for?"** picker (`fetchMyTeamExecs()`) for this role, and
  every write that would use the logged-in employee's id uses the picked
  exec's instead: `leads.owner_employee_id`, `activities.employee_id`,
  `sites.discovered_by`, and `parties.created_by`. The record therefore
  belongs to the exec in every sense the rest of the app reads.
  **"Done by the coordinator" is recorded, not inferred**:
  `leads.created_by_employee_id` and `activities.logged_by_employee_id` are
  both trigger-stamped, and Lead Detail and both activity feeds surface them.
  Arriving from a lead's own "Log activity" link auto-fills the picker from
  that lead's real owner rather than asking again.
* **Follow-up assignment uses `follow_ups`, not `plans`.** The spec asked for
  `plans.assigned_by`, but `plans` has zero code references anywhere and
  `follow_ups` already carries `assigned_to`/`created_by`, already renders
  "Assigned by {name}", and already fires a push. No column was added.

#### Sales Manager

**A working sales executive who also supervises.** That sentence is the whole
design, and the two halves are deliberately separate. An exec now reports to
**two independent authorities**: `coordinator_id` and `manager_id` are
separate nullable columns, both optional, neither implying the other, and
neither supervisor can see into the other's supervision.

* **As a rep, a manager needed NO new policy** — every
  `own_data_or_owner_role_*` policy keys on `= current_employee_id()`, not a
  role name, so they were covered the moment the role value became legal.
  They own leads, log their own activities, carry personal targets, and are
  **ranked among the execs**.
* **As a supervisor** they read everything about their team's leads and may
  write only four columns.

| | coordinator | manager |
|---|---|---|
| own leads/targets | none | yes |
| edits team lead details | freely | **stage / follow-up / order value / quote value / owner only** (quote value only while no Lixil quote is on file — 2026-10-09) |
| stage direction | any | **forward only**, like an exec |
| entry on behalf | yes | **never** — logs only their own work, which may be **against a team member's lead** (2026-10-07; still credited to the manager) |
| edits an exec's activities | yes (unlocked ones) | never (SELECT only) |
| loss reasons | cannot see | can, for their team |
| reassign | within their team | **any active exec, plus onto themselves** |

* **`is_my_managed_member()` is a SECOND helper, not a widened
  `is_my_team_member()`.** ~13 live coordinator policies route through the
  latter; teaching it a second reporting line would change all of them at
  once, and a mistake there is a silent cross-team leak on a role already in
  production.
* **`enforce_manager_lock()` and the leads UPDATE policy are a PAIR.** RLS
  restricts rows, never columns, so the policy hands the manager the whole
  team row and the trigger draws the line inside it. Removing either half
  silently guts the other. `owner_employee_id` is in the allowed list only
  because reassignment was explicitly asked for; its BOUNDS come from the
  policy's `WITH CHECK`, not the trigger.
* **Deactivating or demoting a manager who still has reports is HARD
  BLOCKED** — stricter than the coordinator rule, which blocks only the role
  change. Called out deliberately rather than quietly widened to both.
* **`fetchActiveSalesExecs()` filters on `CARRIES_OWN_LEADS`, not the literal
  `'sales_executive'`.** Managers work their own pipeline, so excluding them
  left their work invisible to every owner-facing report. Safe for the two
  team-scoped wrappers: a manager has neither a `coordinator_id` nor a
  `manager_id`, so `fetchMyTeamExecs`/`fetchMyManagedExecs` still return
  executives only — which is what keeps "a manager's team is their execs, not
  themselves" true.
* **`.vip-role-tag`** badges a manager `MGR` in the owner's Day Review table
  and heatmap — they're ranked among the execs, so without it their row is
  indistinguishable from a rep's.
* **Known gap:** the two real managers own no leads until their Excel import
  lands, so the populated "My day" half is only verified through a test
  account.

#### Business Development Manager

**The architect relationship person.** A BDM meets architects, gets them to
hand over qualified leads, enters those leads and pushes them to the owner,
who assigns each to a rep. The BDM then follows how their leads progress but
does not work them. Nobody reports to a BDM. Role value
`business_development_manager`, label "Business Development Manager", badge
"BDM". Built in `BDM.md` Steps 1–8 (2026-09-15) — its §3 holds the owner's
locked decisions; **don't reverse one without asking.**

* **The BDM is NOT in `CARRIES_OWN_LEADS`**, deliberately — otherwise they'd
  appear in Reassign/Assign dropdowns, the heatmap, Day Review and exec
  ranking, and a pool lead could be handed back to them.
* **Two frozen tags, and every BDM rule reads them.**
  `leads.bdm_employee_id` = which BDM brought the lead in;
  `parties.bdm_employee_id` (+ `bdm_since`) = which BDM's portfolio an
  **architect** is in (`parties_bdm_tag_architect_only` CHECK — never a firm
  or client). Stamped **by triggers** (`bdm_leads_before_write`,
  `bdm_parties_before_write`) when a BDM inserts; forced NULL for any other
  session; silently reverted on update unless the owner (or admin SQL with no
  `auth.uid()`, which is how imports set them). The app never sends either.
  Frozen rather than derived from the creator's *current* role, so a person
  changing role or leaving can't rewrite history — the Client Meeting bucket
  reasoning again. `created_by_employee_id` was locked the same way (it used to
  be client-forgeable).
* **The pool.** A BDM's capture asks **Joinery received?** (required; yes →
  the lead is created at `joinery_follow_up`, with a trigger-written
  `stage_history` row), a **Remark** (the lead's first `lead_remarks` row) and
  offers two saves: **Send to owner** (`owner_employee_id` NULL) or **Work it
  myself** (owner = the BDM, forward-only stages like an exec). All five
  sources are offered. **A pool lead is `owner_employee_id IS NULL AND
  bdm_employee_id IS NOT NULL`** — `src/lib/poolLeads.js` (`isPoolLead`,
  `NOT_POOL_LEAD_FILTER`, `applyPoolExclusion`) and the same predicate inside
  8 dashboard RPCs (`migration_bdm_handoff.sql`).
* **Pool leads are excluded from every owner/company figure until assigned**
  (owner's ruling) — the pool card is the only place they show. Every lead
  fetcher feeding a figure takes `includePool` (default **false**); only BDM
  screens pass true. The RPC predicate is role-aware, so a BDM still counts
  their own pool leads. **A new lead query feeding a company figure must apply
  the pool rule** or pool leads leak into owner totals.
* **Handoff.** `BdmPoolCard` sits at the top of `OwnerToday` (hidden when
  empty): joinery tag, waiting age, possible-duplicate hint (another lead whose
  client has the same 10-digit mobile), two-tap **Assign** to
  `fetchActiveSalesExecs()`. Assign and Lead Detail's Reassign share **one
  write, `assignLeadOwner()`** (`leadOwnerHistory.js`); the card passes
  `requireUnassigned` so a second owner's stale click writes nothing. On first
  assignment `bdm_leads_after_write()` hands the client's `created_by` and the
  site's `discovered_by` to the new owner (the BDM created them, and
  parties/sites UPDATE is creator-or-owner); architects/firms stay with the BDM.
* **A BDM can never change `owner_employee_id`** — not even to take a pool
  lead themselves. Enforced by a RAISE in the trigger, because WITH CHECK
  clauses are OR'd across policies and `own_data_or_owner_role_update` would
  otherwise allow `owner = me`.
* **Visibility (all additive `bdm_*` policies, role-guarded, hoisted).** A BDM
  reads their tagged leads and, for those, the client/site/contacts,
  `stage_history`, `lead_owner_history`, `activities` (the rep's work),
  `lead_remarks` and `loss_reasons`. May edit a tagged lead **only while it is
  in the pool**; after assignment the page is read-only with a "now with
  {rep}" note (`isMyPoolLead`/`isMyHandedOffLead` in `LeadDetail`), no quick
  actions, no Log activity. **Remarks can be added on every lead they brought
  in, at any stage, and on leads they work themselves** (owner, 2026-12-23;
  `canAddRemark`, `migration_bdm_remarks.sql`). **Never
  an exec's own lead, client or activity.** Architects/firms are universal for
  every role (`migration_architects_universal_visibility.sql`).
* **Notifications** (trigger-written, `app.skip_assignment_notifications`
  respected): `bdm_pool_lead` → every active owner (push only; the card is the
  in-app signal), `bdm_pool_nudge` → owners once after 24h waiting (queued by
  the Edge Function's scheduled run), `bdm_lead_assigned`/`_won`/`_lost` → the
  BDM. The BDM's in-app view is `BdmUpdatesLine` ("N updates on your leads ›",
  mounted inside `TodayGreetingHeader`, renders nothing for other roles) and the
  Dashboard's Handed over / Closed cards.
* **Screens.** Today (`BdmToday`: waiting-for-owner line → Follow-ups due |
  Architects to meet) · `+ New` (`BdmNew`: Lead / Architect toggle, BDM only —
  `createActionLabel()` names it "New") · Log Activity · Dashboard
  (`BdmDashboard`: Right now tiles → date range → Targets | Pipeline closed →
  Top 5 architects → Handed over | Closed → Closure forecast → Pipeline by
  stage; `?tab=leads` = My Leads, `?tab=followups` as for everyone) ·
  **My Architects** (`/architects`, grouped by firm, with an Upcoming
  follow-ups card; mobile tile on the BDM Dashboard) · Architect profile ·
  Follow-ups · Search (architects tagged "Yours"/"With {BDM}"). No `/team`, no
  `/employees/:id` — `EmployeeLink`/`EmployeeNameLink` render plain text when
  `canOpenEmployeeProfiles` is false.
* **Architects.** New Architect: name + 10-digit mobile required (an existing
  architect with that number blocks Save), firm optional, firm address only for
  a firm created there. **Architects to meet** = portfolio architects with no
  meeting by that BDM in `ARCHITECT_MEETING_DAYS` (14 — deliberately not
  `attention.js`'s ATTENTION_DAYS), the clock floored at `bdm_since` so an
  import doesn't flood. A lead is credited to one architect — the referrer if
  an architect, else the other party if one — via `sourcingArchitect`
  (`poolLeads.js`, Lead Detail's **"Sourced by {BDM} via Architect {name}"**
  line, seen by every role) and its id-level twin `architectIdForLead`
  (`architectStats.js`, every architect figure). Keep the two in step. **An architect's next
  meeting is an ordinary follow-up** (owner's ruling, Step 7): no outcome
  field, no scheduled-meeting concept, "Log activity & close" as for a lead.
* **Log Activity's Call can anchor on an architect instead of a lead**
  (2026-09-17) — a "Who's this call with? / A lead / An architect" toggle
  (`canAnchorOnArchitect` in `ActivityLog.jsx`), BDM-only: the plain lead
  picker is often empty for this role, since a BDM's day-to-day relationship
  is with architects, not owned leads. In architect mode it reuses Architect
  Meeting's own anchor path verbatim — same `PartySearchOrCreate`, same Firm
  field (`showFirmField`), same party-anchored "Next follow-up" — but writes
  `activity_type = 'call'` with `party_id` set and `lead_id` null, **not**
  forced to `'architect_meeting'`; `anchorOnArchitect` is `true` for either
  case and is what every Architect-Meeting-only check (`showFirmField`,
  `needsAnchor`, the party insert, the follow-up's `activityType`) now reads
  instead of the literal type. Deliberately narrow to Call — see "Party is
  not a fallback anchor" above.
* **Architect profile (`/architects/:id`) opens for every role**; every figure
  is what the viewer's RLS returns, and anyone but the owner is told so.
* **Targets.** `BDM_METRIC_OPTIONS` (`bdm_architect_meetings`,
  `bdm_joineries_received`, `bdm_leads_generated`), `bdm_`-prefixed so no
  legacy exec `metric_name` can read as a BDM target; computed by
  `computeBdmTargetActuals` (`bdmDashboard.js`). Kept out of `METRIC_OPTIONS`,
  so BDMs never reach the heatmap or `blendedAttainmentFor`. **Set only in
  Architect Network.** `targets.metric_name` has no DB CHECK.
* **Architect Network (`/network`, owner only)** — sidebar link after My
  Team, mobile tile on the owner Dashboard. Tabs in the URL: **BDMs** ("What the BDMs did
  today" — the owner's team table re-used via `DayReviewCard`'s `columns`/
  `groups` props and `buildBdmDayRows`: Total · Calls · Meetings (architect +
  both client buckets, one column, owner's ruling 2026-09-24) · New leads ·
  Joineries (a subset of New leads, the BDM-target rule) · Done/miss; its own
  ‹ › day stepper, independent of the range below; a row opens the ordinary
  day sheet with `bdmStats` tiles; same `fetchDayReview` cache key as Today →
  date range → one `BdmNetworkCard` per active BDM: targets vs actuals, pool waiting,
  handed over, won, win rate, architects to meet, "+ Set targets" setting all
  three at once via `PeriodPicker`, blank = leave alone) → Top 5 architects
  company-wide; **Architects** (`ArchitectDirectory`: search, With BDM / Not
  with a BDM filter, sortable, all-time figures, pool leads excluded). The owner
  moves an architect between portfolios **one at a time** from the profile's
  "Change" control, which restarts the 14-day clock. **Firms** (`FirmDirectory`,
  one row per firm, every row a link — see the firm page below).
* **The firm page (`/firms/:id`, `/firms/by-name?name=`, `FirmProfile.jsx`,
  2026-10-09)** — every Firms-tab row opens it, owner only (the tab's own gate,
  `canSeeArchitectNetwork`; not linked from anywhere else, the owner's choice).
  Read-only. Sections: two 4-tile strips (Leads sent / Open pipeline / Won value /
  Win rate, then Architects / Meetings / Latest lead / First lead) → **Where the
  leads stand** + **Leads over time** → **Who handles this firm** → **Architects
  at this firm** → **Meetings | Referred leads**. Load-bearing:
  - **A firm has no figures of its own.** Everything is the pooled answer for the
    architects AT the firm, from the reducers the Firms tab and architect pages
    already run (`summariseArchitectLeads`, `buildDirectoryRows`), so a tile can't
    read differently from the row that opened the page; `firmProfile.test.js` pins
    it against `buildFirmRows`. Pure rules live in `src/lib/firmProfile.js`.
  - **Two routes because a firm is two things.** A saved firm record is
    `/firms/<party id>`; one that exists only as text typed on its architects
    (`firm_name`, no `firm_party_id` — 23 of the 62 firms on 2026-10-09) is
    `/firms/by-name?name=…`, **in the query string, never the path**, since typed
    text can hold a "/". `firmPath(row)` builds both. The name match mirrors the
    Firms tab's grouping key exactly (lower-cased, **not trimmed**):
    `fetchArchitectsAtFirm` does an escaped `ilike` and re-checks in JS.
  - **Who handles the firm** (owner's brief: the BDM, and the execs and managers
    "associated with, visited, or with clients who have architects from" the firm)
    is `buildFirmPeople`, one row per person: **BDM** by portfolio (architects
    tagged to them) and leads brought in; **execs/managers** by leads they now own
    (with open/won value), **site visits and client meetings (either bucket) they
    logged on those leads**, and **meetings with the firm's architects**. A person
    shows only if some figure is above zero; BDMs first. **Calls are not a visit
    and are not counted.** Visits come from `fetchActivitiesOnLeads` (the leads'
    ids, chunked at 200).
  - **Stages show only the ones holding a lead** (a firm averages 1–2 leads;
    twelve zero rows say nothing), bars are an honest share of the firm's leads
    (measured: 6.2px per lead on every row). **Leads over time is a 12-month strip
    of counts, tinted none / one / several — not a bar chart**, because the real
    data (most firms 0–2 leads, the biggest 13) would draw identical bars.
    **Import-dated leads are counted and named in a footnote** (`hasImportDate`,
    the rule the New-leads-by-source popup tags), not hidden.
  - **`FIRM_QUIET_DAYS` (90) is a number chosen here, not ruled by the owner** —
    the "gone quiet" mark on Latest lead. Tune it in `firmProfile.js`.
  - `fetchLeadsForArchitects` now also selects `external_reference_id` and the
    owner's `role`, and `fetchArchitectMeetings` the logger's `role` — shared with
    the architect profile, which ignores them.
  - **Known data issue, left for the owner:** the Firms tab can list one firm
    twice — "Living Space" (a saved record) and "LIVING SPACE" (typed text on other
    architects) — and 23 firms are typed names that are really people's names. A
    firm merge doesn't exist.
  - **Verified 2026-10-09 as the owner:** against firm 1084 ("malwa builder", 13
    leads) an independent query returned the same 13 leads, the same visits (3) and
    client meetings (1 new + 5 old = 6) per person, the 8 calls excluded, and both
    architect meetings; the typed-name route on "ARC SAMRIDH"; Habitat (9
    architects) and Living Space (BDM + manager + exec). 375px, 1024px and 1076px
    (no horizontal scroll, no clipped header — "CLIENT MTGS" had 0px of slack at
    1024px before the grid was tightened) and dark mode (contrast measured: filled
    month cell 4.69:1). **Not driven:** the other roles (the routes use the same
    gate as `/network`, so a non-owner is bounced), a real phone.
* **Which BDM brought a lead in is visible everywhere that lead is**, not
  just on BDM/owner screens — see `BdmChip` under Design system's Universal
  linking. Every role sees it; the owner's ruling was that a lead's rep,
  coordinator or manager should be able to tell at a glance too.
* **The owner's Follow-ups page lists every active BDM (2026-10-05).**
  `FollowUpsCard`'s per-person table is "Exec / BDM" with a BDM tag, the
  BDMs seeded from `fetchActiveBdms` (same cache key as Architect Network) so
  one with nothing in the period reads 0 rather than going missing — before,
  a BDM appeared only once he had a reminder, unlabelled, via the roster
  fallback. Their reminders were already in All reminders (the owner's RLS
  returns the whole company) and a row tap filters to them as for an exec.
  **Owner only** (`canSeeBdmFollowUps`): no other role's RLS can read a BDM's
  reminders, so a coordinator's table with a BDM row would say "no reminders"
  about work they cannot see. A coordinator/manager/exec/BDM's page is
  unchanged (the BDM's own tab has no team table).
* **`validate_employee_role_assignment()`**: a BDM carries no
  `coordinator_id`/`manager_id`, and **can't be deactivated or demoted while
  any architect is tagged to them** (hard block).
* **Known, deliberately left:** a BDM's "Set follow-up" on a pool lead creates
  their own reminder that keeps counting on the lead after handoff;
  `FollowUpForm`'s lead picker lists only leads the BDM owns. The real BDM's
  portfolio is empty until the owner's architect import runs.

#### Production Executive / Estimation Executive (the RFQ desk — live 2026-10-06)

`production_executive` ("Production Executive", Harjot — checks an RFQ
against Lixil's technical limits) and `estimation_executive` ("Estimation
Executive", Harpreet — raises it with Lixil, records the quote). The owner
named them; "Production" is the owner's word, not a mistake for "Technical".
**`RFQ-DESK.md` (repo root) is the plan and its §3 the locked decisions.**

**What exists (2026-10-06): the role values, Step 1's database and Step 2's
role plumbing.** `migration_rfq_desk_roles.sql` widens `employees_role_check`;
`roles.js` lists both in `ROLE_OPTIONS`. **Step 1's database is live**
(`migration_rfq_desk.sql` — see Outstanding migrations and RFQ-DESK.md §5) and
**its switch is ON since 2026-10-06 09:26 IST** (owner's choice): every RFQ
Raised creates a `with_technical` desk RFQ and an `rfq_new` alert. **Launched
the same day** (Steps 3–6 merged to master): no real RFQ had been logged
between the switch and the launch, so there was no backlog to clear and
`live_from` was left at 09:26 rather than re-stamped.

**Step 2 (2026-10-06):** both roles get Today, a **read-only Lead Detail** and
Profile. They also got Search at Step 2; **the owner took it away again the
same day** (see "Only the leads in their own process" below), so their nav is
Today alone at both widths (no FAB slot). Today is still the **"Your RFQ desk is being set
up"** card (`RfqDeskSetupToday`), now with a Search line; the queues are
Steps 4–5. `canSearch`/`canOpenLeads` admit them; `canSeeSalesDashboard`
never will. `canReviewRfqs` (production + owner), `canEstimateRfqs`
(estimation + owner) and `canSeeRfqDesk` (owner) mirror the SQL action
functions' own role tests and are wired from Step 4/5/7 on. Their RLS
(`desk_select` → `desk_lead_ids()`) reaches **only the leads in their own
process** — lead, parties, site, contacts, stage history — plus the
company-wide architects/firms every role reads; **not** activities, remarks,
follow-ups or ownership history.

**Only the leads in their own process (owner's ruling, 2026-10-06 —
`migration_rfq_desk_in_process.sql`).** The Production Executive reads a lead
only while it has an RFQ waiting at the technical check; the moment they
approve or send it back, it's gone for them. The Estimation Executive reads
leads with an RFQ waiting for estimation or with Lixil, **plus** open (not
won/lost) leads whose newest non-withdrawn desk RFQ is a quote — that's where
"Start a price revision" lives. `desk_lead_ids()` is the one place that
decides it; every desk policy reads it. The `rfqs` rows themselves stay
readable (their Today strips count their own decisions). Lead Detail says
"This lead isn't in your queue" with a Back to Today button instead of "Lead
not found", and a decision made there that takes the lead out of their
process ("Approved — it is with estimation now. This lead has left your
queue.") replaces the page rather than leaving a copy they can't refresh.
Harjot's "An RFQ you approved was sent back" rows (`RfqUpdatesCard`) are no
longer links — the lead has left his process — and name it "Lead #id" when
its name is no longer readable.
Lead Detail therefore has a desk branch (`isDeskViewer`, owner's rulings
2026-10-06): main column + rail like a BDM's handed-off lead, **no Call
client** (the client's number is plain text, not `tel:`), no Log activity, no
quick actions, no mobile action bar; Remarks hidden, the health pill and Last
touch off ("not visible to the desk"), the timeline titled "Stage history".
**Architect names are plain text for them** (Lead Detail and Search), since
`canOpenArchitectProfiles` excludes them. Also fixed for everyone:
`canLogActivityHere` now requires `canLogActivity(role)`, which the desk roles
slipped past. Not in `CARRIES_OWN_LEADS`. **Verified 2026-10-06** as both
test logins at 375px and 1280px (nav, Today card, Search lists architects as
plain rows, `/dashboard` `/activity` `/leads/new` `/team` `/architects/:id`
bounce, an unreadable lead says "Lead not found"), and **on a real lead** via a
throwaway test lead + RFQ Raised (deleted afterwards): both desk logins at
1280px and 375px saw the read-only page with no buttons, no `tel:` link, the
architect as plain text, "not visible to the desk", "Stage history", no
sticky bar; the test production-exec could read that one lead and nothing
else, and got exactly one `rfq_new` alert; Search found it by site and client.
The test exec's own view of the same lead was unchanged at both widths.

**Step 3 — the exec side** (live 2026-10-06; RFQ-DESK.md §3 "Step 3 rulings"). `src/lib/rfqDesk.js` holds the
pure rules (segments — a closed list pinned to the SQL CHECK by
`rfqDesk.test.js` — statuses, "Fresh"/"R1" labels, `canWithdrawRfq` mirroring
`rfq_withdraw()`, `latestDeskQuote`, `isDeskLive`); `rfqQueries.js` the reads
and the two exec actions. **Log Activity → RFQ Raised** asks Number of windows
and Product segment (both required) and, while the switch is on, no longer
moves the lead or stamps `rfq_raised`/`rfq_raised_at` — the approval does
(re-read at submit; a failed read falls back to the old behaviour). **Lead
Detail** has an "RFQs" card under Deal progress (`LeadRfqCard`; Withdraw,
"Mark quote sent to client"), and Sales progress locks Quote value once a desk
quote exists. **Today** has `RfqUpdatesCard` (sent back / quote in) mounted in
`TodayGreetingHeader`. The Edge Function pushes the five `rfq_*` kinds
written at or after `live_from` (older ones are stamped handled unsent) — **if
`live_from` is ever moved, mind that boundary before redeploying it**.
`migration_rfq_desk_advance_fix.sql` (run and verified live 2026-10-06)
makes an approval move a lead still before RFQ Raised whatever the RFQ's
kind.

**Step 4 — the Production Executive** (live 2026-10-06; RFQ-DESK.md §3 "Step 4 rulings").
The Production Executive's Today is `ProductionToday` (brand v2 since
2026-12: queue left, month card right on desktop — see "Screen 5" in the
brand v2 list; it was `.vip-narrow`, one column): the greeting bar, a "this month" strip of their own
decisions (`technicalMonthStats`), then `TechnicalQueueCard` — every
`with_technical` RFQ oldest first, the age amber at 1 / red at 2 **working
days, Sundays not counted** (`workingDaysWaited`, `RFQ_WAIT_LIMITS`, and the
label switches to "N working days" at the same moment so number and colour
agree). **Approve (two taps) and Send back (optional note) are ONE component,
`RfqReviewActions`**, rendered by the queue AND by Lead Detail's RFQ card for
`canReviewRfqs` (production + owner) — don't split them. An approval on Lead
Detail re-reads the lead (`fetchLeadAfterRfqMove`), since the database moved
its stage. A click on an RFQ that moved on (23514 / P0002,
`isRfqMovedOnError`) drops the row with the database's own message.
`RfqUpdatesCard` also lists `rfq_bounced` for whoever approved. **Both desk
queues re-ask every minute while on screen** (`DESK_QUEUE_REFRESH_MS`,
2026-10-31) — the desk keeps Today open all day, so the usual "refresh on
returning to the app" never fired and a new RFQ sat unseen until a click.
**`supabaseFetch.js` now
invalidates the cache after a WRITING RPC** (`isWriteRequest`: every `rfq_*`
function and `delete_lead_totally`) — every other `/rpc/` is still a read; a
new function that writes belongs in that list.

**Step 5 — the Estimation Executive** (live 2026-10-06; RFQ-DESK.md §3 "Step 5 rulings").
The Estimation Executive's Today is `EstimationToday` (brand v2 since
2026-12, two lists side by side — see "Screen 5"; it was `.vip-narrow`; the
buttons are now "Mark raised with Lixil" and "Record quote"): the
greeting bar, a "this month" strip (`estimationMonthStats`), then
`EstimationQueues` — "Waiting for estimation" above "With Lixil", **both
from one read and one set of rows**, so "Raised with Lixil" moves a row down
with no refetch; each list longest-wait-at-its-step first
(`sortRfqsByWait`); ages amber/red at 1/2 working days for estimation and
5/7 for Lixil. **`RfqEstimationActions` is the one implementation** of
Raised with Lixil (one tap, §3), Send back, Withdraw (a price revision only —
the SQL won't send one back) and Quote received (reference, value without
GST read back in rupees, date) — rendered by the lists AND by Lead Detail's
RFQ card for `canEstimateRfqs` (estimation + owner). **Price revisions start
on Lead Detail** ("Start a price revision" on the current quote,
`canStartPriceRevision`), never on Today. Both desk steps share
`RfqQueueRow`, `RfqSendBackForm` and `RfqWithdrawControl` — change a row or
the send-back form there, not in a copy. Both strips are the Day Review's
`DayKpiStrip`. The "being set up" Today card is gone.

**Changing an RFQ's number (owner's ruling, 2026-12-25).** The Estimation
Executive and the owner can set any RFQ they can open to Fresh or R1, R2…
(`rfq_set_number()`, `canRenumberRfq`, `migration_rfq_set_number.sql`). The
Fresh / R1 tag is the button (`RfqNumberTag`, one component) on estimation's
two lists and on Lead Detail's RFQ card; the owner's RFQ Desk stays view only.
The RFQ's kind follows the number, and so does the RFQ Raised activity behind
it, so dates and reports agree; a price revision keeps its kind. Targets already
counted stay counted. On a lead with a hand-set number the next RFQ continues
from the highest standing one. Each change is an `rfq_events` 'renumbered' row.

**Product segments = the product portfolio (owner's ruling, 2026-10-06).** The
RFQ Raised form's "Product segment" chips are VIPSAR's ten products —
`RFQ_SEGMENT_OPTIONS`, in the owner's order (Tostem, IN16, GIESTA, Noki, Sky
Light, Wrapping Bars, StoneLam, VOX, PremiAL, Others), the same order as every
product picker: `products.sort_order` (`migration_products_order.sql`), which
`fetchProducts` orders by (`productOrder.js`'s `compareProducts` breaks ties;
`productOrder.test.js` pins the two lists name for name). Windows
and Facade are gone (`migration_products_portfolio*.sql`). The products
themselves are rows in `products`, never a list in code — every screen that
names a product reads that table.

**Several products per lead, quoted per product (owner's rulings,
2026-10-06 — `migration_lead_products.sql`).** A lead has a LIST of products,
`leads.product_ids`, edited by ONE component, `ProductPicker`, on both Lead
Detail's Sales progress and the RFQ Raised form ("one column"): the form opens
on the lead's list and saving sets it; the RFQ keeps a frozen copy
(`rfqs.product_ids`, shown by `rfqProductsLabel`). The Estimation Executive's
Quote received takes **one value per product** (all required,
`rfq_record_quote_lines`); their sum is the quote value, the split is
`quote_lines` on the RFQ and the lead. **Only an owner or a sales manager types a
quote value** (2026-10-09, see Sales progress; a manager only while no desk quote
is on file) — for everyone else Sales progress shows it read-only with the split. Every by-product figure
reads `productShares.js` (`leads_category_breakdown()` is the same rule): one
product → the whole value; several → each its quote line scaled to the deal
value (a won deal's order split in the quote's proportions); what can't be
placed is "Not split yet", never guessed. A lead counts under EACH of its
products (Leads by product, its drill-down, Orders booked's Product filter and
By product), so those rows can total more leads than exist — the card's Total
counts each lead once and a footnote says so. `useProductMap()` is the one way
to name a product id. `productShares.test.js` pins the rule.

**Step 6 — reporting** (live 2026-10-06; RFQ-DESK.md §3 "Step 6 rulings").
**An RFQ counts toward the exec's RFQ Raised target once per lead, on the day
it passes the technical check**, credited to `raised_by_employee_id` — decided
by the database at approval and frozen (`rfqs.counts_toward_target`); it stays
counted if estimation later sends it back; revisions and price revisions never
count again. An RFQ Raised logged before `rfq_desk_settings.live_from` counts
the old way, by its logging day. **One rule, `computeActivityActuals(activities,
byEmployee, rfqCounting)`** (`TargetsVsActualsCard.jsx`), fed by
`fetchDashboardPeriod`'s `rfqCounted` + `rfqLiveFrom`: the targets card,
heatmap, Overall and RFQ log drill-downs and the Sales Exec Profile's "RFQs
raised" tile + rank pill all read it — **a new RFQ figure must too**. Activity
counts and the Activities logged popup stay a raw tally on purpose.
**Needs Attention's `pending_rfq` bucket is now "RFQs back with the exec"**:
for a lead with a desk RFQ, its newest non-withdrawn one sent back with nothing
re-logged, or quoted and not marked sent to the client since the quote came in,
for `RFQ_BACK_DAYS` (2) — the RPC's `p_rfq_back_days` must match; a lead with
no desk RFQ keeps the old 3-day "raised, no quote" rule. Every client-side
fallback (Dashboard, My Team, `useAttentionBuckets`) passes
`latestDeskRfqByLead` — leave it out and the fallback disagrees with the RPC.
The exec who raised an RFQ keeps reading it after the lead moves
(`rfqs_raised_by_select`). The Excel export gained optional "RFQ desk status"
and "Lixil quote ref" columns, and "RFQ raised on" reads **"RFQ approved on"**
(same id).

**Step 7 — the owner's RFQ Desk** (`/rfq-desk`, `RfqDesk.jsx`; RFQ-DESK.md §3
"Step 7 rulings"). Owner only (`canSeeRfqDesk`): a sidebar link after Architect
Network and a phone tile on the owner's Dashboard, both reading that one flag.
**One page, view only** (owner's rulings): "Right now" — three lanes
(Technical check | Estimation | With Lixil; side by side from 1024px, stacked
below) of the same `RfqQueueRow` the desk sees with no actions, 5 per lane then
"+N more", and "Sent back, waiting on the exec" (a sent-back RFQ that is still
its lead's newest non-withdrawn one — Needs Attention's pick), opening in
place; then "Over the period" — the Dashboard's `DateRangeSelector` with its
**own** memory (`vip-filters:rfq-desk`, Month by default; `usePeriodOffset`
takes the key), a 4-tile strip (raised, quotes received, sent back, price
revisions) and four cards: Turnaround, Send-backs by exec, Sent back after
approval (the technical check's misses, "N of M approved"), Price revisions.
Every figure is `rfqDeskReport.js`'s, pure and tested. **Turnaround** counts
each RFQ in the period its step ENDED, as working time with Sundays removed
(`workingMs`), shown as the median and the slowest 1 in 10 (nearest rank);
under a day in hours. **Send-backs by exec** is a cohort — the RFQs each exec
raised in the period and how many of those were sent back — not send-backs
dated in the period. Price revisions are left out of "raised", the technical
step and end to end. Reads: `fetchRfqDeskLive` (open + sent-back RFQs, plus the
other RFQs on sent-back leads) and `fetchRfqDeskPeriod` (any RFQ with a step
in the range). **Built on launch day with no real data** — tables and counts,
no charts; choose chart forms once real weeks exist (UI-DESIGN.md).

**The RFQ popups (owner's ruling, 2026-10-06).** Every figure under "Over the
period" opens a breakdown popup — the four strip tiles, each Turnaround row,
each Send-backs-by-exec row (opens on that exec) and the cards' "Details ›" —
and so does every tile of both desk Todays' "this month" strips (each tile is a
button now: `DayKpiStrip` renders one when a kpi has `onClick`). The lanes
don't (a lane is its list). **One panel kind, `rfqBreakdown`**
(`RfqBreakdownBody` in `DrilldownPanel.jsx`), built by
`rfqDeskPanels.js`'s `buildRfqPanel({ focus, rows, ctx, initial })` — pure,
one FOCUS per figure saying which RFQs it counts, how they're dated, its four
figures and its breakdowns ("By exec", "By office", "By kind", "Where they are
now", "Approved by"). Filters: Exec (select), Office, Kind, Step (chips),
through the shared `OwnerStageFilters` (now with `ownerLabel`); a facet with
one choice hides itself. Load-bearing:
- **A focus counts exactly what its figure counts** — `rfqDeskPanels.test.js`
  pins every focus against `rfqVolume` / `turnaroundByStep` /
  `bouncedAfterApproval` / `priceRevisionSummary` / `technicalMonthStats` /
  `estimationMonthStats`. A new figure gets a focus and a line in that test.
- **The figures ignore the Step filter** (it narrows the list, and the popup
  says so) and **a breakdown never filters by its own dimension** — so "Sent
  back" (the `sentBack` focus: the RFQs raised, opened on Step = Sent back)
  still shows the share of every RFQ raised.
- **The desk's "Typical check" / "Typical Lixil time" tiles now read the
  popup's own figure** — working time with Sundays out (`workingMs`), where
  they used to be plain elapsed time — so tile and popup can't disagree.
- The desk reads only its own process, so in their popups a lead that has left
  it is "Lead #id", not a link, and the Office facet only knows the leads they
  can still read. The month reads and `fetchRfqDeskPeriod` now select
  `DECISION_SELECT` (the queue row + `sent_back_by`, `lixil_raised_by`,
  `quote_received_by`).

#### Accountant (post-sales — Step 1 built 2026-12-21, no screens yet)

`accountant` ("Accountant", Jaspreet Kaur). **`POST-SALES.md` (repo root) is
the plan and its §2 the owner's rulings (P1–P14).** The flow: a Tostem lead
marked Won while the switch is on → the `orders_from_won` trigger on `leads`
opens an **order** (one per lead) and alerts every active accountant
(`order_won`) → she records ONE booking amount (amount, payment mode, note; the
CRM stamps the time) → the order is **booked** and the Estimation Executive can
read it and its lead (read-only, the RFQ desk's page). Load-bearing:
* **Order details only (P14).** She has no policy on `leads`, `parties`,
  `sites` or even `orders`; her one read is `accountant_orders()` (SECURITY
  DEFINER), which returns the naming fields `orders.js`'s `orderLeadName()`
  feeds to `leadName.js`, the lead's CURRENT `order_value`, won date, owner,
  office and the token. `canOpenLeads` excludes her. A push opens Today, never
  a lead.
* **No order value on the order (P12)** — the final quotation keeps changing
  until dispatch, so every read joins `leads.order_value`.
* **Writes only through `order_record_booking(order)`** (accountant or owner,
  once — a plain yes, no figure kept since 2026-12-23) and
  **`order_undo_booking()`** (owner only). The old amount functions and
  `canCorrectBooking` / `canSeeOrders` / `canSeeBookedOrders` are gone. The table grants
  nothing; `order_events` is the append-only money trail (owner reads it).
  `roles.js`' `canRecordBooking` / `canUndoBooking` mirror them; `supabaseFetch`'s `WRITE_RPC` names
  `order_*`.
* **A won deal is never reopened (P11)**; if one ever is, its order stays.
* **Tostem only** — the trigger skips Seaform, `CONFIG.postSales` gates the
  flags, `orders` has `business_scope`.
* **The screens (first draft, 2026-12-21; theme section 54, wrapper `.vip-or`).**
  Owner's picks: Booked orders is **its own page**, the owner reaches the
  accountant's screen through **a new Orders page**, and her Today has **a
  3-figure strip**.
  - **Her Today = `AccountantToday` (`Orders.jsx`)**: greeting bar, then
    `OrdersBoard` — strip (Waiting · Booked this month · Received this month,
    `ordersMonthStats`, by the token's recorded time), then "Waiting for
    booking amount" (longest waiting first) and "Booked" (latest first, 20 at a
    time). Phone: a Waiting/Booked switch (`.vip-e2-seg`); desktop: side by
    side (`.vip-e2-cols`). One read, `fetchAccountantOrders`.
  - **`OrderPanel`** (`.vip-dd-panel`): a waiting order opens on the Record
    form (amount on the number keypad, four mode buttons, note; the button
    reads "Record ₹25,000"; the date is never typed); a booked one on its facts
    and token, an **owner** also gets **Correct** (same form, pre-filled,
    "Save correction"). Then a success card. Nothing in it links to the lead.
  - **ONE Orders screen (owner's ruling, 2026-12-21: "three screens with the
    same data" — don't add a second orders page).** `/orders` for the owner
    and the coordinators is `OrderStages.jsx` (Waiting · Ready · Site visits ·
    Ready to measure; rows open the lead) — the former Won orders screen
    exactly (owner: no booking-amount button, no money figure on it). So the
    owner has no screen to record or correct a booking amount; don't add one
    without asking. The accountant's Today is
    unchanged. There is no Won orders page; the Step 3 text below that names
    `/won-orders` means this. The bullet that follows is history.
  - **`/orders`** (`canSeeOrders`): the same board for the owner — a side-rail
    link (`showOrdersLink`, hidden for the accountant, whose Today it is) and a
    phone Dashboard tile.
  - **`/booked-orders`** (`canSeeBookedOrders`, `BookedOrders.jsx`): every
    booked order, latest booked first, each row a link to the lead (the desk's
    read-only page). The token is not shown there. **For the Estimation
    Executive it is a tab at both widths** (her bar: Today + Booked orders);
    **the owner has no Booked orders** (removed at their word, 2026-12-21 —
    their Orders page lists the booked deals). AppNav and ProtectedRoute call
    `tabRoutes.js`'s `isTabRoute(pathname, role)` instead of `TAB_ROUTES.has`.
  - **Verified 2026-12-21 as the owner** at 375px and 1280px, light and dark:
    the real reads (both empty, switch off) and the layout with sample rows
    held in that tab's memory only (nothing written); the owner's phone bar is
    unchanged. **Not driven:** a real save (no order exists while the switch
    is off), the accountant's own session (no test login) and the Estimation
    Executive's session (not signed in on its port).
* **The database half is verified live** (2026-12-21, `verify_post_sales.sql`
  T01–T21: switch off/on, Tostem only, one order and one alert per win, test
  scope, P12/P13/P14, the Estimation Executive's read before and after the
  token). The Edge Function carrying the `order_won` push is deployed
  (2026-12-21). **Not yet exercised:** that push on a real phone, and any screen.
* **Step 2 — the two documents and the first site visit (built, deployed,
  migration run and verified 2026-12-21; switch still OFF; POST-SALES.md §6,
  rulings P15–P24).**
  `migration_post_sales_step2.sql`: `orders` gains the two ticks
  (`joinery_details_*`, `design_sheet_*`), `order_visits` (one row per visit;
  Step 2 writes the `initial` one), `site_engineers` (Priyanshu, Vishal, Sunil —
  names, no login, changed by SQL), `order_tick_document()` /
  `order_set_first_visit()` (the order's coordinator or an owner; the visit
  refuses until both documents AND the token are in — P4 — and a past day),
  `coordinator_orders()` (SECURITY DEFINER: the orders the caller handles, with
  the client's mobile and site, the amount to an owner only), and two alerts —
  `order_docs_due` (Won → the order's coordinator) and `order_visit_set` (→ the
  lead's owner, on set and on every change). **Who handles an order (P9) is
  `order_handler_ok()`**: an owner; a coordinator when the lead's owner reports
  to them, or the lead's owner is a BDM and they are
  `post_sales_settings.bdm_orders_coordinator_id` (Harsimran Kaur). Such a BDM
  deal's coordinator can't open the lead (no policy reaches it), which is why
  the page carries the client's mobile and address.
  - **The booking amount left the table grant.** `orders` is now COLUMN-granted
    without `booking_amount/_mode/_note`, so the lead page can show progress to
    everyone who opens the lead (P24) without the figure reaching an exec. **A
    table read naming a money column fails whole** — `ordersStep2.test.js` pins
    `ORDER_SELECT` and the grant. The figure reaches people only through
    `accountant_orders()` / `coordinator_orders()`. Hence **deploy the app
    FIRST, then run the migration** (the previous build's Booked orders selects
    the amount).
  - **Screens (first draft; the Step 2 side panel is gone, see Step 3):** both
    alerts also show on Today's `AssignedLeadsCard` (heading becomes "N updates
    for you"). Won orders and the lead page's section are described under Step 3.
  - **Verified 2026-12-21** in the browser as the owner (1280px, 375px) with
    sample rows held in the tab's memory only, and the coordinator's rail link +
    phone tile on 5182; the database half by `verify_post_sales_step2.sql`
    (T01–T19 PASS). **Not driven:** a real tick or visit save from the screens,
    the pushes on a real phone. Office names on the order screens (Step 1's too) now
    go through `territoryLabel` — they printed the raw "ludhiana".
* **Step 3 — the whole journey on the lead page, and the site visit log
  (built 2026-12-21, POST-SALES.md §6, rulings P25–P27; see Outstanding
  migrations for whether the SQL has run).**
  - **"After the win"** (`LeadOrderCard.jsx` + `OrderForms.jsx`, theme section
    56): a **Next step** line, then Booking amount → Documents → Site visits
    (cards "Visit 1, 2…") → Ready for final measurement. First thing in a won
    lead's main column; **on a phone its own tab, opened first** (tabs: After the
    win · Overview · Quote · Activity · Details). Nothing renders for a lead with
    no order. **Everyone who can open the lead reads it; only `canHandleOrders`
    (the order's coordinator or an owner) gets the switches and forms** — never
    add the booking amount here (P24).
  - **Visits** (`order_visits`): the first is `order_set_first_visit()` (alerts
    the exec, again if moved); what a visit found is `order_record_visit()`
    (date ≤ today, engineer, site stage from the CRM's five — which also writes
    `sites.site_stage` unless a later visit already did (P20) — civil ready,
    points to fix, ready for measurement, remarks; not ready needs a next date
    + engineer or "not known yet — client will call"); a visit nobody planned can
    be added; `order_set_next_visit()` plans or moves a revisit and alerts
    nobody. At most one planned visit per order.
  - **`/won-orders` is an organiser only**: Waiting · Ready for first visit ·
    Site visits (no date first, then soonest) · Ready to measure; every row links
    to the lead. A phone switches between them; 2×2 from 1024px, four columns
    from 1280px. The rules are `splitWonOrders`/`orderNextStep`/`journeySteps`
    in `orders.js` (+ `ordersStep3.test.js`).
  - **The BDM-deals coordinator (P27) reads a BDM won deal's lead through
    `bdm_order_lead()`, not a policy on `leads`** — a policy would have put those
    deals in her All Leads, Search and booked figures. `fetchLeadDetail` falls
    back to it when the ordinary read finds nothing and marks the page
    `orderViewOnly`: **no edit, no quick actions, no Log, no remarks** (`canEdit`
    and friends are all switched off by that one flag); "After the win" works as
    for any handler. Don't widen it into a lead policy.

### Data isolation — audited, don't re-litigate

A full audit traced "a sales exec only sees their own data and only changes
their own leads" against `rls_policies.sql` and every call site. **Verified
clean:** all writes are backed by real RLS `WITH CHECK` clauses, so a UI gate
bypass fails server-side and UI gates are convenience, not the boundary;
`/team`, `/employees/:id`'s role check and the owner-only Dashboard cards all
hard-block rather than CSS-hide; Home, Needs Attention, Search's "Worked
with", Closure forecast and Targets vs. actuals read only RLS-scoped tables.

What it found, all since fixed:

* **`stage_history` SELECT was open to every active employee.** The
  *displayed* numbers were never wrong — each consumer drops rows whose
  embedded `leads(...)` came back null — but the raw network response carried
  other reps' rows. Scoped at the RLS layer; the client-side null-embed
  filters are deliberately kept as belt-and-braces.
* **`EmployeeProfile` fired its fetches before the role redirect** (see that
  section).
* **`employees` SELECT is open to any active employee** (name, mobile, email,
  role) — a documented, deliberate exception needed for name lookups,
  `EmployeeLink` and the "Accompanied by" dropdown. Left as-is, but
  `fetchEmployeeProfile` stopped selecting `mobile`, which it never rendered.
* **Drill-down panels were labelled "Company" for everyone.** Every
  `build*Panel` now takes a `scopeLabel` defaulting to `'Company'`, and
  `Dashboard.jsx` passes the viewer's own name for a non-owner. Note
  `buildAgeingPanel`'s fourth arg, `queueActions`: Dashboard passes `false`
  explicitly, because that flag used to be *derived* from
  `scopeLabel !== 'Company'` and would otherwise have switched Needs
  Attention's rows into Today's swipe queue as a side effect of the label.

### PWA installability

Icons were generated from the source PDF. **The PDF's artwork had rounded
corners baked in, which is wrong for a maskable icon** (Android expects a
flat full-bleed square and applies its own mask), so the mark was extracted
pixel-precise and recomposited onto a plain square with no pre-rounding. The
regeneration script was a one-off and isn't in the repo.

**`src/sw.js` must call `skipWaiting()` and `clients.claim()` itself — do not
remove them.** `registerType: 'autoUpdate'` only injects those under the
default `generateSW` strategy; this project uses `injectManifest`, so the
config read as "auto update" while the built worker contained neither call. A
worker without `skipWaiting()` sits in **waiting** until every client for the
scope closes — a tab closes routinely, but **an installed PWA is backgrounded
rather than closed**, so it kept serving the old shell indefinitely. That was
the "the app and the website look different on mobile" production bug.
`cleanupOutdatedCaches()` went in alongside, or every deploy leaves another
full shell copy in storage forever.

**There are no `display-mode: standalone` rules anywhere in the stylesheet**,
so standalone and browser render identically apart from
`env(safe-area-inset-*)` resolving to real values. **If the two ever look
different again, suspect a stale worker before suspecting CSS.**

**The app-shell precache was removed.** `src/sw.js` caches nothing; it is a
few hundred bytes of push handlers plus a deliberate no-op `fetch` listener
that exists only to keep the app installable. **Don't reintroduce precaching
to "make it work offline" without also building offline data storage** —
there was never a `runtimeCaching` rule for Supabase, so the app was never
usable offline anyway (a rep with no signal got a shell and no data), and
`vercel.json` already serves `/assets/*` as `immutable`. The shell alone was
never the missing piece, and it costs the staleness trap below.

**`devOptions.enabled` is off deliberately.** It was tried and reverted —
workbox's dev-mode precache went stale on every source edit. **Test real
PWA/offline behaviour via `npm run build && npm run preview`, never
`npm run dev`**, where no service worker registers at all.

* `InstallPrompt.jsx` — Chrome/Android captures `beforeinstallprompt` and
  replays it; iOS Safari (UA-sniffed, excluding `CriOS`/`FxiOS`/`EdgiOS`, with
  a `MacIntel && maxTouchPoints > 1` fallback for iPadOS) shows a "tap Share,
  then Add to Home Screen" hint, since the event never fires there. Both
  dismiss flags are **`localStorage`, not `sessionStorage`** — session storage
  reset on every fresh app open, which on an installed PWA is constantly, so
  the banner kept reappearing. The flag is set when the banner is *shown*, not
  only on an explicit dismiss. `NotificationPrompt.jsx` follows the identical
  pattern. The whole component renders nothing when already standalone.
* `OfflineIndicator.jsx` — a sticky banner off `window`'s online/offline
  events. Deliberately no background sync or auto-retry, and no handling for
  iOS's more aggressive cache-clearing on inactive PWAs — both real, both out
  of scope.
* Both mount globally in `App.jsx`, outside `ProtectedRoute`, so they show on
  `/login` too.

### Auto-update (`src/lib/appUpdate.js`, `UpdateBanner.jsx`)

The app takes new builds by itself. **Nobody should ever be told to clear a
cache again — if that advice becomes necessary, something here has broken, so
fix it rather than reviving the instruction.**

**Detection compares hashed asset filenames.** It fetches the app's own HTML
with `cache: 'no-cache'` and compares the `/assets/…` names in it against the
ones this page actually loaded, read off the DOM at startup. Vite renames
those on any build whose output differs, so a mismatch IS a deploy. `<link>`
is read as well as `<script>`, so a CSS-only deploy is caught.

It originally listened for the service worker's `controllerchange`, which was
correct while `sw.js` carried a precache manifest that changed every build.
**Once the precache was removed, `sw.js` became byte-identical between
deploys, so that event would never have fired again** — the auto-update would
have silently stopped with nothing failing loudly to say so. Worth
remembering as a shape: removing the precache quietly invalidated a mechanism
in a different file that depended on it changing.

**`isNewBuild()` returns false whenever either side is empty**, and that guard
is the important half: a dropped connection, a captive portal, an error page
or an unreadable DOM must never be mistaken for a deploy. Missing a check
delays the update by minutes; a false positive reloads a working page,
possibly on a loop.

**Checks are event-driven first, timer second, for cost reasons.** On
regaining focus, on `visibilitychange`, and on `online` (which forces past the
20s throttle), plus a **5-minute** backstop that **does not run while the tab
is hidden**. Reps pocket and re-open their phones constantly, so the focus
check fires at exactly the moments that matter. Polling at 60s would be ~95k
edge requests/month across nine people for almost no benefit.
`UPDATE_POLL_MS` is the one constant to retune.

**`decideReload()` is the whole design** — a pure function returning
`{reload, reason}`. **The order is load-bearing**, so the reason reported is
the real one:

1. **`page-hidden`** — never reload a hidden document. See below.
2. **`auth-refresh-pending`** — the stored access token has already expired,
   so a fresh load would have no choice but to rotate immediately. Reads
   `storedAccessTokenExpired()`, which **fails open** on anything unreadable:
   a wrong `true` would hold every future update back forever, which is worse
   than the bug.
3. **`save-in-flight`** — a write is on the wire, via `pendingWriteCount()`.
   This is the one case that can cost *committed* data: for a POST, cancelling
   leaves it genuinely unknowable whether the row landed. Counted around the
   **whole retry loop**, not per attempt, or a write sleeping out its backoff
   would leave a gap. Reads aren't counted — a cancelled GET costs nothing.
4. **`field-focused`** — the cursor is in a field **and `document.hasFocus()`**.
   That second half matters: a field left focused on a window the rep walked
   away from must not hold an update back forever.
5. **`recent-typing`** — a part-filled form typed into within
   `TYPING_IDLE_MS` (3 min). **Both halves are required**: content with no
   recent typing is an abandoned form, recent typing with nothing on screen
   was a search box. Either alone means never updating.
6. **`cooldown`** — an auto-reload already happened within 30s. A stale build
   is bad; a page that reloads forever is unusable.

Otherwise it reloads silently. **`type="search"` inputs are excluded from the
dirty-form test** — a filter left with text in it is very common here, and
blocking on one would mean an employee who types a filter once never updates.

**⚠️ THE HIDDEN-PAGE RELOAD SIGNED PEOPLE OUT. Do not reintroduce it.** This
module originally applied a pending update on `visibilitychange` → hidden,
reasoning that nobody is looking so a reload costs nothing. **The moment
nobody is watching is the moment nothing is guaranteed to finish.** A pocketed
phone freezes the page seconds after it goes hidden; a reload issued into that
window starts a load that immediately asks auth-js to rotate an expired
refresh token, the rotation reaches Supabase but the response is never
persisted, and **refresh tokens are single-use** — so the stored one is now
consumed and the next open gets "Invalid Refresh Token: Already Used", which
auth-js treats as non-retryable and answers with `_removeSession()`. Result:
the login screen after every deploy.

Three things generalise from that:

* **The `pendingWrites` guard could not have caught it.** It is a real guard —
  auth requests do go through `supabaseFetch` — but the dangerous request
  belonged to the **next** page load. A guard that inspects the current page
  cannot see a hazard you are about to create in the following one.
* **Nothing in this app's own code ever signed anyone out**, and confirming
  that was most of the diagnosis. When the app is provably not doing it, read
  the auth library's own teardown conditions rather than adding defensive code.
* **Nothing is lost by waiting** — the update applies on the next
  `visibilitychange` → visible, i.e. the instant the rep opens the app.

**`UpdateBanner.jsx` is the held-back case only**, and most people never see
it: it appears solely when `decideReload` says no, re-tests every 10s, and
carries an "Update now" button. Theme section 26 anchors it above
`--vip-bottom-nav-h`, which clears the tab bar on a tab route and lands flush
above `.vip-sticky-footer`'s Save button on a drilled route.

**Not verified: a real phone.** The installed-PWA and iOS-Safari paths are
reasoned through, not observed.

## Seaform — a second business line (launched 2026-12-16)

The same app also carries **Seaform kitchens**, with figures kept apart from
Tostem's. `SEAFORM.md` holds the decisions and the build log.

* **The database separates them, not the screens.** Lead data carries a
  `business` column; the request header `x-vip-business` says which one the
  tab is on (no header = Tostem), and restrictive `business_scope` policies do
  the rest. `employees.businesses` says who works where. Parties and sites are
  shared.
* **Who is asked.** Someone in both businesses picks on opening the app
  (`BusinessChooser`) and can switch from the label on Today. Someone in one
  goes straight in and sees **no label at all** (owner, 2026-12-25).
* **What differs lives in `src/lib/businessConfig.js`** (stages, sources,
  products' features: no RFQ desk, offices, targets, Architect Network or
  joinery on Seaform). The lists are built when the app loads, so changing
  business reloads it. **A new Tostem-only feature must be switched off there.**
* **Quote value on Seaform is typed by whoever works the lead.**
* **"Also with Seaform / Tostem" tag (D21).** The lead page's People card says
  when the same client is a lead in the other business — stage and owner's
  name only, never a way in. `other_business_leads(lead id)`
  (`migration_other_business_leads.sql`, SECURITY DEFINER because
  `business_scope` hides the other business) matches the lead's MAIN party by
  record, by mobile (last 10 digits) or by site — **never the architect or
  referrer**, who sit on dozens of leads in both. Fails soft to no tag until the
  migration runs. Every role that can open the lead sees it, desk roles
  included.
* **A migration that re-creates a lead trigger must keep the Seaform branch**
  (see `migration_seaform_live.sql` under Outstanding migrations).

## Conventions

### Secrets

Supabase URL/keys and every other secret go in a git-ignored `.env`.
`.env.example` documents the variable names with placeholders. **This repo is
public** — credentials must never reach a tracked file. Test-account logins
live in `.claude/test-logins.local.md` (git-ignored).

### Schema changes

**The anon key this app runs on cannot execute DDL.** Every schema change has
to be handed to the user as SQL to run in the Supabase SQL Editor. Deploying
or configuring anything that needs the user's own credentials — the initial
`supabase login`, Vercel env vars, Edge Function secrets — is likewise theirs
to do. Once `supabase login`/`link` have been run locally, subsequent
`supabase functions deploy` calls work fine from a normal shell.

**Verify against the live database, not against this file.** A `Schema/` file
existing does not mean it ran, and prose here describing live state has gone
stale more than once. Probing a column costs one request;
`phase9_verify_state.sql` (repo root) is a ready-made read-only introspection
query covering every policy, trigger, helper function, grant and CHECK the app
depends on. Prefer it over trusting a sentence.

**⚠️ RLS migration order is load-bearing, and later files silently revert
earlier ones.** Several migrations `CREATE OR REPLACE` the same policies,
triggers and functions, so re-running an older one undoes a newer one's work
with no error. The layered order is:

1. `rls_policies.sql`
2. `migration_backlog_2026_08_10.sql`
3. `migration_sales_coordinator.sql` → `migration_coordinator_entry.sql`
4. `migration_lead_edit_rights.sql`
5. `migration_sales_manager.sql`
6. `migration_rls_performance_*.sql` (including
   `migration_rls_performance_follow_ups.sql`, which rewrites every
   `follow_ups` policy from `rls_policies.sql`, the coordinator and the
   manager migrations, and `migration_rls_performance_team_select.sql`,
   which must run after `migration_rls_performance_leads_stage_history.sql`,
   and `migration_rls_performance_activities_team_select.sql`, which must
   run after `migration_rls_performance_parties_sites_activities.sql`)
7. `migration_manager_reassign_any_employee.sql`,
   `migration_architects_universal_visibility.sql`
8. `migration_bdm_role.sql` → `migration_bdm_handoff.sql` →
   `migration_rfq_desk_roles.sql` (widens the same `employees_role_check`
   the BDM file re-creates with five roles — **re-running
   `migration_bdm_role.sql` once a production/estimation employee exists
   fails on that CHECK; re-run `migration_rfq_desk_roles.sql` right after
   it**) → `migration_rfq_desk.sql` (RFQ-DESK.md Step 1) →
   `migration_rfq_desk_advance_fix.sql` → `migration_rfq_desk_reporting.sql` →
   `migration_rfq_desk_in_process.sql` (re-run it after any re-run of
   `migration_rfq_desk.sql`, which restores the old "every desk lead" body) →
   `migration_rfq_desk_stage_gate.sql` (re-run it after any re-run of a file
   that defines `enforce_owner_only_stage_change()`)
9. `migration_rls_per_row_fixes.sql` (2026-09-22) — **must stay the last
   file that defines its 49 policies** (parties, sites, employees, products,
   areas, site_contacts, loss_reasons, targets, lead_change_log,
   lead_owner_history, follow_up_change_log, employee_preferences, plans,
   push_subscriptions). Re-running any earlier file that touches those
   tables puts the slow per-row versions back — re-run this one after it.
   `rollback_rls_per_row_fixes.sql` restores exactly what was live before.
10. `migration_manager_team_activity.sql` (2026-10-07) — **a full re-creation
   of `leads_needing_attention()` and `last_activity_per_lead()`** (it defines
   no policy, so it doesn't disturb step 9). It sits after every file that
   defines either — `migration_rfq_desk_reporting.sql` and
   `migration_rls_per_row_fixes.sql` — and **must be re-run straight after any
   re-run of them**, or a manager's visit stops counting as a touch for the
   lead's exec and coordinator. See Outstanding migrations.
11. `migration_post_sales.sql` (2026-12-21) — re-creates `employees_role_check`
   (8 roles), `notifications_kind_check` (+ `order_won`) and `desk_lead_ids()`
   (+ booked orders). **Re-run it straight after any re-run of
   `migration_bdm_role.sql`, `migration_rfq_desk_roles.sql`,
   `migration_rfq_desk.sql` or `migration_rfq_desk_in_process.sql`**, which put
   the narrower versions back.

**The BDM migrations re-install functions other files also define.**
Re-running `migration_coordinator_can_manage_manager.sql`,
`migration_lead_change_log.sql`,
`migration_retire_measurements_design_discussion.sql` or
`migration_lead_remarks_and_lixil_notify.sql` strips the BDM lines — re-run
`migration_bdm_role.sql` (then `migration_bdm_handoff.sql`) afterwards.
Re-running `migration_time_independent_dashboard_metrics.sql`,
`migration_leads_category_breakdown_rpc.sql` or `migration_stale_7day_tile.sql`
removes the pool rule from those RPCs, putting pool leads back into owner
figures — re-run `migration_bdm_handoff.sql` afterwards.
`Schema/verify_bdm_role.sql` is the behavioural check (it impersonates real
logins inside a block that deliberately ends in an error, so nothing saves).
**`migration_rfq_desk.sql` re-installs two things older files also define:**
`enforce_owner_only_stage_change()` (adding the desk's one exit for an
approved RFQ's move to `rfq`) and `notifications_kind_check` (adding the five
`rfq_*` kinds). Re-running `migration_bdm_role.sql`,
`migration_bdm_handoff.sql`, `migration_retire_measurements_design_discussion.sql`
or `migration_lead_remarks_and_lixil_notify.sql` undoes one or both — approvals
then fail loudly, or the kind CHECK refuses to re-create once rfq_* rows exist.
Re-run `migration_rfq_desk.sql` straight after any of them.
`Schema/verify_rfq_desk.sql` is its behavioural check, same self-rolling-back
shape as the BDM one.

**If you re-run anything, re-run everything after it too.** Trigger and
function names are deliberately kept even when historically inaccurate
(`enforce_owner_only_stage_change` no longer means owner-only) — renaming
would let an older file's re-run install a *second*, stricter trigger
alongside the current one instead of cleanly overwriting it.

Two further ordering traps, both hit for real:

* **A `LANGUAGE sql` function's body is validated at CREATE time**, so
  defining one before a column it references exists fails the whole file.
  Prefer reordering over switching to plpgsql, whose late binding hides the
  problem until runtime.
* **The owner-only-stage trigger fires even for roles that bypass RLS**
  (triggers aren't part of RLS), and the SQL Editor has no `auth.uid()`, so
  bulk data `UPDATE`s must land **before** it is installed. The function
  carries an `auth.uid() IS NOT NULL` guard so admin SQL keeps working, but
  sequence the steps anyway.

**When a migration retires a value the running build still writes, split it
in two around the deploy** — PART A leaves all values legal, then deploy, then
PART B removes the old one. The breakage window is symmetric: migrate fully
first and the live old build writes an outlawed value; deploy first and the
new build writes a value the CHECK doesn't allow yet.

**A migration that adds a column the new code SELECTs must run BEFORE the
deploy, not after** — the usual "code can go out ahead of the migration and
just have one feature not work yet" pattern does not apply. Selecting a column
that doesn't exist fails the **whole query**, not just the part that wanted
it, so one missing column takes out an entire screen for every role. The write
side is usually safe, since a payload key can be added conditionally; it's the
reads that have no such guard.

**Two-sided changes.** A closed list enforced in both SQL and JS needs both
halves changed together, or the app offers an option that fails to save:
`leads.office_territory` ↔ `territoryOptions.js`, `sites.site_stage` ↔
`siteStageOptions.js` (pinned by `siteStageClosedList.test.js`),
`activities.meeting_location` ↔ `meetingLocationOptions.js`,
`rfqs.segments` + `activities.rfq_segments` ↔ `rfqDesk.js`'s
`RFQ_SEGMENT_OPTIONS` (pinned by `rfqDesk.test.js`, which reads
`migration_rfq_desk.sql` and `migration_products_portfolio_part_b.sql`),
`orders.booking_mode` + `order_check_booking_input()` ↔ `orders.js`'s
`BOOKING_MODES` (pinned by `orders.test.js`),
`order_tick_document()`'s document list ↔ `orders.js`'s `ORDER_DOCUMENTS`
(pinned by `ordersStep2.test.js`). Adding an
activity type needs **two** CHECKs widened — `activities.activity_type` *and*
`follow_ups.activity_type`, since `FollowUpForm`'s chip picker reads the same
list and would otherwise offer a chip that fails to save on any reminder.

**`Schema/DESTRUCTIVE_reset_all_data.sql` is not a migration** — never include
it in a run-everything list. It deliberately does not touch `auth.users`, so
it leaves orphaned Auth logins to clean up by hand; scripting that risks
removing your own login.

### Outstanding migrations

* **`migration_ops_head_role.sql`** (2026-12-25, **not yet run**; safe before or
  after the deploy) — adds the role `ops_head` ("Ops Head"), empty like
  `ops_coordinator`: login, a "being set up" Today and Profile, no capability.
  Re-creates `employees_role_check` with all 10 roles, so **re-run it after any
  re-run of `migration_ops_coordinator_role.sql`** or the files that one names.

* **`migration_ops_coordinator_role.sql`** (2026-12-25, **not yet run**; safe
  before or after the deploy) — adds the role `ops_coordinator` ("Ops
  Coordinator") and nothing else: it re-creates `employees_role_check` (9 roles).
  The role is **empty on purpose** (owner's word): it logs in, sees a "being set
  up" Today and Profile, and has no capability in `roles.js`. **Re-running
  `migration_post_sales.sql`, `migration_rfq_desk_roles.sql`,
  `migration_bdm_role.sql`, `migration_sales_manager.sql` or
  `migration_sales_coordinator.sql` puts the 8-role list back — re-run this file
  after any of them.** Not to be confused with `sales_coordinator`.

* **`migration_bdm_remarks.sql`** (2026-12-23, **run by the owner the same
  day**; its check query was not read back and no remark on a handed-off lead
  has been driven live) — a BDM may add remarks on any lead they brought in. Replaces
  policy `bdm_pool_insert` with `bdm_tagged_insert`.

* **`migration_rfq_set_number.sql`** (2026-12-25, **run by the owner the
  same day; the function answers live**) — `rfqs.number_set_at`, `rfq_set_number()`, the
  'renumbered' event and a re-created `rfq_from_activity()`. **Re-running
  `migration_rfq_replace_waiting.sql`, `migration_rfq_fresh_after_send_back.sql`,
  `migration_lead_products.sql` or `migration_rfq_desk.sql` drops the
  "continues from R3" rule — re-run this file after.** Not yet driven live.

* **`migration_estimation_sees_all_orders.sql`** (2026-12-24, **run and verified live the
  same day** — `verify_estimation_sees_all_orders.sql` T01–T10 all PASS, 0 FAIL, as real
  test sessions; no app change needed) — owner's
  ruling: the Estimation Executive sees every won order from the win, like the owner's
  Post-sales tab, **read only** (it was booked orders only). Changes three things and
  nothing else: policy `orders_estimation_select`, `desk_lead_ids()`' last branch and
  `orders_board()`'s estimation branch (verbatim live bodies minus the "booked" test).
  She still has no booking amount and no write function. **Re-running
  `migration_post_sales.sql`, `migration_rfq_desk_in_process.sql`,
  `migration_final_measurement.sql`, `migration_orders_board.sql` or
  `migration_production_docket.sql` puts the booked-only rule back — re-run this file
  after any of them.**

* **`migration_production_docket.sql`** (2026-12-24, **run and verified live the
  same day** — `verify_production_docket.sql` 29/29 PASS; app pushed (`5b999f1`) and
  `send-followup-reminders` redeployed by pasting it in the dashboard; the two pushes
  and the screens are not yet driven as real Production / Estimation sessions) — the production docket (POST-SALES.md Step 5): `docket_colours` (the pick
  list, seeded with the owner's four; an order's docket holds one or more), `order_dockets` (one per order),
  `order_make_docket()` / `order_correct_docket()` (Production Executive or owner),
  `docket_queue()` (her waiting list: order details + measurement facts only), the
  two alert triggers (`order_measured` → Production Executives, `order_docket_made` →
  Estimation Executives), and a re-created `orders_board()` with a `docket` column.
  **Re-running `migration_final_measurement.sql` or `migration_orders_board.sql`
  removes that column, and re-running `migration_orders_simplify.sql` or
  `migration_post_sales_step2.sql` narrows `order_events_event_check` /
  `notifications_kind_check` — re-run this file after any of them.** The Edge
  Function needs redeploying for the two new pushes. Screens: `/dockets` ("Docket
  required", Production Executive only, `canSeeDocketQueue`; a tab at both widths)
  and the Orders screen's **Production** tab (hidden from the accountant); rules in
  `src/lib/docket.js`.

* **`migration_final_measurement.sql`** (2026-12-23, **run and verified live
  2026-12-23**, `verify_final_measurement.sql` 13/13; was: run it BEFORE
  the deploy; check with `Schema/verify_final_measurement.sql`, which rolls itself
  back) — the final measurement: `order_measurements` (one row per order),
  `order_record_measurement()` (the order's coordinator or an owner, once, after a
  visit found the site ready) and a re-created `orders_board()` with a
  `measurement` column. **Re-running `migration_orders_board.sql` removes that column
  and re-running `migration_orders_simplify.sql` narrows `order_events_event_check` —
  re-run this file after either.** Owner's ruling: no lots, no approval, no
  square footage; frost glass and exhaust cut are yes / no.

* **`migration_orders_simplify.sql`** (2026-12-23, **not yet run — run it BEFORE
  the deploy**; check with `Schema/verify_orders_simplify.sql`, which rolls itself
  back) — owner's changes after the first walk-through: **the booking step is a
  yes** (`order_record_booking(order)`, no amount / mode / note kept; a "No" saves
  nothing; `order_undo_booking()` owner only and only before a visit exists — the
  old four-argument functions stay but nothing calls them, and the amount columns
  stay unused); **the next visit is optional** when a site isn't ready (both date
  and engineer, or neither; "not known yet" is gone); **a planned visit can be
  cancelled** by its coordinator or an owner (`order_cancel_visit()` deletes the
  row, the trail keeps it). The exec's "first site visit set" alert now names the
  day, and the accountant's "deal won" alert shows on her Today. **Re-running
  `migration_post_sales_step3.sql` puts the old `order_record_visit()` back —
  re-run this file after it.**

* **`migration_post_sales_step3.sql`** (2026-12-21, **run and verified live
  the same day** — `verify_post_sales_step3.sql` T01–T17 all PASS, 0 FAIL, as
  real test sessions; it runs BEFORE the app deploy, and keeps every column the
  previous build reads. App pushed and `send-followup-reminders` redeployed the
  same day) — visit outcomes on `order_visits` (numbered, one
  planned per order), `order_record_visit()` / `order_set_next_visit()`, a
  re-created `coordinator_orders()` with visit facts, and `bdm_order_lead()` +
  one `orders` SELECT policy for the BDM-deals coordinator (P27). **Re-running
  `migration_post_sales_step2.sql` puts the old `coordinator_orders()` back —
  re-run this file after it.** Check with `Schema/verify_post_sales_step3.sql`
  (rolls itself back; needs the test exec, coordinator and BDM logins).

* **`migration_post_sales_step2.sql`** (2026-12-21, **run and verified live
  the same day** — `verify_post_sales_step2.sql` T01–T19 all PASS, 0 FAIL, as
  real test sessions; it ran AFTER the Step 2 deploy, the opposite of the usual
  order, because it takes `booking_amount/_mode/_note` out of the `orders`
  table grant and the previous build selected them). Post-sales Step 2 (see Roles →
  Accountant). Re-creates `orders_from_won()` and `notifications_kind_check` —
  **re-run it straight after any re-run of `migration_post_sales.sql`** (which
  also puts the full table grant back). Check with
  `Schema/verify_post_sales_step2.sql` (rolls itself back; needs the test exec
  and coordinator logins). `send-followup-reminders` redeployed with the two
  new pushes the same day (an invoke as the owner ran clean).

* **`migration_post_sales.sql`** (2026-12-21, **run and verified live the
  same day** — `verify_post_sales.sql` T01–T21 all PASS, 0 FAIL, as real test
  sessions; switch still OFF, nothing fires until it is turned on) — post-sales Step 1: the `accountant` role, `post_sales_settings`
  (switch, `live_from` NULL = off), `orders` + `order_events`, the
  `orders_from_won` trigger on `leads`, `order_record_booking()` /
  `order_correct_booking()`, `accountant_orders()`, `order_won` alerts and the
  widened `desk_lead_ids()`. Check with `Schema/verify_post_sales.sql` (rolls
  itself back; borrows the test Production Executive as the accountant). The
  Edge Function with the `order_won` push was deployed 2026-12-21 (version 14;
  an invoke as the owner ran clean, 0 waiting).

* **`migration_other_business_leads.sql`** (2026-12-17, **not yet run**; safe
  before or after the deploy — the app shows no tag until it runs) — adds
  `other_business_leads(integer)` for the "Also with" tag. No table, column or
  policy change. Check with `Schema/verify_other_business_leads.sql` (rolls
  itself back; needs an owner who works in both businesses).

* **`migration_seaform_live.sql`** (2026-12-16, **run and verified live the
  same day** — `verify_seaform_live.sql` 0 FAIL, T1–T13; see `SEAFORM.md`) — Seaform's source, products, stages
  and two guards. **It re-creates `stamp_business_lead()`,
  `enforce_owner_only_stage_change()`, `accompanied_activities()` and
  `manager_activity_on_team_leads()`, so re-run it straight after any re-run
  of `migration_business_lines.sql`, `migration_rfq_desk_stage_gate.sql`,
  `migration_accompanied_activities.sql` or
  `migration_manager_team_activity.sql`.** Check with
  `Schema/verify_seaform_live.sql` (rolls itself back).

* **`migration_stale_skips_followup_lined_up.sql`** (2026-12-09, **not yet
  run**; safe before or after the deploy — the app re-tests the rule in JS) —
  a lead with a follow-up due today or later is not stale (see Needs Attention).
  Function body only: a **full re-creation of `leads_needing_attention()`**
  from `migration_manager_team_activity.sql`'s body with one change, the
  exemption on `f_stale` / `f_stale_7d`. **Re-running
  `migration_manager_team_activity.sql` or any older file defining that function
  removes the SQL half — re-run this file straight after.** Verify as a real
  session (never the SQL Editor): give a stale lead a follow-up dated today or
  later and it leaves the stale rows; an overdue one stays.

* **`migration_lead_owner_edits_site_client.sql`** (2026-12-05, **run and
  verified live the same day** — both policies listed, verify script 0 FAIL /
  5 PASS as the real test exec; no app change) — the lead's
  CURRENT owner may edit that lead's site and its client. Before it, `sites`
  / `parties` UPDATE was creator-or-owner (`discovered_by` / `created_by`),
  so on a reassigned or imported lead the new owner's Site details and Client
  details saves matched 0 rows and read "Not found or not yours." (a sales
  manager couldn't add a pincode). Two new additive `lead_owner_update`
  policies, nothing existing touched: a site linked to a lead I own
  (`leads.site_id`), and a party with `party_type = 'client'` that is the
  main party (`leads.party_id`) of a lead I own. **Architects/firms are
  deliberately excluded** — one can sit on many leads, so they keep
  creator-or-owner. Independent of the layered order (new policy names).
  Verify with `Schema/verify_lead_owner_edits_site_client.sql` (rolls itself
  back; needs the test exec login): T1–T5.

* **`migration_rfq_replace_waiting.sql`** (2026-11-30, **run by the owner, its
  check returned true; app code deployed the same day**, commit 9e088e8) — a new
  RFQ Raised withdraws the lead's RFQ still at the technical check (see
  ActivityLog → RFQ Raised). Function body only: a **full re-creation of `rfq_from_activity()`**
  over `migration_rfq_fresh_after_send_back.sql`'s. **Re-running that file,
  `migration_lead_products.sql` or `migration_rfq_desk.sql` removes the rule —
  re-run this file straight after.** **Verified live 2026-11-30** as the test
  manager on a throwaway lead (deleted after): two RFQs logged through the form
  — it warned before the second, the first went withdrawn and read Replaced, the
  second Fresh, revision 0, the only one `with_technical`. Approving a
  replacement was not driven. Its companion one-off (not a
  migration, kept out of this public repo because it names a client, **run
  2026-11-30**: #190 fresh / sent back, #191 fresh / revision 0 / counted)
  relabelled lead #1921's approved RFQ #191 as Fresh.

* **`migration_rfq_desk_stage_gate.sql`** (2026-10-31, **run by the owner
  2026-11-30 and verified the same day** as the test manager: the three chips
  greyed, and a direct update to `rfq` / `quote_submission` / `negotiation`
  refused with the gate's message; the owner's chips enabled, not tapped; exec
  and coordinator not driven; app deployed that day,
  commit 9e088e8) — the RFQ desk
  stage gate (see Quick actions → Change stage). Function body only: a **full
  re-creation of `enforce_owner_only_stage_change()`** from
  `migration_rfq_desk.sql`'s body (desk exit, role list, BDM pool rule, won/lost
  rule, on-hold ranking and forward-only rule kept) plus the gate. **Re-running
  `migration_rfq_desk.sql`, `migration_bdm_role.sql`, `migration_bdm_handoff.sql`,
  `migration_retire_measurements_design_discussion.sql` or
  `migration_lead_remarks_and_lixil_notify.sql` removes the gate — re-run this
  file straight after.** Verify as a real session (never the SQL Editor, which
  has no `auth.uid()`): the test exec tapping RFQ Raised on a Calling lead must
  be refused; the owner must not.

* **`migration_rfq_fresh_after_send_back.sql`** (2026-10-09, **run by the
  owner the same day, reported fine**; its CHECKS block was not read back; safe
  before or after the deploy — the app's label reads the RFQ's kind, so a
  Fresh RFQ never shows "R1" either way) — function body only: re-creates
  `rfq_from_activity()` so `rfqs.revision` counts only the earlier RFQs that
  stood (not ones the technical check sent back). See ActivityLog → RFQ Raised.
  **A full re-creation of `migration_lead_products.sql`'s version (product_ids
  included): re-running `migration_rfq_desk.sql` or `migration_lead_products.sql`
  puts the old counting back — re-run this file straight after.** Its
  companion **`Schema/one_off_rfq_fresh_after_send_back.sql`** is NOT a
  migration (never in a run-everything list): a preview, then a fix that
  re-tags the RFQs already logged as Revised that were really the corrected
  version of a technical send-back (activity kind, desk kind, revision), leaving
  status, `counts_toward_target` and notifications alone; it skips a lead that is
  now Won/Lost and refuses if an affected lead has a price revision. **The
  one-off has not been run, and the behaviour is not yet driven live** — it needs a test exec
  and an owner (or the test Production Executive) signed in: raise an RFQ on a
  test lead, send it back, raise it again, and read the hint ("Fresh") and the
  desk label.

* **`migration_manager_quote_value.sql`** (2026-10-09, **not yet run**; safe
  before or after the deploy — until it runs, only a manager's quote write on a
  TEAM lead is refused, with the lock's own message; owner and own-lead writes work
  at once) — a sales manager may set `quote_value` on a team lead, and no manager
  may change a figure the RFQ desk recorded. Function body only: a **full
  re-creation of `enforce_manager_lock()`** from
  `migration_manager_reassign_fix.sql`'s body (reachability check and the four
  original columns kept) with `quote_value` + `quote_lines` allowed and a guard
  that refuses a manager's change to either when the lead has a recorded Lixil
  quote (`rfqs.status = 'quoted'`), own lead included. **Re-running
  `migration_sales_manager.sql` or `migration_manager_reassign_fix.sql` puts the
  four-column body back — re-run this file straight after.** Verify as real
  sessions (never the SQL Editor): the Q1 check at the foot of the file, then a
  test manager (`sm`) setting a quote on the test exec's lead and being refused
  on one that has a desk quote. Each change lands in `lead_change_log`.

* **`migration_manager_team_activity.sql`** (2026-10-07, **run and verified
  live the same day** — `verify_manager_team_activity.sql`: T1–T10 all PASS, 0
  FAIL, as real test sessions; safe before or after the deploy, every caller
  fails soft) — a sales manager can
  log their own activity on a team member's lead (see ActivityLog → "A manager
  on a team member's lead"). Adds `manager_activity_on_team_leads(p_lead_id)`
  and re-creates `last_activity_per_lead()` and `leads_needing_attention()` so
  the manager's visit counts as a touch for the lead's exec and coordinator.
  Changes no policy and no table. **`leads_needing_attention()` is a full
  re-creation from `migration_rfq_desk_reporting.sql`'s body** (RFQ-back rule,
  BDM pool rule, import clamp, hold exclusion all kept — the CHECKS block at
  the foot of the file confirms it); re-run it after any older file that
  defines that function. Verify as real sessions with
  `Schema/verify_manager_team_activity.sql` (rolls itself back; needs test
  logins for a manager, an exec and a coordinator).

* **`migration_lead_products.sql`** (2026-10-06, **run and verified live** —
  `verify_lead_products.sql` 9 PASS, 0 FAIL; live trial on test data. Was: run BEFORE
  the deploy, after `migration_products_order.sql`**) — several products per
  lead. Adds `leads.product_ids` (THE column; `product_id` becomes a
  trigger-kept mirror of the first, `sync_lead_products`, so the old build and
  older SQL readers stay right), `leads.quote_lines` / `rfqs.quote_lines` (the
  latest desk quote's split per product), `rfqs.product_ids` (each RFQ's frozen
  copy, from `activities.rfq_product_ids`), `rfq_record_quote_lines()` (one
  value per product, sum = quote value), and re-creates
  `leads_category_breakdown()` (a lead under EACH product, value by the split,
  'Not split yet' for the rest) and `log_lead_changes()`. Check with
  `Schema/verify_lead_products.sql`. **Re-running `migration_bdm_handoff.sql`,
  `migration_lead_change_log.sql` or `migration_rfq_desk.sql` puts the
  single-product versions back — re-run this file after.**

* **`migration_products_order.sql`** (2026-10-06, **run live**; was: run BEFORE
  the deploy**) — adds `products.sort_order` with the owner's order and renames
  Giesta → GIESTA, Wrapping bars → Wrapping Bars. The app orders by the column,
  so a build without it shows empty product pickers.

* **`migration_products_portfolio.sql`** (PART A, 2026-10-06, **not yet run —
  run BEFORE the deploy**) — VIPSAR's product portfolio becomes exactly the
  owner's ten (Tostem, Noki, IN16, Giesta, Sky Light, Wrapping bars, PremiAL,
  VOX, StoneLam, Others): the six that existed are renamed in place (same id,
  so the 1,281 leads keep their product), four are added, Veneto/In 16 → IN16
  and Veneto → Others, then the two Veneto rows are deleted. It also erases
  the owner-confirmed TEST RFQ #62 on lead #482 (MR. Vineet — a real client;
  only the RFQ, its activity #4446 and its follow-up #1529 go) and lets the
  RFQ segment CHECKs accept the old AND new values.
* **`migration_products_portfolio_part_b.sql`** (PART B, **run AFTER the
  deploy**) — moves any RFQ still tagged Windows → Tostem / Facade → Others and
  tightens both segment CHECKs to the ten. The two-file split is the "retire a
  value the running build still writes" rule below.

* **`migration_rfq_desk_in_process.sql`** — **run and verified live
  2026-10-06** (`verify_rfq_desk_in_process.sql`: 10 PASS, 0 FAIL; live trial
  below) —
  replaces `desk_lead_ids()` so each desk role reads only the leads in its own
  process (see Roles → Production Executive / Estimation Executive). Function
  body only; no table, column or policy change, so it can run before or after
  the deploy. Check with `Schema/verify_rfq_desk_in_process.sql`.

* **`migration_rfq_desk_reporting.sql`** — **run and verified live
  2026-10-06** (`verify_rfq_desk.sql`: 0 FAIL through T50; live trial on test
  data). `rfqs.counts_toward_target` + its BEFORE UPDATE trigger,
  `rfqs_raised_by_select`, and `leads_needing_attention()` re-created (DROP +
  CREATE) with `rfq_back_kind` / `rfq_back_at`. **Re-running
  `migration_needs_attention_bdm_chip.sql`, `migration_bdm_handoff.sql`,
  `migration_stale_7day_tile.sql` or any older file defining
  `leads_needing_attention()` puts the old RFQ rule back — re-run this file
  straight after.**

* **`migration_rfq_desk_advance_fix.sql`** — **run and verified live
  2026-10-06** (`verify_rfq_desk.sql`: 43 PASS, 0 FAIL, new T16b included) —
  replaces `rfqs_after_write()` so an approval moves a lead still before RFQ
  Raised whatever the approved RFQ's kind (it was fresh-only, which stranded a
  lead whose fresh RFQ was sent back at Calling — seen in Step 3's live
  trial). `migration_rfq_desk.sql` carries the same line, so re-running it
  keeps the fix.

* **`migration_rfq_desk.sql`** — **run and verified live 2026-10-06**
  (`verify_rfq_desk.sql`: 42 PASS, 0 FAIL, as real test sessions plus the
  real Production Executive and the owner). The RFQ
  desk's tables, actions, triggers, visibility and notifications (RFQ-DESK.md
  §5). **The owner switched the desk ON 2026-10-06 09:26 IST** and it
  launched the same day: every RFQ Raised activity — by anyone — enters the
  desk and alerts the Production Executive.

* **`migration_rfq_desk_roles.sql`** — **run and confirmed live
  2026-10-06**: four employees now hold the new roles (Harjot and Harpreet
  Kaur, plus the `production-exec` / `estimation-exec` test logins, both
  `is_test_account = true`). Widens `employees_role_check` to add
  `production_executive` / `estimation_executive`; touches no policy, table
  or function.

* **`migration_employee_can_export_leads.sql`** — **run 2026-10-05; column and
  Aanchal's grant confirmed live as the owner** (Profile → Manage employees →
  "Aanchal" shows the box ticked, list loads clean). Adds
  `employees.can_export_leads BOOLEAN NOT NULL DEFAULT false` and switches it
  on for Aanchal Tripathi (a DO block that refuses to guess if her name
  matches zero or several employees). Touches no policy, trigger or function,
  so it is independent of every other file. It had to run BEFORE the deploy:
  Manage employees selects the column. **Still to verify:** as Aanchal (or a
  test manager with the box ticked from the owner's session, Test accounts
  switch ON), All Leads shows Download Excel on Mine and on Team, at both
  widths.

* **`migration_rls_per_row_fixes.sql`** — **run and verified live
  2026-09-22.** Speed only: 49 policies rewritten from the LIVE definitions
  (`Schema/dump_live_rls_and_functions.sql` → the owner's CSV) so helper
  checks run once per request instead of once per row — bare
  `current_employee_role()`/`current_employee_id()` wrapped in `(SELECT …)`,
  per-row `is_my_team_member`/`is_my_managed_member` swapped for the id
  arrays, and parties' three per-row EXISTS searches replaced by one array
  from three new SECURITY INVOKER helpers (`my_linked_party_ids`,
  `my_managed_party_ids`, `my_bdm_party_ids` — INVOKER so the leads /
  activities / site_contacts inside are read with the viewer's own RLS,
  exactly as inside the old EXISTS). Also adds `last_activity_per_lead()`
  (SECURITY INVOKER), which `fetchLastActivityPerLead` now calls, falling
  back to the old download if it's missing. **Verified as all five roles**
  (owner, sc, exec, sm, Test BDM): the sorted ids visible in 18 tables and
  both attention/category RPC answers were byte-identical before and after,
  and `last_activity_per_lead()` matched the reduced download exactly for
  each. Timings (3-run medians, ~0.35 s network floor included): owner
  leads breakdown 1.39 → 1.12 s, parties count 0.66 → 0.51 s; test manager
  parties count 0.87 → 0.44 s, sites count 0.59 → 0.36 s; other roles'
  reads were already near the floor. The old manager parties policy called
  `is_my_managed_member()` per (contact × lead) pair, so the real managers,
  with far bigger teams than `sm`, should gain more than measured here —
  not measured, no login for them.

* **`migration_stuck_api_connection_watchdog.sql`** — **run 2026-09-21**
  (cron job 2, every 30s). Closes `authenticator` connections sitting in an
  aborted transaction >30s; logs each rescue as `close_stuck_api_connections`
  in Postgres logs. **Not yet seen firing** — the next burst will tell.
  `diagnose_transaction_aborted.sql` is the one-paste read-only check
  (connections, role timeouts, table sizes, top queries from
  `pg_stat_statements`).

* **`migration_accompanied_activities.sql`** — **run and verified live
  2026-09-18**, see below; kept here only until the next tidy-up.
  Adds the `accompanied_activities()` RPC so a tagged colleague sees a
  meeting they went along to (see ActivityLog → Accompanied by). No table,
  column or policy change; every caller fails soft. Safe to re-run. Verify
  as a real logged-in companion, never the SQL Editor
  (`current_employee_id()` is NULL there, so it returns nothing).
  **Live trial (test accounts, rows deleted after):** exec logged a Client
  Meeting tagging `sm` — sm's Today recap, day sheet and profile Activity log
  showed it tagged and unlinked, with every count still 0; the owner's Day
  Review showed sm at 0 and the same row on sm's sheet. A second one tagging
  `Test BDM` came back from the RPC while a direct SELECT of that activity,
  lead and site all returned nothing (the no-access path). `sc` and the BDM
  got nothing for sm's row; an owner with Test accounts OFF got 0 rows
  (test-data hiding holds inside the DEFINER function).
* **`migration_followups_rename_activity_type.sql`** (new, 2026-09-18, not
  yet run) — ⚠️ **higher blast radius than a normal migration, deploy
  order matters.** Renames `follow_ups.activity_type` to
  `follow_ups.planned_activity_type` (fixes it sharing a name with
  `activities.activity_type` while meaning something different — see Open
  TODOs #7). The matching code
  (`followUpQueries.js`/`dayReviewQueries.js` aliasing the renamed column
  straight back to `activity_type` in the JSON) is already written but
  **must not reach production before this migration has run** — until it
  has, the aliased `SELECT` asks PostgREST for a column that doesn't exist
  yet, and since `FOLLOW_UP_SELECT` is what nearly every follow-ups query
  in the app uses, that's not one broken screen, it's every follow-ups
  list, on every role, at once (see "A migration that adds a column the
  new code SELECTs" below — this is that trap, in the rename direction).
  **Run this SQL file first; only push the code once it's confirmed run.**
  Ends with `NOTIFY pgrst, 'reload schema'`. Safe to re-run whole.
* **`migration_manager_reassign_any_employee.sql`** — lets a manager reassign
  a lead they can already reach to **any** active exec, not just their own
  team. **Deliberately narrow — no visibility change**: only the `WITH CHECK`
  widens; `USING` is untouched. A version that also made `leads` SELECT
  unconditional for managers was drafted and **explicitly rejected**, since it
  would have made All Leads and Search go company-wide for them.
  Its `WITH CHECK` role guard is load-bearing, not decorative: WITH CHECK
  clauses are OR'd across every applicable policy regardless of which one's
  USING matched, so an unconditional `true` would hand every other role the
  same unrestricted right.
**Run 2026-09-18, not yet behaviourally verified against live data** (SQL
confirmed run by the owner; nobody has driven the specific new paths yet —
verify each as a real logged-in session, not from the SQL Editor):

* **`migration_followups_bdm_pool_reassign_fix.sql`** —
  `reassign_open_follow_ups()` moved EVERY open follow-up on a lead to its
  new owner, not just the previous owner's own reminders. Fine for an
  ordinary A→B reassignment; wrong for a BDM pool lead's first assignment
  (owner NULL → rep), where it swept up a BDM's own reminder and handed it
  to the rep. Now scoped to `assigned_to = OLD.owner_employee_id`, which is
  never true when `OLD.owner_employee_id IS NULL`. **Needs verifying against
  a real BDM pool-lead assignment** — nothing has exercised this path live
  yet, either before or after the fix.
* **`migration_needs_attention_bdm_chip.sql`** — adds `bdm_employee_id` to
  `leads_needing_attention()`'s output, so `BdmChip` has something to read on
  Needs Attention and the Stale-leads drill-down. Layered on top of
  `migration_bdm_handoff.sql`'s current body, pool-exclusion clause
  included. **If `migration_bdm_handoff.sql` is ever re-run after this,
  re-run this file again immediately after** — its `CREATE OR REPLACE` would
  silently drop the new column.

**Ran and verified live 2026-09-16:**

* **`migration_followups_cancel_rules.sql`** — triggers only. An assignee
  can't cancel a reminder someone else assigned (a real exec session got
  42501 with a readable message; rescheduling still worked, and the
  assigning coordinator could cancel). Won/lost cancels a lead's open
  reminders, reason "Lead marked won/lost"; its one-time pass cancelled the 7
  that were open on closed leads. The won/lost trigger itself was not fired
  live — marking a lead won writes append-only `stage_history`.
  **Re-run 2026-09-18** (SQL confirmed run) with the off-hold branch added:
  taking a lead off hold now cancels its hold review, reason "Lead taken off
  hold" — **not yet exercised live**, no lead has come off hold since.
* **`migration_rls_performance_follow_ups.sql`** — no behaviour change.
  Hoists the helper calls and replaces the per-row
  `is_my_team_member`/`is_my_managed_member` with id lists computed once
  (`my_team_member_ids()`/`my_managed_member_ids()`). The leads recipe (a
  role guard) doesn't help the role the guard names, which is why a manager
  still paid per row. `select id from follow_ups` went from 0.8–1.2 s to
  ~130 ms for exec / coordinator / manager, each still seeing the same 5
  rows.
* **`migration_rls_performance_team_select.sql`** — no behaviour change.
  The same id-list swap for the four team READ policies on `leads` and
  `stage_history` (`coordinator_team_select`, `manager_team_select`); write
  policies untouched. Manager / coordinator: `leads` 1.0–1.2 s → ~130 ms,
  `stage_history` ~1 s (spikes to 27 s) → ~130 ms, same ids as before.
  **Its `activities` half ran 2026-09-18** as
  `migration_rls_performance_activities_team_select.sql` — see below.
* **`migration_rls_performance_activities_team_select.sql`** (run and
  verified live 2026-09-18) — no behaviour change. The same id-list swap for
  `activities`' `coordinator_team_select`/`manager_team_select`. **It fixed a
  real production error:** a manager's Dashboard showed "current transaction
  is aborted, commands ignored until end of transaction block" in place of
  the Reports cards — the per-row `is_my_managed_member()` put the
  `activities` reads at ~5.2 s under a concurrent page load, against the 8 s
  statement timeout, and that is how the timeout surfaced. Measured as `sm`:
  `select id from activities` 1.3–1.7 s → ~130 ms (same 9 ids); on page load
  the activities reads fell from ~5.2 s to under 0.45 s and
  `leads_needing_attention` from 4.9 s to 0.7 s. `loss_reasons` measured
  ~0.2 s for `sm` and was left alone. **Coordinator side not yet re-timed
  live.**

**Confirmed live since (2026-09-15), no longer outstanding:**
`migration_architects_universal_visibility.sql` (`migration_bdm_role.sql`
refuses to run without its policy, and it ran) — architects/firms visible to
every active employee, edit rights not widened; and
`enforce_owner_only_stage_change()`'s 6-stage funnel, which
`migration_bdm_role.sql` re-installed, so the forward-only rule now matches
`FUNNEL_SEQUENCE`.

**Verify each as a real logged-in session of the affected role — never from
the SQL Editor**, which runs as `postgres` with BYPASSRLS and no `auth.uid()`,
so every policy evaluates the same whether or not the change worked.

### Row Level Security

Full policies in `Schema/rls_policies.sql`. Every policy routes through one
of two `SECURITY DEFINER` helpers, `current_employee_id()` /
`current_employee_role()`, **both filtered to `is_active = true` and both
resolving to `NULL` for a deactivated employee**. That is what makes
deactivating someone actually revoke their database access rather than only
hiding the UI.

* `activities`/`leads`/`plans`/`targets`/`follow_ups` — "own data or owner
  role" for SELECT/INSERT/UPDATE, plus **owner-only DELETE with no own-data
  exception**: a rep can create and edit their own rows but not delete even
  those.
* `employees` — SELECT for any active employee (deliberate, see Data
  isolation); INSERT/UPDATE/DELETE owner-only with **no self-update
  exception**, so a sales exec can never set their own role to `owner`.
* `sites`/`parties` — SELECT team-scoped; UPDATE "own data or owner role"
  (`discovered_by`/`created_by`), plus (`lead_owner_update`, 2026-12-05) the
  current owner of a lead linked to the site, or whose main party is that
  client; DELETE owner-only.
* `areas`/`site_contacts`/`products` — SELECT/INSERT for any active employee,
  UPDATE/DELETE owner-only (shared master data, no per-row "own" concept).
* `stage_history`/`lead_owner_history`/`loss_reasons`/`lead_change_log` —
  **append-only forever**, no UPDATE or DELETE for anyone including the owner.
  `loss_reasons` SELECT is **owner-only**, which is what makes "Why we lose"
  a hard constraint rather than a UI nicety.
* `push_subscriptions`/`employee_preferences`/`notifications` — own-row, with
  **no owner-role exception on write** (a subscription is tied to one browser;
  an owner has no legitimate reason to set someone else's theme).
  `notifications` additionally has **no INSERT policy for anyone**.

**Test accounts are hidden by RLS, not by the app**
(`migration_hide_test_accounts.sql`, 2026-09-15 — the CRM is in daily real
use). `employees.is_test_account` marks the six test logins (`sc`, `exec`,
`sm`, `Test BDM`, `production-exec`, `estimation-exec`; set by SQL only,
never from the UI). A `hide_test_accounts`
**RESTRICTIVE** SELECT policy on 13 tables (employees, leads, activities,
follow_ups, targets, parties, sites, site_contacts and the five lead-history
tables) removes them and everything they own/created/brought in, unless the
viewer is a test account or an owner with Profile → **Test accounts** switched
on (`employee_preferences.show_test_accounts`). Restrictive policies are
AND-ed, so they only ever remove rows, and they cover every query and
SECURITY INVOKER RPC with no app-side filter. A party/site a test account
created stays visible if a real lead uses it. Consequences worth knowing:
**an owner-side live trial on test rows needs that owner's switch ON first**
(and back off after); a real owner cannot see, edit or delete test rows while
it's off; a new table holding per-employee or per-lead data needs its own
`hide_test_accounts` policy or test rows leak into it. Undo block at the
bottom of the migration file.

**A write needs both the table GRANT and the policy to agree.**

Four traps worth knowing:

* **An INSERT that asks for the row back is subject to the SELECT policy
  too.** Postgres applies it to `INSERT ... RETURNING`, and supabase-js emits
  that for `.insert().select()`. So on a table whose SELECT is narrower than
  its INSERT, adding a `.select()` breaks the write for everyone the SELECT
  excludes.
* **An RLS-rejected UPDATE with no `.select()` fails SILENTLY.** RLS filters
  an UPDATE's target rows the way it would a SELECT, so a rejected row simply
  isn't matched — a 0-row no-op, not an error any `warnings.push()` can
  catch. This shipped: a coordinator set a site stage, got a clean success
  message, and nothing was written. **Always `.select()` an UPDATE whose
  rejection would matter.** The same shape makes a cross-team mass UPDATE
  report success while touching 0 rows.
* **`service_role` does NOT automatically get access to a new table** on this
  project — new entities are not auto-exposed, matching the current cloud
  default. Any table an Edge Function touches needs an explicit
  `GRANT ... TO service_role`, or it fails with a plain "permission denied".
  The split is by creation date, not table kind: tables from the original
  schema file predate the change and still have full DML.
* **Every new table arrives broadly writable and must be `REVOKE`d
  explicitly.** `rls_policies.sql`'s `ALTER DEFAULT PRIVILEGES` grants
  SELECT/INSERT/UPDATE/DELETE, and Supabase's own baseline adds
  TRUNCATE/REFERENCES/TRIGGER. So the append-only tables are protected by
  **one layer, not two**: `authenticated` holds UPDATE on `stage_history`,
  DELETE on `lead_owner_history` and TRUNCATE on `lead_change_log`. Not
  exploitable today (no matching policy exists, and PostgREST exposes no
  TRUNCATE verb), but one careless permissive policy makes the grant live.

**RLS performance: hoist helper calls into `(select ...)` form and guard each
team predicate behind a cheap role test.** An exec's queries were slow in
proportion to the rows they **cannot** see, not the rows they can: Postgres
short-circuits an OR, so a rep's own row matches the first cheap test, but
every row belonging to someone else evaluates every branch — including two
`SECURITY DEFINER` helpers that each query `employees` **per row** and can
never be inlined away. Writing
`(select current_employee_role()) = 'sales_coordinator' AND (select is_my_team_member(...))`
folds the whole branch to a constant `false` for an exec. Safe because both
helpers already require the matching role internally, so the guard is a no-op
on the truth table and a pure win on execution. **A "wrap every policy on
table X" migration needs a grep across every file that has EVER touched X's
policies** — a coordinator-entry feature quietly added UPDATE policies to two
tables a performance pass had no reason to expect.

### Dates and timestamps

Two separate bugs, two separate rules. Both have shipped.

**1. Naive `TIMESTAMP` columns — parse with `parseTimestamp`.** Most timestamp
columns in this schema are `TIMESTAMP` *without* time zone, filled from
`now()` on a UTC database, so they hold a UTC wall clock with nothing marking
it as such; PostgREST serialises that as `"2026-08-09T09:49:01"`. Handing
that to `new Date()` parses it as **local** time (the spec's rule for an
offset-less date-time), so every such timestamp rendered **5½ hours early** in
IST. **`src/lib/dbTime.js`'s `parseTimestamp` is the one correct way** — it
appends the missing `Z` and passes a zone-carrying string through untouched,
so it's safe on any timestamp column. **Still unfixed, deliberately:** the
many places that only *compare* or sort naive timestamps, where a uniform
offset mostly cancels out. A period boundary can still misclassify an event
inside a 5½-hour window; that wants its own audit, not a scattergun edit.

**2. `DATE` columns — compare as a calendar string, never against an
instant.** `next_followup_date`, `estimated_close_date`, `due_date`,
`quote_sent_at`, `rfq_raised_at` and `lost_at` are `DATE`, and
`new Date('2026-08-13')` parses to **UTC midnight = 05:30 IST** — so
`new Date(col).getTime() < Date.now()` says a date of *today* is already past,
from 05:30 IST until midnight. That shipped: a follow-up due today was
reported overdue for ~18½ hours of every day. Compare `col < todayISO()` —
both are `YYYY-MM-DD`, so string order is date order. Appending the time
(`` `${date}T00:00:00` ``) is the other correct pattern, forcing local parsing.

**"Today" as a date string comes from `followupDates.js`'s `todayISO()`** —
see the Follow-ups section.

### Querying Supabase

**Every query that can return more than one row goes through
`fetchAllRows()`.** Full stop — not a per-table judgement about whether
today's row count makes it safe, since wrapping an 8-row table costs exactly
one request, identical to not wrapping it.

**A query with no `.limit()` does NOT mean "all rows".** PostgREST caps every
response at `max-rows` (1,000 here) whether or not a limit was asked for, and
nothing in the response says so: no error, no flag, just a shorter array.
This shipped as a reported bug once `leads` passed 1,000 rows — **₹3.16 Cr of
open pipeline missing, 14%**, across Dashboard, every Today screen, My Team,
EmployeeProfile, Needs Attention, the funnel and every drill-down.

**The failure mode is what makes it worth remembering.** Those queries had no
`ORDER BY` either, so Postgres returned heap order — and an UPDATE writes a
new tuple version at the **end** of the heap. So *editing* a lead moved it
past the cap: the act of curating a record is what hid it.

`fetchAllRows` does both halves, and both are required: it pages until the
rows run out, **and** appends a deterministic `id` order, because `.range()`
paging with no `ORDER BY` gives no guarantee two OFFSET queries walk the same
order — pages can silently repeat or skip rows. Two things to get right:

* **Pass `{ count: 'exact' }`** in the `.select()`. Paging then costs exactly
  `ceil(total / cap)` requests instead of one extra round trip. Forgetting it
  is slow, never wrong.
* **Pass `{ ascending: false }`** whenever the caller's own sort is descending
  **and** a consumer reduces with "first row per key wins"
  (`mostRecentLeadByParty`, `computeOrderValueActuals`, `fetchPriorStages`).
  An ascending tiebreaker hands those the *oldest* of a set of rows sharing a
  timestamp — and the legacy imports wrote whole sheets inside one
  transaction, so shared timestamps are the norm here, not an edge case.

Two guards back this up: `queryPaging.test.js` statically scans every file for
an unwrapped multi-row `.from()` chain, and `supabaseFetch.js` carries a
dev-only runtime check that warns by name the moment PostgREST's cap silently
truncates an unbounded GET.

**`ROW-COUNTS.md` (repo root) tracks which tables have passed the cap.** Five
already have — `stage_history`, `parties`, `lead_change_log`, `sites` and
`leads` — with `activities` next.

**⚠️ `speculativePages` was removed from every call site and should not come
back without a role-aware reason.** It fetched page 2 alongside page 1 for
tables known to exceed one page — but **"this table exceeds one page" is an
OWNER-SCOPE fact**, and RLS is what each viewer actually queries. A sales exec
sees a few dozen leads, so the speculative page was always out of range for
every non-owner role. **A `.range()` past the end of a result set is an ERROR
from PostgREST, not an empty page** (416 / `PGRST103` when an exact count was
requested), which `fetchAllRows` propagated as a failure of the whole query —
so Dashboard, Today, My Team, EmployeeProfile and the funnel rendered every
figure as zero for every non-owner. Activity counts and All Leads still showed
real numbers, because neither set the flag; **that split is the fingerprint of
this bug.**

`fetchAllRows` now **discards a speculative page once page 0's count proves it
was never needed**, whatever came back. That is deliberately **not** an
error-code test: the out-of-range page on `leads` returned 416, but on
`stage_history` it returned **`57014` statement timeout**, because PostgREST
must compute the exact count before it can call a range unsatisfiable. The
same missed guess surfaces as two different errors depending on the table.
Asking "did we need this page?" is right for every table and every future
failure mode. Page 0 is never covered by either rule, so a genuine first-page
failure still surfaces.

**Generalise both**: a perf change gated on row counts **must be verified as
the role with the FEWEST rows**, not the most — verifying as the owner
verifies the one case guaranteed to work. And **when a test helper models a
server, the model is load-bearing**: `fakeTable` modelled an out-of-range page
as an empty array, so two tests literally named "is harmless when the table
turns out to fit in one page" passed while the real thing was catastrophic.

**PostgREST embeds.**

* **Embedding `parties` from `leads` needs an explicit FK hint**
  (`parties!party_id(...)`) — `leads` has three FKs to `parties`, so a bare
  embed fails with "more than one relationship was found".
* **A self-referencing FK cannot be embedded by column hint at all** — see the
  architect → firm tree in the ActivityLog section.
* **Filtering on a plain embed silently does nothing** — it keeps the parent
  row and nulls the embed. Use `!inner`, and only while the facet is active
  (see All Leads' Site stage filter).
* **DDL alone isn't enough for a new relationship** — PostgREST caches the
  schema, so a migration adding one must end with
  `NOTIFY pgrst, 'reload schema'`.

### Transport, caching and retries

**Every Supabase request goes through `src/lib/supabaseFetch.js`** (wired via
`createClient`'s `global.fetch`), a retry + timeout wrapper.

It exists because of a real bug: on an **installed iPhone PWA**, saving sat
for seconds and then failed with "Load Failed", while pressing Save again
saved instantly every time; desktop was flawless on the same wifi. iOS reaps
idle HTTPS connections, and a request sent on a torn-down connection rejects
at the network layer — WebKit's wording for that is exactly
`TypeError: Load failed`. **Only saves failed because of a rule inside
postgrest-js**: it retries idempotent methods and deliberately re-throws
immediately for everything else, so the identical drop was merely *slow* on a
page load and *fatal* on a Save. Desktop browsers retry a dead keep-alive
internally; iOS surfaces it.

The rules, and don't loosen them casually:

* Idempotent methods (GET/HEAD/OPTIONS/PUT/PATCH/DELETE) retry up to 3
  attempts on either a network rejection or the 20s timeout.
* **POST retries once on a network rejection and NEVER on a timeout.** A
  rejection means the request was never delivered (which is why the rep's own
  second tap never produced a duplicate); a timeout leaves genuinely open
  whether the server already ran it, and guessing wrong writes a row nobody
  asked for.
* A caller's own abort is never retried, and an HTTP 4xx/5xx passes straight
  through — that's the server answering, not a dropped connection —
  **except a 5xx whose code proves nothing ran** (added 2026-09-21):
  `25P02` (the request was handed a pooled connection already inside a
  failed transaction — the "current transaction is aborted" outage),
  `40001`/`40P01` (rolled back), `PGRST000`/`PGRST003` (never reached a
  connection) retry for ANY method, POST included; `PGRST001` for idempotent
  methods only. **`57014` (statement timeout) is deliberately never
  retried** — re-running an 8s query on a struggling database adds to the
  load that caused it.

**⚠️ The 25P02 outage is burst-triggered.** Free/Nano runs PostgREST with an
11-connection pool; a burst of ~100+ concurrent requests (the team opening
Today at 10am, or five logged-in dev tabs HMR-refetching at once — which
reproduced it live on 2026-09-21) queues requests into the 8s
statement_timeout and leaves connections refusing every request with 25P02
until the burst ends. Mitigations: the retry above, and the pg_cron
watchdog `ops.close_stuck_api_connections()`
(`migration_stuck_api_connection_watchdog.sql`). **The cure is fewer and
lighter requests per screen** — and in dev, park the other role tabs before
saving a file.

**`errorMessage.js`** turns a surviving network failure into "Couldn't reach
the server. Check your connection and try again." It deliberately does **not**
claim "nothing was saved", since for an un-retried timed-out POST that isn't
knowable.

**`src/lib/queryCache.js`** gives the heavy company-wide reads in-flight
de-duplication and a 90s cache, wrapped **inside the query modules** so no
call site changed. Identical concurrent requests collapse into one, which also
kills React StrictMode's dev double-fetch.

* **A cache key MUST encode every argument that changes the result.**
* **Errors are never cached** — a dropped connection must not be replayed for
  90s.
* **Invalidation happens ONCE, at the transport layer**: `supabaseFetch` drops
  the cache after any successful non-GET (excluding `/rpc/`, a read here —
  except the writing functions `isWriteRequest` names: `rfq_*` and
  `delete_lead_totally`; add any new writing function there).
  Deliberately not per call site, for the same reason `lead_change_log` is
  trigger-written — `leads` alone is written from eight paths, and "remember
  to invalidate" fails the first time someone adds a ninth.
* **`signOut` clears the cache before ending the session**, since these are
  shared office machines and the payloads are whole-company aggregates.
* **If this outgrows the module, adopt TanStack Query rather than growing
  it** — the API deliberately mirrors its vocabulary so the swap is
  mechanical. **That point arrived 2026-09-21** — see Instant open below.
  `queryCache.js` stays, unchanged, for every imperative `fetchX().then()`.

**Instant open (`src/lib/queryClient.js`, `src/hooks/useCachedQuery.js`,
2026-09-21).** A screen that reads through `useCachedQuery(key, fetchFn)`
paints the last result this device saw the moment it mounts, refreshes it in
the background if older than 90s (and on returning to the app), and swaps in
the fresh answer — structurally shared, so an identical answer re-renders
nothing. The owner chose to mark the refresh with a label rather than swap
silently: the Today header's sync pill reads **Updating…** (teal, breathing
dot) while a remembered result is refreshing and **Not updated** (amber) if
that refresh failed, from `useSyncState()`; **every other screen shows the
same label in AppNav's top bar** (`.vip-header-sync`, theme section 39 —
owner's choice, 2026-09-21), and nothing at all once it's up to date.

**Converted: every screen that loads data.** Every Today screen (Home,
OwnerToday, CoordinatorToday, ManagerToday, BdmToday, TeamTodayPanel,
AssignedLeadsCard, BdmPoolCard, BdmUpdatesLine, useAttentionBuckets), the
shared **Dashboard** (all 16 Reports reads + Day Review), **All Leads**
(`LeadsListCard`, one page per filter combination), the **Follow-ups tab**,
**Lead Detail**, the **Sales Exec Profile**, **My Team**, **Search**'s
contacts directory, the **BDM Dashboard** (+ `useBdmPeriodRows`), **My
Architects**, **Architect profile** and **Architect Network**. Screens share
keys where they read the same thing (`dash/breakdown-leads`,
`dash/period/<range>`, `dash/targets/…`, `today/day-review/<day>`,
`today/bdm-architects/<id>` …), so opening one warms the others. Each
conversion's rendered text was compared line-for-line against the old code
(owner, plus the rep/manager/coordinator/BDM where the screen serves them):
identical. **Measured on a production build (owner, office PC):** remembered
Today 9–11 ms, Dashboard 26–37 ms, 0 requests; nothing remembered, Today
~1.6 s, Dashboard 0.8 s first numbers / 2.6 s complete. Rules:
* **The key encodes every argument** (a day, an employee id, a period) —
  queryCache.js's rule. The signed-in auth user id is prefixed automatically
  (`scopedKey`), and the whole store is wiped on sign-out and on any session
  ending (`clearQueryData`) — shared office devices, both guards deliberate.
* **Stored in IndexedDB, only for queries that opted in** (`meta.persist`,
  the hook's default; `persist: false` for a large fallback or a typed
  search), only successful ones, for at most a day.
* **Saved data survives deploys unless its SHAPE changed** (2026-09-21 —
  until then every deploy wiped everyone's saved numbers, making their next
  open the slow one). The `buster` is `CACHE_SHAPE_VERSION:DATA_SHAPE_ID`;
  `DATA_SHAPE_ID` is a hash of the files that decide what a remembered query
  returns — every `src/lib/*Queries.js` plus the helpers listed in
  `scripts/dataShape.mjs` — stamped by vite.config.js at build time. A deploy
  that only touches screens, styles or wording keeps saved data; one that
  touches a query file discards it. Proven on real builds: a component-only
  change kept the stamp and Today painted before any data response; a
  one-comment change to a query file changed the stamp.
  **Two rules keep this safe:** (1) a `useCachedQuery` fetch must be a plain
  call to a function from a stamped file — never inline `.then`/`Promise.all`
  reshaping; combined fetches live in `src/lib/screenQueries.js`.
  `src/lib/cachedQueryShape.test.js` fails the build otherwise (a throwaway
  file with both kinds of violation made it fail, as it should). (2) If a
  screen starts READING a field its query file doesn't show changing (e.g. a
  migration adds an RPC output column), bump `CACHE_SHAPE_VERSION` in
  queryClient.js by hand.
* **What's stored must survive JSON** — no Map/Set/Date in a query result.
  BdmPoolCard and BdmToday keep entries/raw rows and rebuild Maps in
  `useMemo`.
* **A list the screen edits in place** (follow-ups, notifications, the pool)
  is state seeded from the query in an effect and re-seeded on refresh.
* **A successful write re-fetches whatever is on screen** —
  `invalidateAllQueries()` also calls `queryClient.invalidateQueries()`.
* **`refetchInterval`** (the desk queues only): re-asks on a timer while the
  page is visible, never in a hidden tab. Such a query refreshes **quietly**
  (`meta.quiet`) — the pill doesn't flash "Updating…" each minute — but a failed
  refresh still reads "Not updated".
* **Retries:** one extra try after 4s (`retry: 1`), on top of supabaseFetch's
  immediate transport retries — a first load that hit a momentary 500 fills
  itself in (seen live on a manager's Today).
* **The account is remembered too** (AuthContext, `vip-employee` in
  localStorage, keyed to the auth user): the app draws at once and
  re-confirms the employee row in the background; any different answer
  (including "no such employee") replaces it, and sign-out clears it.
* The phone greeting's min-width drops to 160px (section 38) so the longer
  pill labels fit at 375px — measured, not guessed.
* **Dashboard's pattern:** each old `all*` state is now a query-derived
  const under the same name, so no card changed. Two stay state: `allTargets`
  (SetTargetForm/cancel edit it in place via `mergeTargetRow`, seeded from
  its query) and `selectedExecId`. The "Right now" snapshot is keyed by the
  manager's scope (`snapshotOwnerIds`), so My and Team are two remembered
  answers. `loading` = "no result yet for this range", so remembered numbers
  render the cards at once. `EMPTY` is one shared frozen-by-convention array
  so the scoped `useMemo`s don't recompute on a fresh `[]` every render.
* **Lead Detail opens from its saved copy but EDITS WAIT** (owner's choice,
  2026-09-21: "instant, edits wait"). While a remembered copy is refreshing,
  or its refresh failed, every control that writes is disabled —
  `<fieldset className="vip-lock" disabled={editsLocked}>` around the
  quick actions, the four edit sections (desktop inline + mobile summary
  rows), the follow-ups card and remarks, plus the mobile ⇄ button. A save
  from a stale copy could quietly undo a colleague's change. When the fresh
  copy lands, the page re-seeds ONCE and the edit forms remount (`key` from
  `seed.version`, each one DISTINCT — a shared key duplicated two cards on
  screen), so their useState seeds start fresh. Later refreshes are not
  re-applied (that would wipe a half-typed form); the page's own saves keep
  merging into local state as they always did. The seed runs in a layout
  effect, so the saved copy is in the first paint. The lookups (execs, areas,
  products) are their own shared queries. The "heal unlinked site contacts"
  write runs only from a fresh copy. A refresh that answers PGRST116 (the
  lead is gone for this viewer) shows "Lead not found", never the saved copy.
  Measured: saved copy at 0.05 s, locked, unlocked when the fresh copy
  arrived (~1–5 s depending on load).
* **A list edited in place is seeded in a LAYOUT effect** (Follow-ups tab,
  Sales Exec Profile's follow-ups, Architect profile) so it's in the first
  paint, not one empty frame after "Loading…" clears.
* **Not converted, deliberately:** typed search RESULTS (Search's
  leads/sites, All Leads with a search term — every term would be its own
  saved copy), forms (New Lead, Log Activity) and Profile.

**📄 `PERFORMANCE.md` (repo root) is the standing reference** — read it before
adding a screen, card or query. The measured diagnosis was that "everything is
slow" came from **32 concurrent requests starving each other, not slow
queries** (the same `leads` fetch measured 868ms alone and 5,143ms during a
real page load). Its two most important rules: **never download rows just to
reduce them in the browser**, and **`fetchAllRows()` is a transitional escape
hatch, not the goal** — it is O(table size) and every new use should be
questioned rather than copied.

**Server-side aggregation.** `leads_category_breakdown()` and
`leads_needing_attention()` do the counting in Postgres instead of shipping
every lead to the browser. Both are **`SECURITY INVOKER`** — Postgres's
default, stated explicitly, and the load-bearing property: as `SECURITY
DEFINER` a sales exec calling one would see the whole company. Consumers
**fail soft**, falling back to the exact client-side computation, so a missing
RPC degrades rather than breaks.

For the attention RPC, **SQL owns the PREDICATES and JS owns the
PRESENTATION** — it decides only bucket membership, and `attention.js` still
builds every row and label through the shared `assembleBuckets`, so the card
and its drill-down cannot drift. Two bugs it caught that a count-only check
would have missed: `NULL LIKE 'legacy-%'` is NULL rather than false, which
silently dropped **every app-created lead** from two buckets (hence the
`COALESCE(..., false)`, which must not be removed); and buckets sort by age
with a *stable* sort, so equal-age leads keep insertion order — without an
explicit `ORDER BY id` the two paths agreed on *which* leads were stale while
disagreeing on their order.

**A `sales_manager` viewing their own "Team" scope deliberately never uses the
fast path** — the RPC's RLS-scoped result can't replicate that role's
client-side My/Team toggle. Every other role has no such toggle, so plain RLS
scoping is already correct.

### Cleaning up test data

**Clean up your own test rows at the end of a live trial** — the owner asked
for this explicitly, so they don't have to run SQL by hand. An exec or
coordinator session has **no DELETE grant**, so the delete must run from an
**owner** session — with that owner's Profile → Test accounts switch ON, or
rows a test login created are invisible to it and the delete matches nothing.
With an owner logged in on a role port,
`const { supabase } = await import('/src/lib/supabaseClient.js')` reuses the
real authenticated client, then `.delete().in('id', […]).select('id')` and
re-select to confirm.

**Delete only rows the current session actually created** — read the table
back first and match on id/`created_at`/the distinctive text you typed. Rows
from earlier sessions or the owner's own testing are not yours to remove;
list them for the owner instead. **Prefer trials that write a new row over
ones that mutate an existing lead** — a modified `next_followup_date`,
`order_value` or `site_stage` has no undo.

### Libraries

**No GPS, geocoding or drag-and-drop libraries** — all deliberate.
`write-excel-file` (All Leads' Download Excel) is the one file-format library,
and it is only ever imported dynamically, never statically.

## Commands

- `npm run dev` — dev server (default port 5173)
- `npm run build` — production build
- `npm run preview` — preview the production build
- `npm run lint` — Oxlint
- `npm test` — Vitest

## Local environment notes

`.claude/launch.json` and `.claude/dev-server.cmd` let the preview tooling
start the dev server even if Node isn't on PATH in a fresh shell
(`export PATH="/c/Program Files/nodejs:$PATH"` fixes that manually).
`.claude/preview-server.cmd` (`npm run build && npm run preview`) is what to use,
not the dev server, for any PWA / service-worker / offline testing. **Its
`tostem-crm-preview` config (port 4173), `tostem-crm-dev` (5173) and `prod-5182`
were removed from `launch.json` on 2026-12-23** at the owner's word (`prod-5182`
also shared a port with `role-coordinator`); the `.cmd` files remain — re-add a
config to use one.

**Claude cannot type a password into the login form.** Entering credentials
into any field is off-limits, so storing them changes nothing. The working
flow is that **the user logs in once per origin** and Claude drives the
already-authenticated app; sessions persist per origin, which is what the
seven role ports are for. **When nothing is logged in, say so and ask** —
don't assume a fresh tab means a fresh session, and don't silently fall back
to reasoning-only verification.

**The preview's Supabase session is shared across every tab on an origin**,
including tabs a human tester opened. A login for one manual test silently
carries over into a later "unauthenticated" check, producing false-positive
real writes. Confirm which state a tab is actually in (expect
`permission denied` from an intentionally logged-out check, or check which
employee name renders) rather than assuming.

**The documented fallback when a login genuinely isn't available** is a
throwaway Vite harness mounting the real component with
`supabaseClient`/`AuthContext` aliased to stubs. It proves render, ordering
and gating — never a real write under RLS.

## Open TODOs

Deliberately deferred, not forgotten. Full detail in `PHASE9_LOG.md`.

1. **Append-only tables are protected by one layer, not two** — see the RLS
   grants bullet in Conventions. Not exploitable today; wants a small REVOKE
   migration before full rollout.
2. **No test covers the create-flow submit handlers.** New Lead and Log
   Activity are verified to render and populate for every role, and the writes
   behind them are proven, but submitting was deliberately not exercised —
   it would add rows that couldn't be cleanly reversed. Untested: field
   validation, the `lead_needs_an_anchor` CHECK surfacing as a UI error, the
   post-submit reset, and `ActivityLog`'s side-effect warning path.
3. **Deferred verification:** push notifications end to end (needs a real
   device), real-device iOS/Android rendering, and installed-PWA (standalone)
   rendering.
4. ~~The mobile quick-actions sheet on Lead Detail has never been opened by a
   real tap.~~ **Closed 2026-09-15:** opened by a real tap during BDM Step 3's
   live loop, and a lead was marked Won from it.
5. **BDM, unexercised:** the 24-hour pool nudge (needs a day-old pool lead),
   any BDM/rep push arriving on a real phone, and a coordinator or manager
   completing an architect follow-up (same code path as a rep's).
6. **On-hold leads with no live reminder** — 71 of 111 on 2026-09-16 (69 of
   them with no hold reason either, mostly legacy imports). On-hold leads are
   excluded from the stale bucket and have no `next_followup_date`, so these
   sit on no attention list. The owner's call: **leave the data as is** for
   now. ~~Related, still unbuilt: the on-hold "can't cancel" lock
   (`FollowUpList`'s `lockedIds`) is never supplied by any caller~~ **closed
   2026-09-18:** `followUpQueries.js`'s `isHoldReviewFollowUp`/
   `lockedFollowUpIds` (reads the embedded lead's own `current_stage`, so no
   caller needs a second query) is now wired into every list that renders a
   Cancel button — `LeadFollowUpsCard`, `FollowUpsCard`, `EmployeeProfile`,
   `Home`, `OwnerToday`, `BdmToday`, and Home's `followUpPanel` drill-down.
   Verified live on Sandeep Jain's lead (#1446, owner session): the hold
   review's row shows "Can't be cancelled while the lead is on hold" with no
   Cancel button, same as before, but now for real everywhere instead of by
   accident nowhere.
7. **Follow-ups audit leftovers (2026-09-16):** ~~BDM pool-lead reminders
   probably move to the rep on assignment (`reassign_open_follow_ups`,
   contradicting `BDM.md`; unverified live)~~ **fixed 2026-09-18, SQL run:**
   the trigger reassigned EVERY open follow-up on a lead to the new owner,
   not just the previous owner's — so a BDM's own reminder on a pool lead
   (owner NULL → rep) got swept up and handed to the rep on first
   assignment. `Schema/migration_followups_bdm_pool_reassign_fix.sql` scopes
   the UPDATE to `assigned_to = OLD.owner_employee_id`, which is never true
   when `OLD.owner_employee_id IS NULL` (a pool lead's first assignment), so
   a BDM's reminder is now left alone; an ordinary A→B reassignment is
   unaffected. **Still needs verifying against a real BDM pool
   assignment** — nothing has exercised this path live yet. ~~overdue pushes repeat daily with no cap and the sender's
   fetch isn't paged~~ **paging fixed and deployed 2026-09-18:**
   `send-followup-reminders/index.ts`'s `drainFollowUps` had no `.range()`
   paging at all, so once open-and-overdue reminders crossed PostgREST's
   1,000-row cap the tail silently stopped being processed — no push, no
   error, nothing to say so. Now pages in `FOLLOWUP_PAGE_SIZE` (1,000)
   chunks ordered by `due_date, id` with a `FOLLOWUP_RUN_LIMIT` (20,000)
   ceiling per run. The daily-repeat behaviour itself is unchanged and still
   deliberate (an overdue reminder is meant to nag every morning until
   dealt with) — "no cap" here meant the fetch, not the repetition.
   `supabase functions deploy send-followup-reminders` run 2026-09-18;
   **not yet verified against a real >1,000-row backlog** (the company is
   nowhere near that volume today, so this can only be verified by reading
   the deployed code's behaviour, not by observing a real truncation fixed).
   ~~generic titles~~
   **fixed 2026-09-18** (half done 2026-09-16): `ActivityLog`'s
   lead-anchored "Next follow-up" already wrote "Follow up with {lead} after
   {activity}"; the bulk queue's own `createFollowUp` call
   (`DrilldownPanel.jsx`'s `handleSaveDate`) was passing `r.title`, a field
   that doesn't exist on an ageing-panel row (the real field is `r.party`) —
   so the notes annotation silently never fired and the title stayed the
   bare `'Follow up'` no matter what. Both now read `r.party`, matching the
   `ActivityLog` wording. ~~`activity_type` meaning two things~~ **fixed in
   code 2026-09-18, migration not yet run — see Outstanding migrations,
   deploy-order warning:** `follow_ups.activity_type` (what a reminder is
   FOR) and `activities.activity_type` (what someone actually DID) shared a
   name and a value list but never meant the same thing.
   `Schema/migration_followups_rename_activity_type.sql` renames the
   `follow_ups` column to `planned_activity_type`; `activities.activity_type`
   is untouched. `followUpQueries.js`'s `FOLLOW_UP_SELECT` and
   `dayReviewQueries.js`'s `fetchFollowUpsDueOn` both alias it straight back
   to `activity_type` in the returned JSON
   (`activity_type:planned_activity_type`), so every other file that reads
   `f.activity_type` off a follow-up row — `FollowUpList`, `dayReview.js`,
   `LeadDetail`'s `holdReview`, `logActivityPathFor`, `isArchitectFollowUp`
   — needed no change at all; only `createFollowUp`/`updateFollowUp` (the
   two writers) and the two SELECT strings touch the raw column name.
   **The owner chose "rename the column" over "leave it" or a bigger
   planned-vs-actual restructure** — an AskUserQuestion menu of three
   options, tradeoffs explained, 2026-09-18. Reschedule escaping "missed"
   and 58% of completions with no activity — **both explicitly left as-is**,
   same menu: the owner picked "leave it" for both rather than adding a
   persistent missed-counter or gating the "Just mark done" shortcut.
   ~~Two different "overdue" counts~~ **labelled, not unified, 2026-09-18**
   (owner's pick off the same menu): Today's count is LEADS with an overdue
   reminder, the Follow-ups tab's is overdue REMINDERS themselves (a lead
   can carry more than one) — legitimately different questions, not a bug.
   `attention.js`'s `followups_overdue` bucket title is now "Leads with
   overdue follow-ups" (was the bare, collision-prone "Follow-ups overdue");
   `FollowUpsCard.jsx`'s hint line now reads "… · counts are reminders, not
   leads". Logging from Lead Detail doesn't offer to close a due reminder
   (**considered and declined** — the
   per-row "Log activity & close" on the Follow-ups card already covers it,
   and `FOLLOWUPS.md` Rule 4.5 already reversed a near-identical feature
   once); ~~bulk "Set a follow-up on all N" has no duplicate check~~ **closed
   2026-09-16:** skips a lead that already has one open and reports the
   skip count ("Set for 4 of 5 — 1 already had an open reminder").
8. **A revised RFQ with revision number 0 reads "Fresh"** (flagged
   2026-12-05; the owner said **not now** — don't fix it in passing).
   `revisionLabel` (`src/lib/rfqDesk.js`) ends
   `rfq.revision > 0 ? 'R…' : 'Fresh'`, so a row stored `kind = 'revised'`,
   `revision = 0` is shown as Fresh. It can arise when the lead was already
   at RFQ Raised or later (so Log Activity classes the RFQ as revised) but the
   CRM holds no earlier RFQ that counts (so the number is 0). Seen on one real
   RFQ (#193); how many others there are is unchecked. If estimation reports
   "this is a revision but shows Fresh", check the row's stored `kind` first.
   The proposed change was to read "Revised" instead.

## Roadmap

0. ✅ Environment + scaffold
1. ✅ Supabase project, schema, RLS policies
2. ✅ Employee login (Supabase Auth), AuthContext, protected/role-based routing
3. ✅ Party/site/lead intake (search-before-create)
4. ✅ Activity logging (`/activity`)
5. ✅ Dashboards, employee management, Home hub, global search, reporting cards
6. ✅ PWA polish (installable). Out of scope: background sync / auto-retry of
   failed submissions, and iOS's cache-clearing on inactive PWAs.
7. ✅ Deploy + pilot. Follow-ups, the mobile redesign, the Day Review and the
   Today Briefing rebuild all shipped during this phase.
8. ✅ Sales Coordinator role (role 3 of 4), including entry-on-behalf and the
   team Today screen. Out of scope by decision: push notifications for red
   flags, company-wide comparison views for a coordinator, and de-duplicating
   parties/sites created across teams after the scoping change.
9. ✅ QA audit across all roles and both breakpoints — findings and the
   deferred items in `PHASE9_LOG.md`.
10. ✅ Sales Manager role (role 4). Schema, RLS and every screen shipped and
    were driven across all four roles at both widths. Still open: the two
    real managers own no leads until their Excel import lands, and the
    coordinator's "Reassign owner" dropdown still offers every active rep
    although the database refuses an out-of-team target.
11. ✅ Business Development Manager role (role 5), 2026-09-15 — pool handoff,
    BDM screens and Dashboard, BDM targets, Architect Network, architect
    follow-ups. Build log in `BDM.md`. Still open: the real BDM's architect
    import.

For domain model, lead-sourcing logic, and locked-in design decisions, see
`DECISIONS.md`.
