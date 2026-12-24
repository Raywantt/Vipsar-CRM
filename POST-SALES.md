# POST-SALES.md — after a deal is won (Tostem only)

**2026-12-23 — direction change (P28–P31): the post-sales screens become one Orders screen with a stage toggle, built one careful step at a time; the plan is in §7.**

Status: **Step 1 LIVE in the app, switch OFF (2026-12-21)** (§4) — the
migration is run and verified (`verify_post_sales.sql`, 21/21 PASS), the Edge
Function deployed, the first-draft screens built and deployed (commit
`bb8e5f1`). Claude Design will redraw the screens from
`POST-SALES-DESIGN-BRIEF.md`. **Steps 2–4 (documents, site visits, final
measurement) are designed below (§6) from the team's visit workbook. Step 2
(documents + the first visit) is LIVE in the app, 2026-12-21 — migration run
and verified (19/19), Edge Function redeployed (§6). Step 3 (the visit log and
the whole journey on the lead page) is BUILT, 2026-12-21; migration run and
verified (17/17), app pushed and the Edge Function redeployed (§6).** The owner explains the process step by step; this file collects
the rulings.

Seaform is out of scope: every piece here is switched off for it in
`businessConfig.js`.

## 1. The flow

1. **A deal is marked Won** (by anyone, any of the ways Lead Detail allows).
   The CRM opens an **order** for that lead.
2. **The accountant is told**: client, the day it was won, the order value.
3. **The sales exec hands the booking amount (token) to the accountant**, who
   records it. The CRM stamps the date and time itself.
4. **Booked orders** — once the token is recorded the order appears on a new
   screen for the **Estimation Executive** (Harpreet Kaur), with the full lead
   page open to her.
5. **Two documents.** In parallel, the exec gives their **sales coordinator**
   the *Planned Joinery Details* and the *Design Sheet*. The coordinator ticks
   each as received on the lead.
6. **Initial site visit.** Once **both documents are ticked AND the token is
   recorded**, the coordinator can set up the initial visit of the sales exec
   and a site engineer to the client's site.
7. **Visits** — after the first visit (exec + site engineer) the site
   engineer goes back alone, as often as the site needs, until it is ready.
   The coordinator records every visit (sheet "Initial site visit").
8. **Final measurement** — once everything is sorted the site is measured one
   last time, in one or more lots, before the dimensions go to Lixil (sheet
   "Final measurement"). Sending to Lixil and production are a later step.

## 2. Rulings (owner, 2026-12-21)

