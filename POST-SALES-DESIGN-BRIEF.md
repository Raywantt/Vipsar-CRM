# Design brief — Post-sales Step 1: Won → booking amount → Booked orders

For Claude Design. VIPSAR CRM (a window and door dealership; product line
Tostem). Draw **phone (375px) and desktop (≥1024px)** for every screen below,
in the approved **Brand v2** look: warm charcoal `#1d1c1a`, stone `#f5f2ec`,
Architect Blue `#2a4a9e` (tint `#e6ebf6`), Figtree, 12px corners on cards and
buttons, 8px on tags, soft shadows instead of outlines, and a dark mode. It
should look like the existing Estimation Executive Today and RFQ desk screens:
white cards on stone, one list per card, two-line rows.

Most people use the CRM on a phone, often with weak signal.

## What happens (the process these screens serve)

1. A salesperson marks a deal **Won**. The CRM opens an **order** for it by
   itself.
2. **Jaspreet Kaur, the accountant** (a new role), gets a phone alert:
   *"Deal won — booking amount to record · {client} · ₹{order value} · won
   {date}"*.
3. The salesperson hands her the client's **booking amount (token)**. She
   records it: the **amount**, **how it was paid** (Cash / Cheque / UPI / Bank
   transfer) and an optional **note**. **The CRM stamps the date and time
   itself**; she never types a date.
4. The order is then **booked**, and appears on the **Estimation Executive's**
   (Harpreet Kaur) new **Booked orders** list. From there she can open the
   lead page (the read-only one she already has for RFQs).

## Rules the screens must respect

- **The accountant sees order details only.** No lead page, no client phone
  numbers, no notes from the lead, no link into a lead. What she may see:
  client name, order value, the date it was won (and how long ago), the
  salesperson who owns the deal, the office (Ludhiana / Amritsar /
  Jalandhar / Patiala / Others), and the token once recorded.
- **One booking amount per order.** Once it's recorded, **only an owner can
  correct it**; she can't edit her own entry. Her screen should make that
  clear after she saves.
- **The order value always shows the deal's current figure.** It can change
  after the token, until dispatch. Don't label it as fixed.
- **The date and time of a token are never typed.**
- **An owner can do everything the accountant does** (cover for her when
  she's on leave) **and correct a recorded token**.

## Screens to draw

### 1. Accountant — Today (her landing page)

Two lists, from one read:

- **Waiting for booking amount**: every won order with no token yet,
  **longest waiting first** (the one to chase). Count in the card head.
  Each row: client name · order value · "won 21 Dec · 3 days ago" ·
  salesperson · office. A row opens the Record form (screen 2).
- **Booked**: orders whose token is in, **latest recorded first**. Each row:
  client name · token amount · payment mode · "recorded 21 Dec, 4:12 pm" ·
  salesperson. A row opens the order (screen 3). The list can grow long, so
  it needs a "show more", or a way to see this month's.

Phone: like the Estimation Today, a two-way switch with counts ("Waiting ·
4 / Booked · 31") showing one list at a time. Desktop: the two lists side by
side, or stacked; your call.

States to draw: both lists empty ("No won deals waiting"); waiting empty but
booked has rows; loading; refreshing a saved copy ("Updating…", as on other
screens); couldn't load (with Try again); offline.

**Questions for the board to answer** (offer options):
- Does she need a small summary strip (for example "Waiting 4 · Booked this
  month 12 · ₹3.4 L received this month")?
- Is a search box needed on Booked (by client name)?

### 2. Record booking amount (form)

Opens from a waiting row. Phone: full-screen sheet, Save pinned at the bottom.
Desktop: a side panel, as the CRM's other detail panels.

- At the top, the order's facts (read-only): client, order value, won date,
  salesperson, office.
- **Amount** (₹, required). On a phone this is the CRM's own number keypad.
  Accepts "25,000" or "₹25000".
- **How it was paid** (required): four choices, Cash / Cheque / UPI / Bank
  transfer, as tappable buttons.
- **Note** (optional): one short box, for example a cheque number or
  "paid at the showroom".
- **Save**, greyed until amount and mode are filled. The button should read
  "Record ₹25,000".
- Under Save, a quiet line: *"The date and time are recorded automatically.
  Only an owner can change it after you save."*

States to draw:
- **Error messages** (exact wording, from the database): "Enter the booking
  amount (more than ₹0)." · "Pick how it was paid: cash, cheque, UPI or bank
  transfer." · "The booking amount for this order is already recorded. Only
  an owner can correct it." (someone else saved it first) · "Couldn't reach
  the server. Check your connection and try again."
- **Saving…**
- **Saved**: a confirmation with the stamped date and time, then the order
  moves from Waiting to Booked.

### 3. Order detail (accountant and owner)

Opens from a Booked row. Read-only facts: client, order value (current),
won date, salesperson, office, and the token: amount, mode, note, "recorded
by Jaspreet Kaur on 21 Dec, 4:12 pm". If an owner corrected it: "corrected by
{owner} on {date}".

**Owner only**: a **Correct** action that opens the same form as screen 2,
pre-filled, with a Save that reads "Save correction". Draw the owner's view
and the accountant's view (no Correct; the note "Only an owner can change
this.").

### 4. Estimation Executive — Booked orders

A new list for Harpreet Kaur: every booked order, **latest booked first**.
Each row: client name · order value · "booked 21 Dec" (when the token was
recorded) · salesperson · office. A row opens the lead page she already has
(read-only).

States: empty ("No booked orders yet"), loading, couldn't load, offline.

**Question for the board**: where does it live? Her Today today has two
lists (Waiting for estimation | With Lixil) behind a phone switch. Options:
(a) a third list/tab on that Today, or (b) its own page with a link in her
side rail and phone bar. Draw the one you recommend, or both.

### 5. The owner's way in

The owner needs to reach screens 1–3 (to cover for the accountant and to
correct a token). Propose where: for example a link in the desktop side rail
plus a tile on the phone Dashboard, like the owner's RFQ Desk.

## Not in this step (don't draw)

- The two documents the coordinator ticks (Planned Joinery Details, Design
  Sheet) and the initial site visit. These come next, once the Excel sheets
  they replace are shared.
- Anything the Estimation Executive *does* with a booked order: view only for
  now.
- Instalments after the token.
- Any change to the lead page for salespeople.
