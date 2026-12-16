import { stageChipClass, TONE_BAD_INK, TONE_INK, TONE_OLIVE } from './statusColors'
import { stageLabel } from './leadStageOptions'
import { formatCurrencyCompact } from './format'
import { getInitials } from './initials'
import { dealValueFor } from './pipelineValue'
import { todayISO } from './followupDates'
import { daysSince } from './dateMath'
import { leadDisplayName } from './leadName'
import { rfqBackWithExec } from './rfqDesk'
import { officeAware } from './officeScope'
import { CONFIG } from './businessConfig'

const CLOSED_STAGES = ['won', 'lost']

// How many days of inaction before a lead lands in each bucket. Named here
// so they're easy to retune without hunting through the compute logic below.
//
// STALE_DAYS and ATTENTION_DAYS are two different questions, settled with the
// owner 2026-08-10 — they used to be one constant doing both jobs, which is
// why a lead went into the Needs Attention queue on the same day it first got
// called stale:
//
//   STALE_DAYS (7)     — when a lead starts *reading* as neglected. Drives
//                        labels and colour only: LeadsListCard's "Nd silent",
//                        Lead Profile's health pill.
//   ATTENTION_DAYS (14) — when a lead actually *enters the queue*. Drives the
//                        Needs Attention bucket, and therefore the KPI row's
//                        "Stale leads" tile, Today's work queue, My Team's
//                        "Needs attn." count and EmployeeProfile's stale stat,
//                        all of which read computeAttentionBuckets.
//
// A week without contact is worth showing on the lead; it isn't yet worth
// putting on someone's to-do list. Raising the queue threshold to 14 is a
// deliberate reduction in what Needs Attention reports — the counts on every
// surface listed above drop accordingly, and that is the intended effect, not
// a regression. Phase 8's coordinator red flags use ATTENTION_DAYS too, which
// is what retired the separate 10-day figure that spec asked for.
export const STALE_DAYS = 7
export const ATTENTION_DAYS = 14
export const SILENT_QUOTE_DAYS = 5
// A lead with NO desk RFQ (its RFQ was handled in Excel, before the desk) is
// still judged by the rule from before the desk: RFQ raised this many days
// ago and no quote sent.
export const PENDING_RFQ_DAYS = 3
// A lead WITH a desk RFQ lands in the same item, "RFQs back with the exec",
// once its newest one has been the exec's to act on for this many days — sent
// back and nothing re-logged, or Lixil's quote in and not sent to the client
// (owner's ruling, RFQ-DESK.md Step 6). Waiting on the desk or on Lixil is no
// longer the exec's delay, so it never counts. The RPC's p_rfq_back_days
// default (Schema/migration_rfq_desk_reporting.sql) must match.
export const RFQ_BACK_DAYS = 2

// ---------------------------------------------------------------------------
// The date the legacy sheets were imported. For AN IMPORTED LEAD ONLY (see
// isImportedLead below — this is scoped by provenance, not applied globally),
// nothing dated before it counts as evidence of neglect.
//
// Set 2026-09-03, at the owner's direction, to reset every queue to a blank
// slate after the three legacy imports (431 leads) landed.
//
// THE PROBLEM IT SOLVES. Below, a lead with no logged activity falls back to
// `created_at` as its last-touch proxy. That was harmless while every lead
// was created here. It stopped being harmless once 431 leads arrived from
// sheets carrying real dates back to 2023: the fallback then answers "when
// did our records start?" and reports it as "when was this last touched?".
// Those are different questions, and 306 of those leads have no activity
// history at all — not because nobody worked them, but because the work
// predates this CRM. A blank record is not evidence of neglect.
//
// Measured live 2026-09-03, once created_at was backfilled to the real legacy
// dates (Schema/migration_backfill_legacy_created_at.sql): Needs Attention
// would have gone 165 -> 396 rows overnight, 334 of them stale. Not a queue
// anyone works; a queue people learn to ignore.
//
// WHAT THE RULE IS. One sentence: **on an imported lead, a signal dated
// before HISTORY_STARTS_AT is treated as though it arrived on
// HISTORY_STARTS_AT.** An app-created lead is never touched. Every bucket's own
// threshold then does its normal job from that floor, so all five clear today
// and refill on their own schedule as the floor ages:
//
//     pending RFQ    PENDING_RFQ_DAYS (3)   -> from ~5 Sept
//     silent quotes  SILENT_QUOTE_DAYS (5)  -> from ~7 Sept
//     stale          ATTENTION_DAYS (14)    -> from ~16 Sept
//     slipped / overdue follow-ups          -> see inheritedGraceIsOver()
//
// WHY A CLAMP AND NOT A DELETE. The owner asked to "remove all leads from
// needs attention and start again". Nothing is removed, because there is
// nothing to remove — these buckets are derived on every render, not stored.
// Suppressing the legacy leads permanently, or stamping a fake touch onto
// them, would both have thrown away real signal: 33 quotes genuinely sent
// with no reply since, and 21 RFQs genuinely raised with no quote, are among
// the most actionable leads in the system and could not have been
// reconstructed. Clamping gives the same empty screen today and hands every
// one of them back within days, with its true age intact.
//
// NOTE the ages below are NOT clamped for display — only the threshold test
// is. A lead silent since 2023 still reports "847d silent" when it surfaces
// on 16 Sept; it simply could not surface before then. Clamping the displayed
// age too would have made a two-year-cold lead read as a fortnight old, which
// is the same kind of lie the fallback was already telling.
//
// THIS SELF-EXPIRES. Once every lead has real history recorded here, the
// floor is older than everything and the clamp stops doing anything at all.
// It is safe to leave in place; deleting it later restores the flood.
export const HISTORY_STARTS_AT = '2026-09-02'