| # | Ruling |
|---|---|
| P1 | **New role: Accountant** — Jaspreet Kaur. Her login is created by the owner in Supabase, like the RFQ desk logins. |
| P2 | **One token amount per order**: amount, payment mode (Cash / Cheque / UPI / Bank transfer) and a note. Date and time are stamped by the CRM, never typed. No later instalments yet. |
| P3 | **Documents are a tick each** (Planned Joinery Details, Design Sheet), recording who ticked and when. No file upload. |
| P4 | **The visit unlocks on documents AND token** — both documents ticked and the token recorded. |
| P5 | **Only deals won from launch day** enter the flow (a `live_from` stamp, like the RFQ desk's). The 136 deals won before it stay as they are. |
| P6 | **Booked orders is view only for the Estimation Executive for now**: the list, and the full lead page read-only. Her actions come in a later step. |
| P7 | **Alerts** (push + in-app): the **accountant** on Won (part of the flow), the **coordinator** on Won (to chase the two documents), the **sales exec** when their visit is set up. Not alerted: estimation on token, exec on token. |
| P8 | **The site engineer is a name only** — no CRM login. |
| P9 | **Who handles an order's documents and visit** = the sales coordinator of the lead's owner (`employees.coordinator_id`). Exceptions: an **owner's** own deal → the owners themselves (any owner can act on any order); the **BDM's** self-worked deal → **Harsimran Kaur**. |
| P10 | **Aanchal Tripathi now reports to Mehakpreet Kaur as coordinator, with full coordinator rights** (all her leads, not only won orders) — same as Harsimran already has for Pawan Kumar and Ravi Kant. **Done 2026-12-21** (`employees.coordinator_id` 41 → 44, from the owner's session). |
| P11 | **A won deal is never reopened.** The order is not built to handle a lead leaving Won. (The CRM still lets an owner move a lead off Won today; if that ever happens the order simply stays as it is.) |
| P12 | **The order value follows the lead.** The final quotation often changes until the order is dispatched, so the order always shows the lead's current order value — never a copy frozen at the win. (The accountant's Won alert still names the figure at that moment.) |
| P13 | **A recorded token can be corrected by an owner only.** Not by the accountant who recorded it. |
| P14 | **The accountant sees order details only** — no lead page, no client phone numbers. |
| P15 | **The coordinator makes every visit and measurement entry** (owner, 2026-12-21). Site engineers keep no login (P8); the coordinator types what they report. |
| P16 | **Final measurement can come in several lots**, each its own entry (owner, 2026-12-21). |
| P17 | **The ~40 sites already in the visit workbook are NOT brought in** (owner, 2026-12-21); the sheet carries on for them. Only orders opened after the switch get visits (P5). |
| P18 | **A visit's "site stage found" is the CRM's site stage list** (DPC / FF Slab / SF Slab / Plaster / Flooring — `SITE_STAGE_OPTIONS`), not the sheet's own (owner, 2026-12-21). |
| P19 | **Sending dimensions to Lixil, and production, are a later step** (owner, 2026-12-21). |
| P20 | **A visit's stage found also updates the lead's site stage**; the sheet's "Finishing" is recorded as Flooring (the CRM's five stages only) (owner, 2026-12-21). Step 3. |
| P21 | **Site engineers: Priyanshu, Vishal, Sunil** — a fixed list in `site_engineers`, changed by SQL for now (owner, 2026-12-21). |
| P22 | **The coordinator works on a page of their own, "Won orders"** (`/won-orders`), not on the lead page (owner, 2026-12-21). |
| P23 | **The first visit is a date only** (no time) (owner, 2026-12-21). |
| P25 | **The whole post-sales journey lives on the lead page** in a new "After the win" section (booking amount, documents, site-visit cards, the journey); Won orders and the accountant's screen are organisers whose rows open the lead. **Reverses P22** (owner, 2026-12-21). Built in Step 3 (§6). |
| P26 | **Placement: the top of a won lead's page; its own first tab on a phone** (owner, 2026-12-21). |
| P27 | **The named BDM-deals coordinator (Harsimran) may open the lead pages of BDM won deals that have an order, read-only** — needs an RLS addition and a read-only branch in LeadDetail (owner, 2026-12-21). |
| P28 | **ONE screen, "Orders", for every role** — it carries every process after a deal is won, as a toggle across the top (the official stages are still to come; the owner's rough idea: post sales & measurement, operations, glass procurement, installation). The toggle shows only stages that are built. Each role sees the won deals it can already see (own scope) and edits only what its role may (owner, 2026-12-23). |
| P29 | **The screens built so far fold into it and are removed** once checked: the accountant's Today list, Estimation's Booked orders, the coordinator's four lists (owner, 2026-12-23). |
| P30 | **Editing from Orders opens a side panel (full screen on a phone) holding the SAME stage section the lead page shows**, so a change is the same change from either place (owner, 2026-12-23). |
| P31 | **A stage's list is one table**: a row per order with its current step and its progress so far, filters and a search box — not groups. There will be few orders per stage (barely two digits) (owner, 2026-12-23). |
| P24 | **Everyone who can open the lead sees the order's progress** (booking amount received, documents, visit) read-only — never the amount itself (owner, 2026-12-21). |

Who had no coordinator on 2026-12-21 (won deals in brackets): Aanchal
Tripathi (31, now Mehakpreet), owners Raywant (8), Vipin Beniwal (1),
Khushbu Khanna (0), BDM Raghav Dhingra (2). Every sales exec and the other two
managers already had one.

## 3. Proposed data shape (not built — for review)

* **`orders`** — one row per lead won on or after `live_from`, opened by a
  trigger on the `'won'` `stage_history` row (never app code — Won is written
  from several places). Carries: `lead_id` (unique), `won_at`, the token fields (`booking_amount`,
  `booking_mode`, `booking_note`, `booking_recorded_at`,
  `booking_recorded_by`), the two document ticks (`*_received_at`,
  `*_received_by`), and later the visit.
* **Writes through functions** (like `rfq_*`), so each step's rules live in
  the database: only the accountant (or an owner) records the token; only the
  order's coordinator (or an owner) ticks documents and sets up the visit; the
  visit refuses until P4 holds; only an owner corrects a recorded token (P13).
* **The order value is read from the lead** (`leads.order_value`), not
  stored on the order (P12).
* **Visibility**: the accountant reads orders through a function that returns
  the order details only (P14) — client name, order value, won date, owner,
  token — never the lead row itself;
  the Estimation Executive reads booked orders' leads (a widening of
  `desk_lead_ids()`); coordinators read their team's orders.
