# SEAFORM.md — a second business line in the same CRM

**Status (2026-12-16): Phases 1–3 are live.** CLAUDE.md describes what is.
This file is the plan
and the owner's locked decisions, in the shape `RFQ-DESK.md` and `BDM.md`
used. Once Seaform ships, CLAUDE.md describes *what is* and this file becomes
the build log for *why*.

VIPSAR sells Tostem windows & doors today. It is starting to sell **Seaform
kitchens** (the German brand Bauformat). The CRM has to carry both, with
figures kept apart, inside one app.

---

## 1. The chosen direction — Plan 1 (owner, 2026-12-15)

**One app, one database, a business switch.** Every lead, activity,
follow-up, target and figure belongs to exactly one business — `tostem` or
`seaform`. People, architects, firms, clients and sites are shared.

Plans considered and declined:

- **Plan 2 — the same code deployed twice with two databases.** Total
  separation, but nothing shared (an architect entered twice, two logins, no
  cross-business view) and every migration run twice by hand.
- **Plan 3 — a copied codebase.** Every fix built twice; the two drift.

Plan 1 won because the two businesses sell to the same architects and the
same homeowners — a house needs windows and a kitchen — and that overlap is
the most valuable thing the CRM can show.

## 2. Locked decisions (don't reverse without asking)