const HISTORY_FLOOR_MS = new Date(`${HISTORY_STARTS_AT}T00:00:00`).getTime()

// ---------------------------------------------------------------------------
// THE CLAMP APPLIES ONLY TO IMPORTED LEADS. This is load-bearing and was a
// real bug in the first cut of this rule, caught live before it shipped.
//
// 2026-09-02 is when the legacy sheets were IMPORTED — it is not when this
// CRM started. The app's own 292 leads have genuine history stretching back
// well before it. Applying the floor globally therefore suppressed a real
// signal: lead #320 (MADANLAL LAKHANI, Vishal Kumar) is an app-created lead
// whose follow-up was set for 22 Aug and had genuinely gone overdue, and the
// global floor hid it for a fortnight purely because its date fell before the
// import. That is the precise failure the whole clamp exists to avoid, so it
// is now scoped by provenance rather than by date alone.
//
// `external_reference_id` is the only honest marker of provenance we have:
// Schema/import_{vipul,harish,manohar}_legacy.sql stamp every imported row
// 'legacy-<sheet row>', and nothing in the app ever writes it. It is selected
// by fetchLeadsForBreakdown for this. A lead reaching here without the field
// is treated as app-created — the safe default, since it means "show it".
export function isImportedLead(lead) {
  return typeof lead?.external_reference_id === 'string' && lead.external_reference_id.startsWith('legacy-')
}

// The later of `dateLike` and the history floor, in ms. Null in, null out —
// callers already treat an unknown date as "don't judge this lead".
function notBefore(dateLike) {
  if (!dateLike) return null
  const t = new Date(dateLike).getTime()
  if (Number.isNaN(t)) return null
  return t < HISTORY_FLOOR_MS ? HISTORY_FLOOR_MS : t
}

// Age in days used ONLY to decide whether a lead crosses a threshold. Pair it
// with a real, unclamped `daysSince(...)` for anything shown on screen.
// An app-created lead is never clamped — its own dates are the truth.
export function queueAge(dateLike, imported) {
  if (!imported) return daysSince(dateLike)
  const t = notBefore(dateLike)
  return t == null ? null : daysSince(t)
}

// `slipped` and `followupsOverdue` have no day threshold — they fire the
// moment a promised date is in the past — so the clamp above cannot clear
// them (a date re-floored to yesterday is still "before today"). An inherited
// promise instead gets one standard ATTENTION_DAYS runway to be re-confirmed
// before it counts against anyone. Dates set inside this CRM are unaffected
// and still fire immediately, which is the behaviour reps already expect.
function inheritedGraceIsOver() {
  const floorAge = daysSince(HISTORY_FLOOR_MS)
  return floorAge != null && floorAge >= ATTENTION_DAYS
}

function inheritedDatePasses(dateStr, imported) {
  if (!imported) return true
  return dateStr >= HISTORY_STARTS_AT || inheritedGraceIsOver()
}

// The staleness age every *label* surface should gate on — All Leads'
// "Nd silent", EmployeeProfile's touchColor, Lead Profile's health pill.
// They must use the same floor as the queue: a screen shouting "847d silent"
// in red while Needs Attention reports nothing to do is the exact
// contradiction the STALE_DAYS/ATTENTION_DAYS split was made to end.
// `lead` is needed for provenance — see isImportedLead. Callers that hold a
// lead object should pass it; passing nothing means "app-created", i.e. no
// clamp, which is the behaviour every screen had before this rule existed.
export function staleGateDays(lastActivityAt, createdAt, lead = null) {
  // A lead paused on hold is deliberately not being worked right now — no
  // length of pause should read as neglect on any of these surfaces. -1 (a
  // real number, not null) reads as "not stale" against every threshold
  // below without falling into the "unknown date" fallback callers already
  // have for a genuine null.
  if (lead?.current_stage === 'on_hold') return -1
  // Same for a lead with a follow-up still ahead of it — see
  // hasFollowUpLinedUp. Without this the label would call it "Nd silent"
  // while the Stale tile and Needs Attention count it as handled.
  if (hasFollowUpLinedUp(lead)) return -1
  return queueAge(lastActivityAt ?? createdAt ?? null, isImportedLead(lead))
}

// A lead with a follow-up lined up is not stale (owner's ruling, 2026-12-09):
// somebody has already put a date on the next touch, so a quiet stretch is a
// plan rather than neglect. "Lined up" = an open reminder due TODAY or later.
// An overdue one does NOT exempt the lead — a reminder nobody acted on is the
// neglect Needs Attention exists to catch (it also has its own row there).
//
// next_followup_date is trigger-derived from the lead's OPEN follow_ups (the
// earliest one), so this is a free read, not a query. A lead with one overdue
// and one future reminder carries the overdue date and so is not exempt.
// DATE column, so compared as a calendar string against todayISO(), never
// against an instant — see computeAttentionBuckets' note.
//
// Applies to the stale rule only (Needs Attention's 14d row, the Stale leads
// tile and popup, the "Nd silent" labels, the health pill). Silent quotes,
// overdue follow-ups, slipped close dates and RFQs back are different
// questions and are untouched. The SQL twin is f_stale / f_stale_7d in
// leads_needing_attention() (migration_stale_skips_followup_lined_up.sql).
export function hasFollowUpLinedUp(lead, today = todayISO()) {
  const d = lead?.next_followup_date
  return typeof d === 'string' && d !== '' && d >= today
}