* **Notifications** — new `notifications` kinds written by triggers, delivered
  by the existing Edge Function drain (quiet hours apply).

## 4. Step 1 — Won → token → Booked orders

**Built 2026-12-21 (A–E below), screens excepted:** `Schema/migration_post_sales.sql`,
`Schema/verify_post_sales.sql`, `src/lib/orders.js` (+ test),
`src/lib/orderQueries.js`, `roles.js` / `businessConfig.js` / `App.jsx` /
`Today.jsx` ("being set up" card for the accountant), `supabaseFetch.js`
(`order_*` writes), the Edge Function's `order_won` push, and the design brief.
Owner's choices that day: the Estimation Executive gets the **same read-only
lead page as for RFQs**; Jaspreet may log in now and sees a **"being set up"**
card. Migration run and verified the same day (21/21 PASS); Edge Function deployed
the same day (version 14). Jaspreet Kaur added as employee #60 (role
accountant, Tostem) the same day. **The app code is not deployed yet — she
must not sign in to the live CRM until it is**: the old build doesn't list
`accountant` in `App.jsx`'s `EVERY_ROLE`, so `/` redirects to itself.
**First-draft screens built the same day at the owner's word** (Claude Design
will redraw them): the accountant's Today (Waiting / Booked, 3-figure strip),
the record/correct panel, the owner's `/orders`, and `/booked-orders` for the
Estimation Executive (its own page). Still to do: deploy the app code,
Jaspreet's login, the screens, then the switch.

Scope (owner, 2026-12-21): flow steps 1–4 only — the order, the accountant's
alert, the token, and the order reaching the Estimation Executive. The two
documents, the coordinator's Won alert and the visit come with the Excel
sheets. No screens: the database, the app's plumbing and a brief for Claude
Design.

What the code already does that this leans on:
* Marking Won (`LeadStageSection`) UPDATEs `leads` (stage + order value)
  first, then inserts `stage_history`. So the order is opened by an **AFTER
  UPDATE trigger on `leads`** when `current_stage` becomes `won` — the order
  value is already on the row at that moment.
* The RFQ desk's pattern: a `*_settings` row whose `live_from` is the switch,
  SECURITY DEFINER action functions as the only writers, `notifications` rows
  written by triggers and pushed by the Edge Function's assignment drain.

**A. `Schema/migration_post_sales.sql`** — run BEFORE the deploy.
1. `employees_role_check` widened with `accountant` (re-creates the 7-role
   CHECK from `migration_rfq_desk_roles.sql` + 1).
2. `post_sales_settings` (one row, `live_from` NULL = off) and
   `post_sales_is_live()`.
3. `orders`: `id`, `lead_id` UNIQUE, `won_at`, `booking_amount`,
   `booking_mode` (CHECK cash/cheque/upi/bank_transfer), `booking_note`,
   `booking_recorded_at`, `booking_recorded_by`, `booking_corrected_at`,
   `booking_corrected_by`, `is_test`. No order value column (P12). Writes only
   through the functions below; `REVOKE ALL` first.
4. Trigger `orders_from_won` on `leads`: when a **Tostem** lead moves to Won
   while the switch is on, insert its order and one `order_won` notification
   per active accountant (`app.skip_assignment_notifications` respected).
5. `order_record_booking(order_id, amount, mode, note)` — accountant or owner,
   once per order (a second call is refused with a readable message);
   `order_correct_booking(…)` — owner only (P13). Both stamp the time
   themselves (P2).
6. Reads: `accountant_orders()` — SECURITY DEFINER, accountant + owner, order
   details only (P14): order id, lead id, client name, the lead's current
   order value, won date, the lead's owner, token fields. The Estimation
   Executive gets booked orders through a widened `desk_lead_ids()` (her
   leads with a recorded token) plus an `orders` SELECT policy for booked rows.
