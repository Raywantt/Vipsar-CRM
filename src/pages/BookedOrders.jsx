import { Link } from 'react-router-dom'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { fetchBookedOrders } from '../lib/orderQueries'
import { leadDisplayName } from '../lib/leadName'
import { orderDay } from '../lib/orders'
import { formatCurrency } from '../lib/format'
import { errorMessage } from '../lib/errorMessage'
import { invalidateAllQueries } from '../lib/queryCache'
import { territoryLabel } from '../lib/territoryOptions'

// Booked orders (/booked-orders) — post-sales Step 1 (POST-SALES.md §4; brief
// screen 4). The Estimation Executive's own page (owner's pick, 2026-12-21:
// its own page, with a link in her side rail and her phone bar). Not the
// owner's: their Orders page already lists the booked deals. View only for
// now (P6). A first draft by Claude Code; Claude Design will redraw it.
//
// Every order whose booking amount is recorded, latest booked first. RLS
// decides the rows (orders_estimation_select: booked, her own test kind) and
// the lead embed reads through desk_lead_ids(), widened to booked orders —
// so a row opens the read-only lead page she already has for RFQs. The token
// itself is not shown: it's the accountant's record, not hers.
function BookedOrders() {
  useBrandV2Page()
  const query = useCachedQuery(['orders', 'booked'], fetchBookedOrders)
  const result = query.result
  const rows = result && !result.error ? result.data ?? [] : null
  const loadError = result?.error ? errorMessage(result.error) : null

  let body
  if (loadError && rows == null) {
    body = (
      <div className="vip-t2-card-pad">
        <p className="vip-error" role="alert">
          Couldn't load the booked orders: {loadError}
        </p>
        <button type="button" className="vip-t2-link" onClick={() => invalidateAllQueries()}>
          Try again
        </button>
      </div>
    )
  } else if (rows == null) {
    body = <p className="vip-empty vip-t2-card-pad">Loading…</p>
  } else if (rows.length === 0) {
    body = (
      <p className="vip-empty vip-t2-card-pad">
        No booked orders yet. An order appears here once the accountant records its booking amount.
      </p>
    )
  } else {
    body = (
      <div className="vip-or-rows">
        {rows.map((o) => {
          const lead = o.leads
          const name = lead ? leadDisplayName(lead) : `Lead #${o.lead_id}`
          const meta = (
            <span className="vip-or-row-meta">
              <span>booked {orderDay(o.booking_recorded_at) ?? '—'}</span>
              <span>{lead?.owner?.name ?? 'No salesperson'}</span>
              <span>{lead?.office_territory ? territoryLabel(lead.office_territory) : 'Office not set'}</span>
            </span>
          )
          const top = (
            <span className="vip-or-row-top">
              <span className="vip-or-row-name">{name}</span>
              <span className="vip-or-row-amt">{formatCurrency(lead?.order_value)}</span>
            </span>
          )
          // A lead she can't read (it shouldn't happen for a booked order)
          // is a plain row, never a link to "Lead not found".
          return lead ? (
            <Link key={o.id} to={`/leads/${o.lead_id}`} className="vip-or-row">
              {top}
              {meta}
            </Link>
          ) : (
            <div key={o.id} className="vip-or-row">
              {top}
              {meta}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="vip-narrow vip-t2 vip-or">
      <section className="vip-t2-card" aria-labelledby="vip-booked-title">
        <div className="vip-t2-card-head">
          <div className="vip-t2-card-title-wrap">
            <h2 className="vip-t2-card-title" id="vip-booked-title">
              Booked orders
            </h2>
            {rows != null && <span className="vip-t2-count">{rows.length}</span>}
          </div>
          {rows != null && rows.length > 0 && <span className="vip-e2-headnote">latest booked first</span>}
        </div>
        {body}
      </section>
    </div>
  )
}

export default BookedOrders