function isOpen(lead) {
  return !CLOSED_STAGES.includes(lead.current_stage ?? 'calling')
}

// The later of two dates, null-safe — used to fold a stage change into
// "when was this lead last touched" alongside its last logged activity.
// Neither in => null; one missing => the other; both present => the later.
function laterOf(a, b) {
  const ta = a ? new Date(a).getTime() : NaN
  const tb = b ? new Date(b).getTime() : NaN
  if (Number.isNaN(ta) && Number.isNaN(tb)) return null
  if (Number.isNaN(ta)) return b
  if (Number.isNaN(tb)) return a
  return ta >= tb ? a : b
}

// Reduces raw stage_history rows (lead_id, changed_at) to one row per lead —
// its most recent stage change of any kind, regardless of what it was to or
// from. Shared by every screen that derives Needs Attention's stale bucket
// client-side (fetchStageHistoryForFunnel already fetches this data for the
// Sales funnel card), so "what counts as a touch" can't drift between them
// the way STALE_DAYS/ATTENTION_DAYS almost did — see computeAttentionBuckets'
// own note on why a stage change counts as a touch at all.
export function buildLastStageChangeByLead(stageHistoryRows) {
  const map = new Map()
  ;(stageHistoryRows ?? []).forEach((row) => {
    const existing = map.get(row.lead_id)
    if (!existing || new Date(row.changed_at) > new Date(existing)) {
      map.set(row.lead_id, row.changed_at)
    }
  })
  return map
}

// The stale bucket's "since touch" reference. A stage change is as real a
// touch as a logged activity — LeadDetail's own health pill has always
// worked this way (its `lastActivityAt` already folds every stage_history
// row into the same "most recent" calc as its activities) — so the lead
// that pauses on hold and later resumes gets a fresh reference date from
// the very stage_history row that moved it off hold, rather than picking
// the staleness clock back up from wherever it stopped before the pause.
// Shared by the client-side and RPC-backed paths so both display the exact
// same age and description for a stale row — see CLAUDE.md's Needs
// Attention entry on why the two must never drift.
//
// THE DAY A LEAD ENTERED THE CRM COUNTS AS A TOUCH TOO (owner's ruling,
// 2026-09-21). For an app-created lead that changes nothing — nothing about a
// lead can predate its own creation. It matters for a sheet imported AFTER
// HISTORY_STARTS_AT: Pawan's Ludhiana import landed on 18 Sep carrying stage
// history back-dated to 2025, and without this its 46 untouched leads read as
// "14+ days silent" three days after they first appeared — the client-side
// path said 455 stale while leads_needing_attention() (which has always taken
// GREATEST(activity, stage change, created_at)) said 409. Both now agree: a
// lead nobody could have worked before it existed here isn't neglected yet.
function staleSinceTouch(lastActivityAt, lastStageChangeAt, createdAt) {
  return laterOf(laterOf(lastActivityAt, lastStageChangeAt), createdAt)
}

function staleDescription(lastActivityAt, lastStageChangeAt, touchAge, createdAt = null) {
  const touch = staleSinceTouch(lastActivityAt, lastStageChangeAt, createdAt)
  // An activity at the same moment as a stage change reads as the activity,
  // as it always has — the stage change only wins when it is strictly later.
  if (lastActivityAt && touch === lastActivityAt) return `Last activity ${touchAge}d ago`
  if (lastStageChangeAt && touch === lastStageChangeAt) return `Stage changed ${touchAge}d ago`
  return `No activity since created, ${touchAge}d ago`
}

function leadValue(lead) {
  return dealValueFor(lead)
}

// How a lead is named is one rule for the whole app now — see
// src/lib/leadName.js. This used to rank the nickname above the address and
// print '(no party)' for a lead that had a real address on file.
function partyLabel(lead) {
  return leadDisplayName(lead)
}

// Shared row shape every bucket below produces — matches what
// DrilldownPanel's `ageing` kind (and NeedsAttentionCard's compact list)
// render, so there's exactly one place that decides what an "attention row"
// looks like.
function toRow(lead, age, lastDescription) {
  return {
    leadId: lead.id,
    party: partyLabel(lead),
    stage: stageLabel(lead.current_stage ?? 'calling'),
    chipClass: stageChipClass(lead.current_stage ?? 'calling'),
    last: lastDescription,
    age,
    value: leadValue(lead),
    ownerId: lead.owner_employee_id ?? null,
    owner: lead.employees?.name ?? 'Unassigned',
    // Rule 1.2 — next_followup_date is trigger-derived from this lead's OPEN
    // follow_ups, so "has one" is a free read, not a new query. Lets a bulk
    // queue action (buildAgeingPanel's ageRows below) skip a lead that
    // already carries a live reminder instead of stacking a second one.
    hasOpenFollowUp: lead.next_followup_date != null,
    // For BdmChip (src/components/BdmChip.jsx) — which BDM brought this
    // lead in, if any. null on the RPC path until
    // migration_needs_attention_bdm_chip.sql has been run.
    bdmEmployeeId: lead.bdm_employee_id ?? null,
  }
}

function sortByAgeDesc(rows) {
  return [...rows].sort((a, b) => (b.age ?? 0) - (a.age ?? 0))
}