| # | Decision | Owner's answer |
|---|---|---|
| D1 | Who uses both businesses | **Only three people**: the two owners (the owner who set this plan, and Vipin Beniwal) and **Raghav Dhingra as BDM in both**. Everyone else belongs to one business and never sees a switch. |
| D2 | Separate numbers | Every figure is per business. Seaform must never appear in a Tostem figure, or the reverse. |
| D3 | Combined figures | Yes, for the owners: the switch reads **Tostem · Seaform · Both**. "Both" adds the two together on Today and the Dashboard. Creating a lead or logging an activity always names one business. |
| D4 | Shared contacts | Clients, architects, firms and sites are shared across both businesses. |
| D5 | Seeing the other business's lead | **A tag only**: "Also with Seaform · Design · Amit". The other lead can't be opened; its value and notes stay with its own team. |
| D6 | Passing a lead across | **Yes**, a rep can pass a lead to the other business. The new lead records "passed on by {rep}". **Shown, not counted**: reports can list who passed what and what was booked, but it adds nothing to that rep's targets or booked value. |
| D7 | Branding | The VIPSAR brand for both, each with **its own colour accent and a label** ("Tostem" / "Seaform") so nobody is unsure which business they're in. |
| D8 | Seaform's stages | **A generic kitchen list for now**: Enquiry → Showroom visit → Measurement → Design → Quote → Negotiation, plus Won / Lost / On hold. Replaced when the owner sends the real steps; existing Seaform leads get moved onto the new list then. |
| D9 | Existing Seaform data | Yes, there is an Excel sheet to import (Phase 4). |
| D10 | Timing | The Seaform team should start as soon as possible, so Phases 1–3 are the launch and everything else follows. |
| D11 | Seaform's real process | **Placeholder**, to come from the owner later (Phase 5). |
| D12 | Seaform's colour | **Plum** `#6e3b7a` (tint `#f2e9f4`). Tostem keeps its blue. |
| D13 | Choosing a business (2026-12-16) | People in both are **asked when the app is opened**, before Today. To change, they **tap the label on Today only**; everywhere else the label does nothing. No switch bar. |
| D14 | Everyone else (2026-12-16, changed 2026-12-25) | **No label at all.** Only people in both businesses see "Tostem" / "Seaform". |
| D15 | "Both" (2026-12-16) | **Left for later.** The choice is Tostem or Seaform for now; D3's combined view still happens, in Phase 4. |
| D16 | Seaform's products | **Kitchen** and **Wardrobes**. |
| D17 | Lead sources | Scanning, Referral, Architect referral, Walk-in and **Seaform** (leads the brand passes on, Lixil's counterpart). No Lixil. |
| D18 | Offices | **None for now**: a Seaform lead isn't asked for an office. |
| D19 | Quote value | **Whoever works the lead** types it (there is no estimation desk). |
| D20 | Seaform's lead stages (replaces D8's placeholder list) | **Calling, Site survey, Presentation, Design development, Design review, Quote submission, Negotiation**, with Won, Lost and On hold. A client meeting is an Old Meeting from Design review onwards. |
| D21 | "Also with …" tag, first piece of Phase 4 (2026-12-17) | A lead shows **"Also with Seaform · Design review · Gunjan"** (other business, stage, owner's name) when the same client is a lead there. **Same client = the lead's main party, a party record with the same mobile (last 10 digits), or the same site** — never the architect or referrer. Shown to **everyone who can open the lead**, on the lead page only (People card; a card of its own on the read-only page). Tag only, never a way in. |

## 3. How the separation works (the technical shape)

### 3.1 The business is a column, and the database enforces it

- `business text NOT NULL DEFAULT 'tostem'` with a CHECK (`tostem`,
  `seaform`) on every table that carries per-business work: `leads`,
  `activities`, `follow_ups`, `targets`, `stage_history`,
  `lead_owner_history`, `lead_change_log`, `loss_reasons`, `lead_remarks`,
  `notifications`, `rfqs`. On the lead-child tables it is **copied from the
  lead by a trigger**, never sent by the app — the `lead_change_log` rule:
  the first forgotten call site is the bug. A lead-less activity (Office Day,
  Architect Meeting) or reminder takes the business it was logged in.
- **The app tells the database which business is on screen** with one
  request header (`x-vip-business: tostem | seaform | both`), added in ONE
  place — `supabaseFetch.js`, which already wraps every request.
  `visible_businesses()` reads it from `request.headers`.
- **A RESTRICTIVE `business_scope` SELECT policy** on each of those tables
  keeps only rows whose `business` is the one on screen (or either, for
  "Both") **and** one the viewer belongs to. This is exactly how
  `hide_test_accounts` works today: restrictive policies only remove rows,
  so every existing query, policy and SECURITY INVOKER RPC (the Dashboard's
  eight) is scoped with no change. A screen that forgets a filter shows
  less, never the wrong business.
- **A missing header means `tostem`.** That is what lets Phase 1 run while
  the current app is live: the old build sends nothing and keeps seeing
  exactly what it sees today.
- Inserts take `business` from the header via a BEFORE INSERT trigger; "Both"
  is refused for a write (a lead must belong to one business).

### 3.2 Who works where (simplified 2026-12-16)

`employees.businesses` (a list: `tostem`, `seaform`). There is a third owner,
Khushbu Khanna, who is **Tostem only** (D1 names just three people for both). **No per-business
roles and no separate membership table** — the three people in both hold the
same role in each (owner, owner, BDM). If someone ever needs two different
roles, that is when a table gets added. A coordinator or manager must work in
every business their executive does (trigger).

### 3.3 What each business can differ in — one config file each

`src/lib/business/tostem.js` and `seaform.js`, read through a
`useBusiness()` hook: the stage list, labels, funnel order and the stages a
rep can't skip; lead sources (Lixil is Tostem-only); products (`products`
gets a `business` column); activity types; target metrics; colour accent
and label; and **feature switches** — `rfqDesk` (the Lixil desk, Tostem
only), `bdmPool`, `architectNetwork`. Today these are hardcoded in ~14 files
that import the stage list, ~24 that name a stage literally and ~32 that
mention Lixil; each moves behind the config. The SQL stage rules
(`enforce_owner_only_stage_change()`'s funnel ranks and the RFQ desk gate)
become per business the same way.

### 3.4 Things that bypass RLS and must be handled by hand

- **SECURITY DEFINER functions** (`accompanied_activities`,
  `manager_activity_on_team_leads`, the `rfq_*` actions, the role helpers)
  — each gets an explicit business filter; the audit lists every one.
- **The Edge Function** (service_role) — reminder and assignment pushes say
  which business they're about.
- **Caches** — the remembered-screen keys (`scopedKey`) and `queryCache.js`
  keys gain the business, so switching never paints the other business's
  saved numbers. `CACHE_SHAPE_VERSION` is bumped once.
- **Excel exports** name the business in the file and its About sheet.

### 3.5 Cross-business tag (D5) and passing a lead (D6)

- The tag comes from one SECURITY DEFINER RPC, `other_business_leads(party
  or site ids)`, returning only business, stage and owner name — the
  `accompanied_activities()` pattern: shown, never counted, nothing more
  readable than that.
- "Pass to Seaform/Tostem" on Lead Detail creates a lead in the other
  business on the same client and site, **unassigned, in that business's
  owner queue** (the BDM pool card, generalised), with
  `passed_on_by_employee_id` set. It never counts toward the passer.

## 4. Phases

Each phase leaves Tostem working exactly as it does today.

1. **Database foundation (invisible).** Written:
   `Schema/migration_business_lines.sql` (+ `verify_` and `rollback_`).
   Business labels on 12 tables, `employees.businesses`, the header, the
   restrictive `business_scope` policy on 13 tables, stamping triggers.
2. **App plumbing (Tostem looks identical).** The header, `useBusiness()`,
   the per-business config, cache keys, the switch (visible only to people
   in both businesses), the Tostem accent and label.
3. **Seaform goes live (the launch).** Seaform config (generic stages,
   products, sources, activity types), its accent, Seaform staff added in
   Manage employees, and the core screens working for Seaform: Today, New
   lead, Lead detail, Log activity, Follow-ups, All leads, Search, a basic
   Dashboard. RFQ desk and Architect Network stay Tostem-only.
4. **Together.** "Both" for the owners, the cross-business tag, passing a
   lead across, Raghav's BDM screens across both, the Excel import.
5. **Seaform's own process.** The owner's real steps replace the generic
   list (with a data move for existing leads); Seaform targets and reports;
   any Seaform-specific desk (design / quote) the real process needs.

## 5. Open questions

- **Q1 — The Seaform team.** Answered 2026-12-16: Gunjan is the only person
  working Seaform sales for now. New people also need an Auth login made by hand in Supabase.
- **Q2 — Database plan.** Supabase is on the smallest compute, and bursts of
  requests already caused the 25P02 outages. An upgrade (roughly $25+/month)
  before the Seaform team starts is advisable. The owner's call.
- **Q5 — The real Seaform process** (D11), when ready.
- **Q6 — The Excel file** to import (D9), when ready.

## 6. Session log

- **2026-12-15** — Directions brainstormed; owner chose Plan 1 and answered
  D1–D11. This file written. Nothing built.
- **2026-12-16** — Owner asked whether a simpler design existed (the app
  filtering instead of the database). Kept the database approach — the
  numbers must be independent even if a screen has a mistake — and dropped
  per-business roles. Phase 1 SQL written; not yet run.
- **2026-12-16** — Phase 1 run by the owner and verified: 0 FAIL, T1–T12 PASS.
- **2026-12-16** — Owner answered D12–D15 and Phase 2 was built:
  `src/lib/business.js` (the choice, kept per tab in sessionStorage, so
  reopening the app asks again and a reload doesn't), `BusinessChooser`,
  `BusinessLabel`, the header in `supabaseFetch.js` (nothing is sent for
  Tostem), Seaform's own cache keys, plum tokens (theme's last section). A
  switch reloads the app. Checked as the owner at 375px and 1280px: Seaform
  reads empty, Tostem's figures return unchanged. **Not checked:** the plain
  label as a one-business person, dark mode, a real phone.
- **2026-12-16** — Phase 3 built. Database: `migration_seaform_live.sql` +
  `verify_seaform_live.sql` (**not yet run**). App: per-business lists in
  `src/lib/businessConfig.js` (stages, sources, what exists), fixed when the
  app loads, so changing business reloads it; on Seaform there is no RFQ
  anything, no Architect Network, no office, no targets, no joinery question.
  Checked as the owner on the dev server: New lead, Dashboard, the menu, and
  Tostem unchanged; 1009 tests and the build pass. **Not checked:** anything
  needing a Seaform lead (none can be made until the migration runs) — Lead
  detail, Log activity, Follow-ups, All leads rows; no exec or coordinator
  session; no real phone.
- **2026-12-16** — `migration_seaform_live.sql` run by the owner;
  `verify_seaform_live.sql` 0 FAIL, T1–T13 PASS (its first run stopped at T13
  on a mistake in the check itself, fixed).
- **2026-12-16** — Live trial as the owner on the dev server with one
  "TEST Seaform" walk-in lead, then deleted with its client, site and
  follow-up (0 rows left). Worked: capture (starts at Enquiry, no office),
  Lead detail at phone and desktop widths, Kitchen + quote value, Enquiry to
  Design, follow-up, All leads, Search. **Still unchecked:** Log activity (an
  owner has none), Gunjan's own screens, an exec or coordinator on Seaform.
- **2026-12-16** — First Seaform person named: **Gunjan, Sales Manager**.
  Their login and employee row are the owner's to create. **Do not hand out
  the login before the deploy**: the live build sends no business header, so
  a Seaform-only person there gets Seaform records on Tostem's screens.
- **2026-12-16** — Owner's Add employee was refused on Seaform (the form made
  a Tostem person, which the Seaform view may not create). Fixed:
  `insertEmployee` adds the person to the business on screen. Checked with a
  deliberately invalid insert (nothing saved).
