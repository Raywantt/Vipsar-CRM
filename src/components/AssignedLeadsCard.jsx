import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { fetchUnseenAssignments, markNotificationsSeen, ASSIGNED_CARD_LIMIT } from '../lib/notificationQueries'
import { parseTimestamp } from '../lib/dbTime'
import { stageLabel } from '../lib/leadStageOptions'
import { stageChipClass } from '../lib/statusColors'
import { leadDisplayName } from '../lib/leadName'
import { fetchDocketQueue, fetchOrdersBoard } from '../lib/orderQueries'
import { BOARD_STALE_MS } from '../lib/ordersBoard'
import { orderLeadName, plannedVisit, visitDayLabel } from '../lib/orders'
import { boardOrder } from '../lib/ordersBoard'

// "A lead has been handed to you" — the in-app half of the assignment
// notification (2026-09-12).
//
// WHY THIS EXISTS ALONGSIDE THE PUSH: a push notification is the only signal
// that reaches a pocketed phone, and it is also the one that is easiest to
// never receive. A rep who declined the permission prompt gets nothing. On an
// iPhone, web push does not work AT ALL unless the CRM has been installed to
// the home screen — which is most of this team. And a banner that arrives
// while the phone is locked is routinely swiped away with the rest. Without
// something inside the app, "you now own this lead" would still be a fact the
// rep can miss entirely, which is the bug this whole feature is fixing.
//
// It reads the same notifications rows the push sender does, but keys off
// seen_at rather than notified_at — the two are independent, so this card
// works identically whether or not a push was ever sent.
//
// Two kinds render here: 'lead_assigned' (a reassignment) and
// 'lixil_lead_created' (a sales coordinator's Lixil entry-on-behalf, see
// Schema/migration_lead_remarks_and_lixil_notify.sql). The second kind's row
// also carries the coordinator's call notes (the new lead's first
// lead_remarks entry, attached by fetchUnseenAssignments) so the exec gets
// the context, not just the ping.