// "RFQs back with the exec" — one row's description, shared by both paths.
// `kind` is rfqBackWithExec's ('sent_back' / 'quote_in'), or null for a lead
// judged by the rule from before the desk.
function rfqBackDescription(kind, age) {
  if (kind === 'sent_back') return `Sent back ${age}d ago, not re-logged`
  if (kind === 'quote_in') return `Quote in ${age}d ago, not sent to client`
  return `RFQ raised ${age}d ago, no quote yet`
}

// Every field below is a straight read/derivation from `leads` columns
// already on `breakdownLeads` (see fetchLeadsForBreakdown) plus
// `lastActivityByLead` (see fetchLastActivityPerLead) — no inferred/narrative
// content, just the filters the CRM already tracks made visible in one place.
//
// `latestDeskRfqByLead` (rfqDesk.js's latestDeskRfqByLead over
// fetchDeskRfqsForAttention) decides "RFQs back with the exec" for a lead with
// a desk RFQ. Every caller passes it: left out, every lead would be judged by
// the rule from before the desk, and the item would disagree with the RPC.
export function computeAttentionBuckets(breakdownLeads, lastActivityByLead, lastStageChangeByLead = new Map(), latestDeskRfqByLead = new Map()) {
  const openLeads = breakdownLeads.filter(isOpen)
  // Today as a plain local YYYY-MM-DD, NOT an instant.
  //
  // next_followup_date and estimated_close_date are DATE columns, and the
  // question they answer is "is this date before today" — a calendar question,
  // not a moment-in-time one. The previous code asked
  // `new Date(lead.next_followup_date).getTime() < Date.now()`, which parses a
  // date-only string as UTC midnight (05:30 IST) and compares it to a real
  // instant. From 05:30 IST onwards that made a follow-up due TODAY test as
  // overdue — so roughly eighteen hours of every working day, the queue told a
  // rep that work due right now was already late. Comparing YYYY-MM-DD strings
  // is chronological, timezone-correct, and cannot drift with the clock.
  // (Phase 9 finding F-P7-1.)
  const today = todayISO()

  const stale = []
  const silentQuotes = []
  const followupsOverdue = []
  const slipped = []
  const pendingRfq = []

  openLeads.forEach((lead) => {
    // Each bucket below gates on a floored age (queueAge) but reports the
    // real one — see HISTORY_STARTS_AT for why the two differ.
    const imported = isImportedLead(lead)
    const lastActivityAt = lastActivityByLead.get(lead.id) ?? null
    const lastStageChangeAt = lastStageChangeByLead.get(lead.id) ?? null

    // Stale bucket only: a lead currently on hold is deliberately paused, so
    // no length of pause is "neglect" — it's excluded outright, however many
    // months it's been held, rather than given a floored/reset age the way
    // an imported lead's pre-history is. The moment it resumes (any stage
    // change away from on_hold — see staleSinceTouch above), it re-enters
    // this bucket's normal ATTENTION_DAYS clock starting from that day, not
    // from wherever the clock stood before the pause.
    // A lead with a follow-up lined up is excluded the same way — hasFollowUpLinedUp.
    if (lead.current_stage !== 'on_hold' && !hasFollowUpLinedUp(lead, today)) {
      const sinceTouch = staleSinceTouch(lastActivityAt, lastStageChangeAt, lead.created_at)
      const touchAge = daysSince(sinceTouch)
      const touchGate = queueAge(sinceTouch, imported)
      if (touchGate != null && touchGate >= ATTENTION_DAYS) {
        stale.push(toRow(lead, touchAge, staleDescription(lastActivityAt, lastStageChangeAt, touchAge, lead.created_at)))
      }
    }

    if (lead.quote_sent && lead.quote_sent_at) {
      const quoteAge = daysSince(lead.quote_sent_at)
      const quoteGate = queueAge(lead.quote_sent_at, imported)
      const touchedSinceQuote = lastActivityAt && new Date(lastActivityAt) > new Date(lead.quote_sent_at)
      if (quoteGate != null && quoteGate >= SILENT_QUOTE_DAYS && !touchedSinceQuote) {
        silentQuotes.push(toRow(lead, quoteAge, `Quote sent ${quoteAge}d ago, nothing since`))
      }
    }

    if (lead.next_followup_date && lead.next_followup_date < today && inheritedDatePasses(lead.next_followup_date, imported)) {
      const overdueAge = daysSince(lead.next_followup_date)
      followupsOverdue.push(toRow(lead, overdueAge, `Follow-up was due ${overdueAge}d ago`))
    }

    // Same calendar comparison as above. This one was latent rather than
    // visible — the defect is identical, there simply happened to be no lead
    // whose estimated close date was today when it was found.
    if (lead.estimated_close_date && lead.estimated_close_date < today && inheritedDatePasses(lead.estimated_close_date, imported)) {
      const slipAge = daysSince(lead.estimated_close_date)
      slipped.push(toRow(lead, slipAge, `Est. close was ${slipAge}d ago`))
    }

    const deskRfq = latestDeskRfqByLead.get(lead.id)
    if (deskRfq) {
      // The desk's newest RFQ decides; no import clamp — every desk date is
      // newer than the floor.
      const back = rfqBackWithExec(deskRfq, lead)
      const backAge = back ? daysSince(back.at) : null
      if (backAge != null && backAge >= RFQ_BACK_DAYS) {
        pendingRfq.push(toRow(lead, backAge, rfqBackDescription(back.kind, backAge)))
      }
    } else if (lead.rfq_raised && !lead.quote_sent && lead.rfq_raised_at) {
      const rfqAge = daysSince(lead.rfq_raised_at)
      const rfqGate = queueAge(lead.rfq_raised_at, imported)
      if (rfqGate != null && rfqGate >= PENDING_RFQ_DAYS) {
        pendingRfq.push(toRow(lead, rfqAge, rfqBackDescription(null, rfqAge)))
      }
    }
  })

  return assembleBuckets({ stale, silentQuotes, followupsOverdue, slipped, pendingRfq })
}