- **2026-12-16** — Gunjan added (employee 59, `sales_manager`, Seaform only).
- **2026-12-16** — Checked signed in as Gunjan (dev server, test lead 2029,
  deleted afterwards with its client, site, activity and follow-up). Worked:
  no business chooser, plain Seaform label, capture, Log activity (no RFQ; a
  meeting logs as New Meeting; only Seaform people offered as company),
  follow-up, Today, Dashboard, lead page, profile, Team Report. Fixed: Today
  no longer shows the target box on Seaform. **Unchecked:** exec and
  coordinator on Seaform, My Team with people in it, a real phone.
- **2026-12-16** — Owner confirmed the launch works and named Seaform's stages
  (D20). App, `migration_seaform_live.sql` and `verify_seaform_live.sql`
  changed. SQL re-run by the owner (their check passed), then deployed.
- **2026-12-17** — The 6 sheet leads imported (Gunjan owns them; Tostem copies
  left alone, owner's call). Phase 4 started with the "Also with" tag (D21):
  `Schema/migration_other_business_leads.sql` + `verify_other_business_leads.sql`,
  `src/lib/otherBusiness.js`, one line in `LeadDetail.jsx`. **Database step not
  yet run; the app shows no tag until it is.** Still to build in Phase 4:
  passing a lead across (D6), the "Both" view (D3), Raghav's screens across both.

## 7. Left for later phases (don't lose these)

- **A push or in-app link about the other business's lead** should open in
  that business (today the choice screen shows first, and the wrong pick reads
  "Lead not found"). Phase 4.
- **Manage employees has no "works in" setting**: the owner chose to send
  names, so it is one SQL statement per person for now.
- **A coordinator's Seaform-source lead sends its exec no alert** (the "new
  Lixil lead" trigger and its wording are Lixil's).
- **A Seaform BDM** still sees Tostem's joinery columns and BDM targets
  (Phase 4, with Raghav's screens across both).
- **Moved to Phase 5 (targets):** `targetQueries.js` moves to
  `onConflict: 'business,employee_id,period_type,period_value,metric_name'`,
  then drop `targets_employee_period_metric_unique`.
- **D5 catch:** a Seaform executive can't find a client only Tostem has worked
  with (parties are visible through one's own leads), so they may create a
  duplicate and the "Also with …" tag won't appear. Match on mobile number.