// A naive TIMESTAMP from this schema needs parseTimestamp, not new Date —
// see src/lib/dbTime.js. Getting that wrong here would read every assignment
// as 5½ hours older than it is, i.e. "yesterday" for most of the evening.
function relativeTime(value) {
  const d = parseTimestamp(value)
  if (!d || Number.isNaN(d.getTime())) return null
  const minutes = Math.floor((Date.now() - d.getTime()) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'yesterday' : `${days}d ago`
}

// The same fallback chain every other lead-naming surface in this app uses.
// `leads` comes back null when the lead has since been handed on again (RLS
// no longer matches it for this employee) — the notification is still real, so
// it is named rather than dropped.
function leadName(row) {
  if (row.leads) return leadDisplayName(row.leads)
  return row.lead_id ? `Lead #${row.lead_id}` : 'A lead'
}

// A remark can run long; the card shows a short taste of it, not the whole
// thing — the full text is always on the lead itself (LeadRemarks), so
// truncating here loses nothing permanently.
const REMARK_PREVIEW_LEN = 140
function previewRemark(body) {
  if (!body) return null
  return body.length > REMARK_PREVIEW_LEN ? `${body.slice(0, REMARK_PREVIEW_LEN).trimEnd()}…` : body
}

// What happened, per kind — the row's second line.
function rowMeta(row, visitDay) {
  const who = row.actor?.name
  if (row.kind === 'order_won') return 'Deal won — record the booking amount'
  if (row.kind === 'order_docs_due') return 'Deal won — collect the Planned Joinery Details and Design Sheet'
  if (row.kind === 'order_measured') return 'Final measurement is in — make the production docket'
  if (row.kind === 'order_docket_made') return 'Production docket is made'
  if (row.kind === 'order_visit_set') {
    const base = who ? `First site visit set by ${who}` : 'First site visit set'
    return visitDay ? `${base} — ${visitDay}` : base
  }
  if (row.kind === 'lixil_lead_created') return who ? `New Lixil lead — from ${who}'s call` : 'New Lixil lead'
  return who ? `Assigned by ${who}` : 'Assigned to you'
}

function AssignedLeadsCard() {
  const { employee } = useAuth()
  const [rows, setRows] = useState([])
  const [dismissing, setDismissing] = useState(false)

  // Remembered on the device like the rest of Today (src/lib/queryClient.js),
  // and seeded into state because "Got it" and each row's tap remove rows
  // locally the moment they're acknowledged.
  const query = useCachedQuery(['today', 'unseen-assignments', employee?.id], () => fetchUnseenAssignments(employee.id), {
    enabled: Boolean(employee?.id),
  })
  useEffect(() => {
    // A failure here is silent on purpose: this card is additive, and an
    // error banner above the greeting for a table that may not be migrated
    // yet would be worse than the card simply not appearing.
    if (query.result && !query.result.error) setRows(query.result.data ?? [])
  }, [query.result])

  // The accountant's 'order_won' alert: she can't read the lead (P14), so the
  // deal is named from, and opened in, the Orders screen — the same read it uses.
  // The exec's 'order_visit_set' alert names the day the same way, from the visit now planned.
  const needsBoard = rows.some((r) => r.kind === 'order_won' || r.kind === 'order_visit_set' || r.kind === 'order_docket_made')
  const boardQuery = useCachedQuery(['orders', 'board'], fetchOrdersBoard, { enabled: needsBoard, staleTime: BOARD_STALE_MS })
  const boardRows = boardQuery.result && !boardQuery.result.error ? boardQuery.result.data ?? [] : []
  const boardRowFor = (row) =>
    row.kind === 'order_won' || row.kind === 'order_docket_made' ? boardRows.find((b) => b.lead_id === row.lead_id) : null
  // The Production Executive's 'order_measured' alert: she can't read the lead
  // either, so the deal is named from her docket list, which it opens.
  const needsDocketQueue = rows.some((r) => r.kind === 'order_measured')
  const docketQuery = useCachedQuery(['docket', 'queue', employee?.id], fetchDocketQueue, { enabled: needsDocketQueue && Boolean(employee?.id) })
  const docketRows = docketQuery.result && !docketQuery.result.error ? docketQuery.result.data ?? [] : []
  const docketRowFor = (row) => (row.kind === 'order_measured' ? docketRows.find((d) => d.lead_id === row.lead_id) : null)
  // The day of the visit now planned on the order — nothing once it was cancelled or made.
  const visitDayFor = (row) => {
    if (row.kind !== 'order_visit_set') return null
    const b = boardRows.find((x) => x.lead_id === row.lead_id)
    const planned = b ? plannedVisit(boardOrder(b)) : null
    return planned ? visitDayLabel(planned.planned_for) : null
  }

  if (!rows.length) return null

  // Optimistic in both handlers: the row is gone from the card the instant it
  // is acknowledged. A failed write means it reappears on the next load, which
  // is the safe direction to fail in — far better than a rep believing they
  // dismissed something they did not.
  async function dismissAll() {
    if (dismissing) return
    setDismissing(true)
    const ids = rows.map((r) => r.id)
    setRows([])
    await markNotificationsSeen(ids)
    setDismissing(false)
  }

  function acknowledgeOne(id) {
    setRows((prev) => prev.filter((r) => r.id !== id))
    markNotificationsSeen([id])
  }

  // Post-sales Step 2 adds two kinds that aren't an assignment, so a card
  // holding one says "updates" rather than claiming a lead was handed over.
  const onlyAssignments = rows.every((r) => r.kind === 'lead_assigned' || r.kind === 'lixil_lead_created')
  const heading = onlyAssignments
    ? rows.length === 1
      ? 'A lead was assigned to you'
      : `${rows.length} leads were assigned to you`
    : rows.length === 1
      ? 'An update for you'
      : `${rows.length} updates for you`

  return (
    <div className="vip-assigned-card" role="status" aria-live="polite">
      <div className="vip-assigned-head">
<h2 className="vip-assigned-title">{heading}</h2>
        <button type="button" className="vip-assigned-dismiss" onClick={dismissAll} disabled={dismissing}>
          Got it
        </button>
      </div>

      <div className="vip-assigned-rows">
        {rows.map((row) => {
          const when = relativeTime(row.created_at)
          const stage = row.leads?.current_stage
          const boardRow = boardRowFor(row)
          const docketRow = docketRowFor(row)
          return (
            <Link
              key={row.id}
              to={
                row.kind === 'order_measured'
                  ? '/dockets'
                  : boardRow
                    ? `/orders?order=${boardRow.order_id}`
                    : row.kind === 'order_won' || row.kind === 'order_docket_made'
                      ? '/orders'
                      : row.lead_id
                        ? `/leads/${row.lead_id}`
                        : '/'
              }
              className="vip-assigned-row"
              onClick={() => acknowledgeOne(row.id)}
            >
              <span className="vip-assigned-row-main">
                <span className="vip-assigned-lead">{boardRow ? orderLeadName(boardRow) : docketRow ? orderLeadName(docketRow) : leadName(row)}</span>
                <span className="vip-assigned-meta">
                  {rowMeta(row, visitDayFor(row))}
                  {when ? ` · ${when}` : ''}
                </span>
                {row.remark && <span className="vip-assigned-remark">"{previewRemark(row.remark)}"</span>}
              </span>
              {stage && <span className={stageChipClass(stage)}>{stageLabel(stage)}</span>}
              <span className="vip-assigned-chevron" aria-hidden="true">›</span>
            </Link>
          )
        })}
      </div>

      {/* The fetch is capped (ASSIGNED_CARD_LIMIT) so a rep handed a whole
          book of business gets a readable card rather than an endless one.
          Saying so beats silently truncating. */}
      {rows.length >= ASSIGNED_CARD_LIMIT && (
        <p className="vip-assigned-more">Showing the {ASSIGNED_CARD_LIMIT} most recent.</p>
      )}
    </div>
  )
}

export default AssignedLeadsCard