// ---------------------------------------------------------------------------
// The standalone "Stale Leads" tile (RightNowStrip) — gated on STALE_DAYS
// (7), not ATTENTION_DAYS (14). This is a DIFFERENT question from the
// 'stale' bucket inside computeAttentionBuckets() above: that one answers
// "has this crossed the threshold for entering the Needs Attention queue?"
// and is deliberately the later, more conservative number. This answers
// "how many leads have gone quiet at all?" — the earlier threshold, per the
// STALE_DAYS/ATTENTION_DAYS split's own original intent (see the constants'
// header comment above).
//
// Before 2026-09-08 RightNowStrip's "Stale Leads" tile reused
// computeAttentionBuckets()'s 'stale' bucket directly, so it silently showed
// the ATTENTION_DAYS(14) count under a "Stale" label — which is why it always
// read identical to Needs Attention's own stale row. Reported as confusing
// (a lead reading as neglected at 7 days was never reflected anywhere as its
// own number) and split out into this dedicated STALE_DAYS(7) computation.
//
// Same on_hold exclusion and stage-change-counts-as-a-touch rule as the
// ATTENTION_DAYS bucket — a paused lead shouldn't read as neglected under
// either threshold, so this reuses the exact same staleSinceTouch() gate,
// just compared against STALE_DAYS instead of ATTENTION_DAYS.
function buildStale7BucketShape(rows) {
  const totalValue = rows.reduce((s, r) => s + r.value, 0)
  return {
    key: 'stale_7d',
    title: `No activity in ${STALE_DAYS}+ days`,
    sub: `${formatCurrencyCompact(totalValue)} at risk`,
    count: rows.length,
    color: '#b4232a',
    note: `A lead lands here once it reaches ${STALE_DAYS}+ days without activity — earlier than the ${ATTENTION_DAYS}+ day Needs Attention queue.`,
    listTitle: 'Oldest first',
    listHint: 'no recent activity',
    rows,
  }
}

// Client-side path — mirrors the 'stale' branch inside computeAttentionBuckets
// exactly, just gated at STALE_DAYS. Kept as a separate pass over openLeads
// rather than folded into that function's own loop, since this bucket isn't
// one of the five Needs Attention renders (the `.vip-dd-attn-grid` CSS is
// fixed at `repeat(5, 1fr)` on the assumption assembleBuckets always produces
// exactly five — see CLAUDE.md's Design system section) and has exactly one
// consumer, RightNowStrip's "Stale Leads" tile.
export function computeStale7Bucket(breakdownLeads, lastActivityByLead, lastStageChangeByLead = new Map()) {
  const openLeads = breakdownLeads.filter(isOpen)
  const rows = []
  const today = todayISO()
  openLeads.forEach((lead) => {
    if (lead.current_stage === 'on_hold') return
    if (hasFollowUpLinedUp(lead, today)) return
    const imported = isImportedLead(lead)
    const lastActivityAt = lastActivityByLead.get(lead.id) ?? null
    const lastStageChangeAt = lastStageChangeByLead.get(lead.id) ?? null
    const sinceTouch = staleSinceTouch(lastActivityAt, lastStageChangeAt, lead.created_at)
    const touchAge = daysSince(sinceTouch)
    const touchGate = queueAge(sinceTouch, imported)
    if (touchGate != null && touchGate >= STALE_DAYS) {
      rows.push(toRow(lead, touchAge, staleDescription(lastActivityAt, lastStageChangeAt, touchAge, lead.created_at)))
    }
  })
  return buildStale7BucketShape(sortByAgeDesc(rows))
}

// RPC-backed path — reads the `is_stale_7d` flag Postgres already decided
// (Schema/migration_stale_7day_tile.sql), same "SQL owns the predicate, JS
// owns the presentation" split the rest of this file's RPC path follows.
// FAILS SOFT: a row from a not-yet-migrated database simply has no
// `is_stale_7d` field, which reads as falsy here, so this returns a
// correctly-shaped but empty (count: 0) bucket rather than throwing — same
// "outstanding migration degrades to a quiet zero" shape the rest of this
// app's optional RPCs already use. Once the migration runs, this becomes
// accurate on the very next load with no other code change.
export function computeStale7BucketFromRpc(rpcRows) {
  const rows = []
  const today = todayISO()
  ;(rpcRows ?? []).forEach((r) => {
    if (!r.is_stale_7d) return
    // SQL already applies this (migration_stale_skips_followup_lined_up.sql);
    // re-testing it here keeps the tile right in the window before that
    // migration is run, and costs nothing once it has.
    if (hasFollowUpLinedUp({ next_followup_date: r.next_followup_date }, today)) return
    const lead = {
      id: r.lead_id,
      current_stage: r.current_stage,
      quote_value: r.quote_value == null ? null : Number(r.quote_value),
      order_value: r.order_value == null ? null : Number(r.order_value),
      owner_employee_id: r.owner_id,
      parties: { name: r.party },
      employees: { name: r.owner_name },
      // So toRow()'s hasOpenFollowUp/bdmEmployeeId read real data here too,
      // not undefined.
      next_followup_date: r.next_followup_date ?? null,
      bdm_employee_id: r.bdm_employee_id ?? null,
    }
    const lastActivityAt = r.last_activity_at ?? null
    const lastStageChangeAt = r.last_stage_change_at ?? null
    const sinceTouch = staleSinceTouch(lastActivityAt, lastStageChangeAt, r.lead_created_at)
    const touchAge = daysSince(sinceTouch)
    rows.push(toRow(lead, touchAge, staleDescription(lastActivityAt, lastStageChangeAt, touchAge, r.lead_created_at)))
  })
  return buildStale7BucketShape(sortByAgeDesc(rows))
}

