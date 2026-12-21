# POST-SALES.md — after a deal is won (Tostem only)

Status: **Step 1 built without screens, 2026-12-21** (§4) — the migration is
run and verified live (`verify_post_sales.sql`, 21/21 PASS), switch OFF; the screens wait for Claude Design
(`POST-SALES-DESIGN-BRIEF.md`). Started 2026-12-21. The owner explains the
process step by step; this file collects the rulings. **The UI/UX is the
owner's, through Claude Design — don't build screens or styling from this
file until the designs come back.** What can be built ahead of the designs is
the database (tables, rules, triggers, notifications) and the pure rules in
`src/lib/`.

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
7. **Visit details** — the coordinator fills in what the team keeps in Excel
   today. **Waiting on the owner's sheets** (§4).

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

* **The Excel sheets** for the visit details — the owner will share them.
* **How long an order stays on Booked orders** — the owner will say later.
* **Exactly which "order details" the accountant sees** — §3 proposes client
  name, order value, won date, the lead's owner and the token; confirm with
  the owner when the designs come back.
* `Design Sheet` already exists as a loggable activity type. Ticking the
  document is separate (P3); whether the two should be linked is a question
  for later.
