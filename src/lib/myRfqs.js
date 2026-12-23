// The exec's and manager's own RFQ screen (/my-rfqs, MyRfqs.jsx) — what it
// lists and where. Pure, no network calls. The rows are whatever RLS returns:
// an exec's are the RFQs on their leads plus the ones they raised; a manager's
// add their reports'.
import { RFQ_STATUS, isRfqOpen, latestDeskRfqByLead, rfqBackWithExec, rfqStepSince, sortRfqsByWait } from './rfqDesk'
import { parseTimestamp } from './dbTime'

export const RFQ_HISTORY_FILTERS = [
  { key: 'all', label: 'All' },
  { key: RFQ_STATUS.QUOTED, label: 'Quoted' },
  { key: RFQ_STATUS.SENT_BACK, label: 'Sent back' },
  { key: RFQ_STATUS.WITHDRAWN, label: 'Withdrawn' },
]

// A manager's "My RFQs" against "My team": theirs are the ones they raised and
// the ones on leads they own; every other row RLS returned is the team's.
export function isOwnRfq(rfq, employeeId) {
  return rfq.raised_by_employee_id === employeeId || rfq.leads?.owner_employee_id === employeeId
}

const CLOSED_STAGES = new Set(['won', 'lost'])
const since = (value) => parseTimestamp(value)?.getTime() ?? 0

// { needsYou, withDesk, history }
//   needsYou — per open lead, its newest desk RFQ when that one is the exec's
//              to act on: sent back and nothing re-logged, or quoted and not
//              yet sent to the client. The same test as Needs Attention's
//              "RFQs back with the exec" (rfqBackWithExec), without its wait
//              of a few days. Longest waiting first.
//   withDesk — every RFQ still at a desk step, longest at that step first.
//   history  — every finished RFQ (quoted, sent back, withdrawn), latest first,
//              including the ones also listed under needsYou.
// `inScope` narrows what is listed; "newest RFQ of the lead" is still decided
// over every row, so a colleague's later RFQ answers an earlier one.
export function splitMyRfqs(rows, inScope = () => true) {
  const list = rows ?? []
  const latest = latestDeskRfqByLead(list)
  const needsYou = []
  const withDesk = []
  const history = []
  for (const rfq of list) {
    if (!inScope(rfq)) continue
    if (isRfqOpen(rfq)) {
      withDesk.push(rfq)
      continue
    }
    history.push(rfq)
    const lead = rfq.leads
    if (!lead || CLOSED_STAGES.has(lead.current_stage) || latest.get(rfq.lead_id)?.id !== rfq.id) continue
    const back = rfqBackWithExec(rfq, lead)
    if (back) needsYou.push({ rfq, kind: back.kind, at: back.at })
  }
  needsYou.sort((a, b) => since(a.at) - since(b.at) || a.rfq.id - b.rfq.id)
  history.sort((a, b) => since(rfqStepSince(b)) - since(rfqStepSince(a)) || b.id - a.id)
  return { needsYou, withDesk: sortRfqsByWait(withDesk), history }
}