// The presentation half, extracted 2026-09-05 so the client-side path above
// and the RPC-backed path below produce BYTE-IDENTICAL buckets. Every title,
// sub, colour, note and sort order lives here and nowhere else — the two
// paths differ only in how they decided which leads belong in each bucket,
// never in how those buckets are rendered. That is what makes the RPC safe
// to swap in: the only thing that can differ is bucket membership, which is
// a set of lead ids and can therefore be compared exactly.
function assembleBuckets({ stale, silentQuotes, followupsOverdue, slipped, pendingRfq }) {
  const totalValue = (rows) => rows.reduce((s, r) => s + r.value, 0)
  const uniqueOwners = (rows) => new Set(rows.map((r) => r.ownerId)).size
  const avgAge = (rows) => (rows.length ? rows.reduce((s, r) => s + (r.age ?? 0), 0) / rows.length : 0)

  const buckets = [
    {
      key: 'stale',
      // Templated off the constant. It was hardcoded '7+ days' while the
      // filter read STALE_DAYS, so retuning the threshold would have left the
      // card confidently stating the old number.
      title: `No activity in ${ATTENTION_DAYS}+ days`,
      sub: `${formatCurrencyCompact(totalValue(stale))} at risk`,
      count: stale.length,
      color: '#b4232a',
      note: `A lead reads as stale after ${STALE_DAYS} days without activity, and lands here once it reaches ${ATTENTION_DAYS}+ days.`,
      listTitle: 'Oldest first',
      listHint: 'no recent activity',
      rows: sortByAgeDesc(stale),
    },
    {
      key: 'silent_quotes',
      title: 'Quotes sent, no response',
      sub: silentQuotes.length ? `Oldest ${Math.max(...silentQuotes.map((r) => r.age))}d` : 'None right now',
      count: silentQuotes.length,
      color: '#7a6413',
      note: 'Quote issued, no activity logged against the lead since.',
      listTitle: 'By days since quote',
      listHint: 'quote sent, nothing since',
      rows: sortByAgeDesc(silentQuotes),
    },
    {
      key: 'followups_overdue',
      // "Leads with", not bare "Follow-ups overdue" — the Follow-ups tab has
      // its own "Overdue" bucket counting REMINDERS, not leads, and a lead
      // can carry more than one, so the two numbers legitimately disagree.
      // Both are honest; only the unmarked title made it read as a bug.
      title: 'Leads with overdue follow-ups',
      sub: `Across ${uniqueOwners(followupsOverdue)} exec${uniqueOwners(followupsOverdue) === 1 ? '' : 's'}`,
      count: followupsOverdue.length,
      color: '#b4232a',
      note: 'A follow-up date was set on the lead and has passed with nothing logged.',
      listTitle: 'Most overdue first',
      listHint: 'follow-up date passed',
      rows: sortByAgeDesc(followupsOverdue),
    },
    {
      key: 'slipped',
      title: 'Close date slipped',
      sub: `${formatCurrencyCompact(totalValue(slipped))} mis-forecast`,
      count: slipped.length,
      color: '#5a4287',
      note: 'Expected close date has passed without the lead being marked won or lost.',
      listTitle: 'By days past close date',
      listHint: 'estimated close date passed',
      rows: sortByAgeDesc(slipped),
    },
    {
      // Key kept from before the desk (callers pick buckets by it — e.g.
      // ManagerToday's list); the meaning is RFQ-DESK.md Step 6's.
      key: 'pending_rfq',
      title: 'RFQs back with the exec',
      sub: pendingRfq.length ? `Avg wait ${avgAge(pendingRfq).toFixed(1)}d` : 'None right now',
      count: pendingRfq.length,
      color: '#2f5878',
      note: `Sent back and not re-logged, or Lixil's quote in and not sent to the client, for ${RFQ_BACK_DAYS}+ days. An RFQ handled in Excel shows here ${PENDING_RFQ_DAYS}+ days after it was raised with no quote sent.`,
      listTitle: 'Longest wait first',
      listHint: 'waiting on the exec',
      rows: sortByAgeDesc(pendingRfq),
    },
  ]
  // Seaform has no RFQ desk, so nothing is ever "back with the exec".
  return buckets.filter((b) => CONFIG.rfqDesk || b.key !== 'pending_rfq')
}

