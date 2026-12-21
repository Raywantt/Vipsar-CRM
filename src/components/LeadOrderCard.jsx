import { Link } from 'react-router-dom'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { fetchOrderProgress } from '../lib/orderQueries'
import { orderStamp, visitDayLabel } from '../lib/orders'
import { canHandleOrders } from '../lib/roles'
import { CONFIG } from '../lib/businessConfig'

// "After the win" — a won lead's order progress on the lead page (post-sales
// Step 2, POST-SALES.md §6). Owner's choice, 2026-12-21: everyone who can open
// the lead sees it, read-only — the booking amount as "received" with its
// date, never the figure (that column isn't granted on the table). The
// coordinator and the owner get a link to the order on Won orders, where the
// ticks and the visit are set. A first draft; Claude Design will redraw it.
//
// Renders nothing for a lead with no order (won before the switch, Seaform,
// or the read failed — this card is additive, so a failure stays quiet).

function Row({ label, done, value }) {
  return (
    <div className="vip-la-fact">
      <span className="vip-la-fact-k">{label}</span>
      <span className={`vip-la-fact-v${done ? ' vip-wo-status-ok' : ''}`}>{value}</span>
    </div>
  )
}

function LeadOrderCard({ leadId, viewer }) {
  const enabled = CONFIG.postSales === true && leadId != null
  const query = useCachedQuery(['lead', leadId, 'order'], () => fetchOrderProgress(leadId), { enabled })
  const order = query.result && !query.result.error ? query.result.data : null
  if (!enabled || !order) return null

  const visit = (order.order_visits ?? []).find((v) => v.kind === 'initial' && v.status !== 'cancelled') ?? null
  const done = (at) => (at ? `Received · ${orderStamp(at)}` : 'Not yet')

  return (
    <div className="vip-card" data-l2tab="overview">
      <div className="vip-card-head">
        <h2 className="vip-card-title">After the win</h2>
        {canHandleOrders(viewer?.role) && (
          <Link to={`/won-orders?order=${order.id}`} className="vip-card-note">
            Open on Won orders ›
          </Link>
        )}
      </div>
      <div className="vip-la-facts">
        <Row label="Booking amount" done={Boolean(order.booking_recorded_at)} value={done(order.booking_recorded_at)} />
        <Row
          label="Planned Joinery Details"
          done={Boolean(order.joinery_details_received_at)}
          value={done(order.joinery_details_received_at)}
        />
        <Row label="Design Sheet" done={Boolean(order.design_sheet_received_at)} value={done(order.design_sheet_received_at)} />
        <Row
          label="First site visit"
          done={Boolean(visit)}
          value={
            visit
              ? `${visitDayLabel(visit.planned_for)}${visit.site_engineers?.name ? ` · ${visit.site_engineers.name}` : ''}`
              : 'Not set yet'
          }
        />
      </div>
    </div>
  )
}

export default LeadOrderCard