7. `notifications_kind_check` + `order_won`; `orders` gets
   `hide_test_accounts` and an explicit `service_role` grant.

**B. `Schema/verify_post_sales.sql`** — the self-rolling-back behavioural
check, run as real test sessions like `verify_rfq_desk.sql`.

**C. App plumbing (no screens).** `roles.js`: `ROLES.ACCOUNTANT`, its
`ROLE_OPTIONS` entry (so Manage employees can give Jaspreet the role) and
`canRecordBooking` / `canCorrectBooking` / `canSeeBookedOrders` mirroring the
SQL. `src/lib/orderQueries.js` (reads + the two actions), `src/lib/orders.js`
(pure rules: is booked, the payment-mode list pinned to the SQL CHECK by a
test). `supabaseFetch.js`'s `isWriteRequest` learns `order_*`. Tostem only via
`businessConfig.js`.

**D. Edge Function**: push `order_won` ("Deal won · {client} · ₹{value} ·
{date}"). Redeploy `send-followup-reminders` (name stays wrong, see
CLAUDE.md).

**E. Design brief for Claude Design**: the accountant's screens (orders
waiting for a token, record-token form, recorded list) and the Estimation
Executive's Booked orders list — every state and the exact data each shows.

**F. Jaspreet's login** — the owner creates it in Supabase Auth, then Profile
→ Add employee with role Accountant. Step-by-step when we get there.

**Launch** = the screens built from the designs, then `UPDATE
post_sales_settings SET live_from = now();`. Until then nothing fires.

## 5. Still open

* **What the client approves** at final measurement (the measurement sheet? a
  drawing?) and **where "submitted to office" goes** (Harjot? Harpreet?) —
  the owner: "save it for later".
* **How long an order stays on Booked orders** — the owner will say later.
* **Exactly which "order details" the accountant sees** — confirm when the
  designs come back.
* `Design Sheet` already exists as a loggable activity type. Ticking the
  document is separate (P3); whether the two should be linked is a question
  for later.

## 6. Steps 2–4 — documents, visits, final measurement (proposed, not built)

**Read from the team's workbook** (`visit .xlsx`, 2026-12-21; two sheets,
~40 sites Aug–Dec 2026, ~117 measurement rows). What the sheet could not do,
and the CRM should:
* **Repeat visits were crammed into one cell** ("7-Sep / 9-Sep / 24-09"), with
  that day's remarks stacked in the same cell — so nobody can count visits or
  see what was found on which day. → **one entry per visit.**
* **The Site ID was never filled in**, so rows matched only by client name
  (repeated, misspelt) and the "days from initial visit" formula broke. → **the
  order is the key**; client, number, address, office and salesperson come
  from the lead, never retyped.
