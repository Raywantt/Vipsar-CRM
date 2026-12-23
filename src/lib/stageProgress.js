import { LEAD_STAGE_OPTIONS } from './leadStageOptions'

// Who may move a lead's stage, and in which direction.
//
// Settled with the owner 2026-08-13: a lead is edited by exactly three
// people — its own sales executive, that exec's sales coordinator, and the
// owner. All three may change the stage. But **a sales executive may only
// move a lead FORWARD**; walking it back to an earlier stage is a
// coordinator/owner action.
//
// This module is the app-layer copy of that rule. The enforcement copy is
// the `enforce_owner_only_stage_change()` trigger in
// Schema/migration_lead_edit_rights.sql — keep the two in step. The trigger
// is the real boundary; this exists so the UI can grey a chip out with a
// reason instead of letting the rep click it and collect a database error.

// The 8 sequential funnel stages, in order. on_hold/won/lost are excluded
// on purpose: a pause and two outcomes, none of which has a position in the
// sequence. Same filter LeadDetail's Deal progress stepper uses for its own
// backbone.
export const FUNNEL_SEQUENCE = LEAD_STAGE_OPTIONS.filter(
  (s) => s !== 'on_hold' && s !== 'won' && s !== 'lost',
)

// Position in the funnel, or null for anything off it — on_hold, won, lost,
// and any legacy free-text current_stage that predates the taxonomy rename
// (current_stage is still free text at the DB layer, see DECISIONS.md).
export function stageRank(stage) {
  const i = FUNNEL_SEQUENCE.indexOf(stage)
  return i === -1 ? null : i
}

// Would moving `fromStage` → `toStage` walk the lead BACKWARDS?
//
// `pausedAt` is where an on-hold lead actually paused (LeadDetail already
// derives this for the stepper: the most recent non-on-hold stage_history
// row, falling back to 'calling'). Without it, On hold would launder a
// reversal — negotiation → on_hold → calling would read as two forward-ish
// moves because on_hold itself has no rank.
//
// Deliberately NOT backwards, in either direction:
//   * → on_hold / won / lost   pausing or closing is always allowed
//   * on_hold → its own paused stage   resuming where you left off
//   * anything involving an unranked legacy stage   left alone rather than
//     guessed at, matching how the rest of the app falls back for one
export function isBackwardStageMove(fromStage, toStage, pausedAt = null) {
  if (!fromStage || !toStage || fromStage === toStage) return false

  // Reopening a decided deal is the largest reversal there is — it moves
  // money back out of a reported figure, so it stays a coordinator/owner
  // action regardless of which stage it reopens into.
  if (fromStage === 'won' || fromStage === 'lost') return true

  const fromRank = stageRank(fromStage === 'on_hold' ? pausedAt : fromStage)
  const toRank = stageRank(toStage)
  if (fromRank == null || toRank == null) return false

  return toRank < fromRank
}

// The RFQ desk gate (owner's ruling, 2026-10-31). While the desk is live, a
// lead still BEFORE RFQ Raised (Calling / Presentation / Joinery follow-up)
// reaches RFQ Raised only when one of its RFQs passes the technical check —
// the approval moves it (rfqs_after_write() in SQL). So no stage chip may take
// it to RFQ Raised, nor jump it past to Quote submission or Negotiation: both
// let a rep record an RFQ the Production Executive never saw (12 leads did
// exactly that in October). Pausing or closing (on_hold / won / lost) stays
// open, and a lead already at RFQ Raised or later is unaffected.
//
// An on-hold lead is gated by the stage it paused at; with no paused stage on
// file it is treated as 'calling', as the trigger does. An unrecognised legacy
// stage is left alone. Who it applies to is roles.js's canSkipRfqDesk; the
// enforcement copy is enforce_owner_only_stage_change() in
// Schema/migration_rfq_desk_stage_gate.sql — keep the two in step.
export const RFQ_GATE_STAGE = 'rfq'

export function isPastRfqGateMove(fromStage, toStage, pausedAt = null) {
  const from = fromStage ?? 'calling'
  const fromRank = stageRank(from === 'on_hold' ? (pausedAt ?? 'calling') : from)
  const toRank = stageRank(toStage)
  const gate = stageRank(RFQ_GATE_STAGE)
  if (fromRank == null || toRank == null) return false
  return fromRank < gate && toRank >= gate
}

// What Log Activity's optional "Change lead stage" dropdown offers (owner's
// choice, 2026-12-23): funnel stages only — On hold, Won and Lost ask for more
// and stay on the lead page. The same two rules as the lead page's chips:
// forward only unless canMoveBackward, and nothing past the RFQ desk gate.
// A won or lost lead gets nothing, so logging can never reopen one.
export function loggingStageOptions({ current, pausedAt = null, canMoveBackward = false, rfqGate = false }) {
  const from = current ?? 'calling'
  if (from === 'won' || from === 'lost') return []
  return FUNNEL_SEQUENCE.filter(
    (to) =>
      to !== from &&
      (canMoveBackward || !isBackwardStageMove(from, to, pausedAt)) &&
      !(rfqGate && isPastRfqGateMove(from, to, pausedAt)),
  )
}