// ---------------------------------------------------------------------------
// The RPC-backed path (Schema/migration_needs_attention_rpc.sql).
//
// Postgres has already decided WHICH leads are in WHICH bucket — that is the
// expensive part, and the only part that moved. Everything below recomputes
// the displayed age and description in JS with the same daysSince() calls
// the client-side path uses, then hands off to the same assembleBuckets().
//
// The ages are deliberately recomputed here rather than returned by the RPC:
// they are the UNCLAMPED, true ages (a lead silent since 2023 still reports
// "847d" even though the import floor is what let it surface), and computing
// them in the same place, the same way, for both paths removes a whole class
// of drift. The RPC returns only the raw dates.
export function computeAttentionBucketsFromRpc(rpcRows) {
  const stale = []
  const silentQuotes = []
  const followupsOverdue = []
  const slipped = []
  const pendingRfq = []

  ;(rpcRows ?? []).forEach((r) => {
    // Shaped into the same object toRow() reads from a `leads` row. The
    // party/owner fallback chains were already resolved by the RPC's own
    // COALESCE, so wrapping them here reproduces partyLabel()/owner exactly.
    const lead = {
      id: r.lead_id,
      current_stage: r.current_stage,
      quote_value: r.quote_value == null ? null : Number(r.quote_value),
      order_value: r.order_value == null ? null : Number(r.order_value),
      owner_employee_id: r.owner_id,
      parties: { name: r.party },
      employees: { name: r.owner_name },
      // So toRow()'s hasOpenFollowUp/bdmEmployeeId read real data here too,
      // not undefined.
      next_followup_date: r.next_followup_date ?? null,
      bdm_employee_id: r.bdm_employee_id ?? null,
    }

    // The follow-up-lined-up exemption is re-tested here as well as in SQL —
    // see computeStale7BucketFromRpc.
    if (r.is_stale && !hasFollowUpLinedUp(lead)) {
      // is_stale is already decided server-side (on-hold leads excluded,
      // the reset-on-resume rule applied via last_stage_change_at) — this
      // only rebuilds the same display age/description the client-side
      // path would show for an identical lead, via the same shared
      // staleSinceTouch/staleDescription helpers, so the two can't render
      // differently for the same underlying facts.
      const lastActivityAt = r.last_activity_at ?? null
      const lastStageChangeAt = r.last_stage_change_at ?? null
      const sinceTouch = staleSinceTouch(lastActivityAt, lastStageChangeAt, r.lead_created_at)
      const touchAge = daysSince(sinceTouch)
      stale.push(toRow(lead, touchAge, staleDescription(lastActivityAt, lastStageChangeAt, touchAge, r.lead_created_at)))
    }
    if (r.is_silent_quote) {
      const quoteAge = daysSince(r.quote_sent_at)
      silentQuotes.push(toRow(lead, quoteAge, `Quote sent ${quoteAge}d ago, nothing since`))
    }
    if (r.is_followup_overdue) {
      const overdueAge = daysSince(r.next_followup_date)
      followupsOverdue.push(toRow(lead, overdueAge, `Follow-up was due ${overdueAge}d ago`))
    }
    if (r.is_slipped) {
      const slipAge = daysSince(r.estimated_close_date)
      slipped.push(toRow(lead, slipAge, `Est. close was ${slipAge}d ago`))
    }
    if (r.is_pending_rfq) {
      // rfq_back_kind / rfq_back_at: Schema/migration_rfq_desk_reporting.sql.
      // A row from before that migration has neither and reads as the old
      // rule, which is exactly what it was.
      const kind = r.rfq_back_kind ?? null
      const rfqAge = daysSince(kind ? r.rfq_back_at : r.rfq_raised_at)
      pendingRfq.push(toRow(lead, rfqAge, rfqBackDescription(kind, rfqAge)))
    }
  })

  return assembleBuckets({ stale, silentQuotes, followupsOverdue, slipped, pendingRfq })
}

// A lead can land in more than one bucket at once (stale AND overdue AND
// slipped, say) — summing bucket.count for a total therefore over-counts.
// This dedupes by leadId for any badge that claims to show "how many leads
// need attention", while each bucket's own `count` (rows genuinely specific
// to that reason) stays correct as-is.
export function countDistinctLeads(buckets) {
  return new Set(buckets.flatMap((b) => b.rows.map((r) => r.leadId))).size
}