* **Dates typed as text** ("WILL UPDATE", "WITH IN THIS MONTH", #VALUE!). → a
  real date or "not known yet", nothing else; a next-visit date is a reminder.
* **Measurement in lots** ("LOT 1", "Lot-2", "washroom windows pending, rest
  done"). → P16.

**Step 2 — built 2026-12-21** (P20–P24). `Schema/migration_post_sales_step2.sql`
+ `verify_post_sales_step2.sql` (T01–T19); the app: `/won-orders`
(`WonOrders.jsx`, theme section 55; its side panel was retired in Step 3), the lead page's
"After the win" card (`LeadOrderCard.jsx`), `canHandleOrders` (roles.js), the
rules in `orders.js` (+ `ordersStep2.test.js`) and reads/actions in
`orderQueries.js`, the two alerts on Today's card (`AssignedLeadsCard`) and as
pushes (Edge Function). **⚠ Deploy the app FIRST, then run the migration**: it
takes the booking-amount columns out of the table grant, and the previous build
selects them on Booked orders. Then the verify script, then redeploy the Edge
Function. Who handles a BDM's deal is `post_sales_settings.bdm_orders_coordinator_id`
(set to Harsimran Kaur by the migration).

Proposed then:
* `orders` gains the two ticks (`joinery_details_received_at/_by`,
  `design_sheet_received_at/_by`) through an `order_tick_document()` function:
  the order's coordinator (P9) or an owner.
* The coordinator's Won alert (P7) — the coordinator is told to chase the two
  documents.
* `order_schedule_visit()` refuses until P4 holds (both ticks + token). The
  first visit names the sales exec and the site engineer; the exec is alerted
  (P7).

**Step 3 — the visit log, built 2026-12-21** (P15, P18, P20, P23, P25–P27).
`Schema/migration_post_sales_step3.sql` + `verify_post_sales_step3.sql`; the app:
"After the win" on the lead page (`LeadOrderCard.jsx`, `OrderForms.jsx`, theme
section 56), `/won-orders` as four lists whose rows open the lead,
`ordersStep3.test.js`. **Run the SQL first, then deploy, then redeploy the Edge
Function.**
* One `order_visits` row per visit, numbered; at most one planned.
* First visit: date + site engineer, the lead's owner goes too (they are
  alerted, again if it moves). Later visits: engineer only, no alert.
* Recorded: date, engineer, site stage (the CRM's five; also updates the lead's
  site), civil ready (Yes / Partly / No), points to fix, ready for final
  measurement, remarks; if not ready, the next date + engineer or "not known yet
  — client will call". A visit nobody planned can be added.
* **Not built, and not ruled on by the owner:** an "expected measurement date"
  field (the workbook has one; the handoff's column list left it out) and
  cancelling a planned visit (it can only be moved).
* **P27 is a function, not a policy:** `bdm_order_lead()` hands the named
  coordinator that one lead read-only; her lists and figures are unchanged.

**Step 4 — final measurement** (`order_measurements`, one row per lot, P16).
* Lot (1, 2, …), date measured, measured by, number of windows, total sq ft,
  glass type / spec, measurement sheet submitted (date), client approval
  (date), remarks. "Days from first visit" is worked out, not typed.
* What the approval is and where the sheet is submitted: §5.

**The coordinator's screen** — sites waiting for documents, visits due today or
overdue, sites ready to measure, measurements waiting for approval (what the
sheet's "Diljot / Harsimran daily update" did by hand).

**Writes through functions, like Step 1:** only the order's coordinator (P9)
or an owner. Tostem only. Every entry `hide_test_accounts`-scoped.

## 7. The one Orders screen (P28–P31) — step 1 built and verified 2026-12-23

**Approach in four rules.** (1) One order per won deal; each stage (post-sales &
measurement, operations, glass, installation) is a section of that order with
its own steps, built one stage at a time. (2) One stage component, used on the
Orders screen's side panel AND on the lead page — never two copies. (3) The
database decides who sees and edits what; the screens mirror it. (4) The toggle
lists only stages that exist.

**What exists today that this replaces.** Three different read paths for
orders: `accountant_orders()` (accountant + owner), `coordinator_orders()`
(owner + coordinator), and the `orders` table through RLS (exec, manager, BDM,
owner, coordinator via the leads they can read; the Estimation Executive only
booked orders). Three screens read them (`OrdersBoard`, `OrderStages`,
`BookedOrders`). One screen needs **one read function, role-scoped in the
database, one row shape**, with the booking amount and any client phone number
returned only to the roles allowed them (accountant: details only, never a
phone number or the lead — P14).

**Build order (each step checked before the next).**
1. **Foundation.** `orders_board()` + its verify script (impersonating every
   role, incl. the accountant and Production Executive); the `/orders` screen
   shell: the toggle (one stage built — Post-sales & measurement), the table
   (current step, progress, filters, search), the side panel with the shared
   section; the Orders link for every role. Old screens stay until step 2.
2. **Check every role at both widths, then remove the old screens.**
3. **Find the gaps** with a simulated deal (needs a test accountant login).
4. **The next stage**, once the owner gives its official steps.

**Status, 2026-12-23 — step 1 done.** `migration_orders_board.sql` run and
`verify_orders_board.sql` 12/12 PASS (every role's board equals the orders
table's own RLS; the accountant sees no mobile, documents or visits; the
test accountant sees test deals only). Screen built (`OrdersScreen`,
`OrdersSidePanel`, shared `BookingBlock`, `LeadOrderCard` also used by the lead
page, which now reads the same `orders_board()` row). Driven in the browser as
accountant (recorded a token), coordinator (set the first visit), exec, manager,
BDM (empty), estimation, owner, production (bounced) — phone and desktop.
**Not yet done:** step 2's removal of the old screens (`OrdersBoard`,
`OrderStages`, `BookedOrders`, `/booked-orders`, the accountant's Today list);
the Estimation Executive still has a "Booked orders" tab beside Orders.
Simulation rows (lead 2074, order 17) are still in the live DB, test-flagged.


## 2026-12-23 — changes after the first full walk-through

- **Booking = a yes.** The accountant is asked "Did you receive the booking amount?" Yes saves (her name, the CRM's date and time); No saves nothing. No amount, mode or note is kept or shown anywhere. Only an owner can undo a Yes, and only before any visit is planned. (Supersedes P2 and P13.)
- **Next visit optional**, "not known yet — the client will call" removed.
- **A planned visit can be cancelled** by the order's coordinator or an owner.
- The exec's alert names the visit day; the accountant's "deal won" alert shows on her Today.
- SQL: `Schema/migration_orders_simplify.sql` + `Schema/verify_orders_simplify.sql`.
- **Old screens removed (2026-12-23).** The accountant's Today list, the order panel it used, the Estimation Executive's Booked orders page and tab, and the earlier Won-orders organiser are gone; `/booked-orders` and `/won-orders` redirect to `/orders`. The accountant's Today is a greeting, her alerts and an Orders tile. The database functions `accountant_orders()` and `coordinator_orders()` stay in place, unused.

## 2026-12-23 — Step 4, the final measurement (built, SQL not yet run)

Owner's ruling: **no lots, no client approval, no "submitted to" step** — a single entry per order, like a site visit with more to say. Fields: date measured, measured by (a site engineer), number of windows, "needs frost glass?" yes/no, "needs an exhaust cut?" yes/no, remarks (the only optional one). "Days from the first visit" is worked out on screen. No square footage, no submitted or approval dates. The order's coordinator or an owner records it, once, only after a visit found the site ready and nothing is still planned; everyone who can read the visits reads it (not the accountant). Nothing can edit it after it is saved (as with a recorded visit). SQL: `Schema/migration_final_measurement.sql` + `Schema/verify_final_measurement.sql`. The Orders table gains a "Measured" step.

## 2026-12-24 — Step 5, the production docket (live; SQL verified 29/29)

Owner's ruling: once the final measurement is saved, the **Production Executive** is told ("the final measurement for this client is in") and makes the **production docket**. The deal stays on her **Docket required** screen until she submits one form; the **Estimation Executive** is then told the docket is made.

- **The form:** shipping **TTC or Quick Ship**; **colours** — one or more from a fixed list (`docket_colours`: AUTUMN BROWN, DUSK GREY, NATURAL WHITE, SHINE GREY; changed by SQL, no code); **total windows** (starts from the measured number, she can change it, what she saves is kept); **MS used** yes/no; **submerge windows** (0 or more, not above the total); and a tick "I have made the production docket". One docket per order.
- **Her screen** (`/dockets`, "Docket required", her one tab after Today): **the waiting list only** — order details and what the measurement found (windows, frost glass, exhaust cut, remarks). No phone, no lead page, no money. A made docket leaves her list.
- **The Orders screen gets a "Production" tab** (after "Post-sales & measurement"): every order whose final measurement is in, waiting or made, with the docket's one-line summary; the side panel shows the full docket. Hidden from the accountant. She does not need the Orders screen.
- **Corrections:** the Production Executive and the owner can correct a saved docket (who and when kept). She has no list of made dockets on her own screen, so the owner corrects from the Orders → Production panel; a small "made dockets" list for her is an easy add if wanted.
- **The owner can also make a docket** (database parity with the RFQ desk's review rights), from the Orders panel.
- **Alerts:** `order_measured` → every active Production Executive when the measurement is saved (a trigger on `order_measurements`, so `order_record_measurement()` is untouched); `order_docket_made` → every active Estimation Executive when the docket is made (a trigger on `order_dockets`; a correction sends none). Making the docket marks her own `order_measured` alert seen. Pushes need the Edge Function redeployed.
- **SQL:** `Schema/migration_production_docket.sql` + `Schema/verify_production_docket.sql` (run the migration BEFORE the deploy; the new build selects the new `docket` column of `orders_board()`). The four colours are seeded by the migration itself.