// Shared "ageing" drill-down shape — used for each Needs Attention bucket
// above and reused as-is by the KPI row's "Stale leads" tile (same bucket,
// same builder, matching how the two surfaces show the same underlying
// data), and by Today's work queue (src/pages/Home.jsx) with `bucket`
// already pre-filtered to just that employee's own leads. No verdict/
// narrative field — just the owner rollup and the row list the compact card
// already summarized. `scopeLabel` names whose leads `bucket` covers in the
// eyebrow — 'Company' (Dashboard's company-wide buckets, the default) vs
// 'You' (Today's personal queue, design_handoff_vipsar_mobile screen 9).
// `viewerEmployeeId` is only used (and only needed) for the 'You' case — it
// becomes the `employee_id` on a "Log call" swipe action's activities
// insert. `queueActions` gates whether AgeingBody renders the swipe
// actions/bulk footer button at all, since bulk-editing leads that aren't
// the viewer's own isn't offered on Dashboard's buckets even when they're
// labeled with the viewer's own name rather than 'Company' (a sales exec's
// Dashboard buckets are already scoped to their own leads by RLS — see
// Dashboard.jsx's `scopeLabel` — but that's a label fix, not a request to
// turn on Home's swipe-action queue there too). Defaults to the old
// `scopeLabel !== 'Company'` rule so Home's own call (scopeLabel: 'You')
// is unaffected; Dashboard passes `queueActions: false` explicitly.
//
// `allowLogCall` splits the two row actions apart, and defaults to
// `queueActions` so every existing caller behaves exactly as before. It
// exists because "Log call" and "Set date" are not the same kind of action:
// Set date creates a real follow_up ASSIGNED TO THE LEAD'S OWNER (see
// DrilldownPanel's handleSaveDate), which is a supervisor nudging their rep,
// while Log call inserts an `activities` row crediting whoever clicked. On a
// sales manager's TEAM queue the first is exactly right and the second would
// credit the manager with a call their rep made — the one thing the owner
// ruled out for that role (2026-09-03: a manager logs only their own work).
//
// `showListFilters` opts into the Owner dropdown + Stage chips the follow-up
// gap popup carries (AgeingBody's own `showListFilters` gate — see
// buildFollowupGapPanel). Off by default: a caller passes its own "sees other
// people's data" flag, so a viewer of one person's leads never gets an owner
// filter with nothing to choose between. Dashboard's Stale Leads tile and its
// five Needs Attention rows pass it (2026-09-19); Today's own popups do not.
//
// `exportable` opts into a "Download Excel" button over the rows on show (the
// popup's own Owner / Stage / Office picks included). Only the Dashboard's
// Stale leads tile passes it (2026-12-09), and DrilldownPanel still shows the
// button only to someone roles.js's canExportLeads allows — the same people, and
// the same reason (client phone numbers), as All Leads' download.
function buildAgeingPanelCore(
  bucket,
  scopeLabel = 'Company',
  viewerEmployeeId = null,
  queueActions = scopeLabel !== 'Company',
  allowLogCall = queueActions,
  showListFilters = false,
  exportable = false
) {
  const owners = new Map()
  bucket.rows.forEach((row) => {
    const key = row.ownerId ?? 'unassigned'
    // `id` is what the owner dropdown keys on (null = the unassigned bucket).
    if (!owners.has(key)) owners.set(key, { id: row.ownerId ?? null, name: row.owner, count: 0, value: 0 })
    const entry = owners.get(key)
    entry.count += 1
    entry.value += row.value
  })
  const ownerRows = [...owners.values()].sort((a, b) => b.count - a.count)
  const maxOwnerCount = Math.max(1, ...ownerRows.map((o) => o.count))
  const ages = bucket.rows.map((r) => r.age ?? 0).sort((a, b) => a - b)
  const totalValue = bucket.rows.reduce((s, r) => s + r.value, 0)

  return {
    kind: 'ageing',
    eyebrow: `${scopeLabel} · ${bucket.title.toLowerCase()}`,
    title: bucket.title,
    value: String(bucket.count),
    note: bucket.note,
    queueActions,
    allowLogCall,
    viewerEmployeeId,
    stats: [
      { label: 'Value involved', value: formatCurrencyCompact(totalValue), sub: `across ${bucket.count} lead${bucket.count === 1 ? '' : 's'}`, color: TONE_BAD_INK },
      { label: 'Oldest', value: ages.length ? `${ages[ages.length - 1]}d` : '—', sub: 'longest waiting', color: TONE_BAD_INK },
      { label: 'Median age', value: ages.length ? `${ages[Math.floor(ages.length / 2)]}d` : '—', sub: 'typical wait', color: TONE_OLIVE },
      { label: 'Owners involved', value: String(ownerRows.length), sub: 'sales execs', color: TONE_INK },
    ],
    ownerTitle: 'Whose leads these are',
    showListFilters,
    exportable,
    ownerRows: ownerRows.map((o) => ({
      id: o.id,
      initials: getInitials(o.name),
      name: o.name,
      count: o.count,
      value: formatCurrencyCompact(o.value),
      pct: `${Math.round((o.count / maxOwnerCount) * 100)}%`,
      color: o.count >= 3 ? '#b4232a' : o.count >= 2 ? '#7a6413' : '#9aa5a6',
    })),
    listTitle: bucket.listTitle,
    listHint: bucket.listHint,
    ageRows: bucket.rows.map((r) => ({
      leadId: r.leadId,
      party: r.party,
      stage: r.stage,
      chipClass: r.chipClass,
      last: r.last,
      age: `${r.age}d`,
      value: formatCurrencyCompact(r.value),
      initials: getInitials(r.owner),
      // Dropped here previously even though toRow() computes it — silently
      // starved two consumers: the owner name in this row could never be a
      // real /employees/:id link, and DrilldownPanel's handleSaveDate fell
      // back to `assignee` (the viewer) for every "Set date"/bulk follow-up
      // action, so a follow-up created from this queue was assigned to
      // whoever was looking at the dashboard instead of the lead's actual
      // owner.
      ownerId: r.ownerId,
      owner: r.owner,
      hasOpenFollowUp: r.hasOpenFollowUp,
      bdmEmployeeId: r.bdmEmployeeId,
    })),
  }
}

// The Office filter (src/lib/officeScope.js): every Needs Attention row, the
// Stale-leads tile and Today's work queues open this popup, and each can be
// rebuilt for one office. The bucket's rows all carry `leadId`; the count the
// header prints is the bucket's row count, so it is re-derived with them.
export const buildAgeingPanel = officeAware(buildAgeingPanelCore, {
  leadIds: (bucket) => bucket.rows.map((r) => r.leadId),
  narrow: (scope, bucket, ...rest) => {
    const rows = scope.rows(bucket.rows, (r) => r.leadId)
    return [{ ...bucket, rows, count: rows.length }, ...rest]
  },
})
