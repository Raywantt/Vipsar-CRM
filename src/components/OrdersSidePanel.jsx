import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useCachedQuery } from '../hooks/useCachedQuery'
import LeadOrderCard from './LeadOrderCard'
import { Facts } from './BookingBlock'
import { fetchSiteEngineers } from '../lib/orderQueries'
import { boardOrder, isBookingOnly } from '../lib/ordersBoard'
import { daysAgoLabel, orderDay, orderLeadName, orderSiteAddress } from '../lib/orders'
import { canHandleOrders } from '../lib/roles'
import { formatCurrency } from '../lib/format'
import { territoryLabel } from '../lib/territoryOptions'

const NO_ROWS = []

// One order on the Orders screen, in the CRM's side panel (full screen on a
// phone) — POST-SALES.md section 7, P30. The facts of the deal, then the SAME
// "After the win" section the lead page shows (LeadOrderCard), drawn from the
// same row, so a change made here is the change the lead page shows and the
// other way round. What each role sees and may do is the row's and the
// database's: nothing here decides it. A first draft; Claude Design will
// redraw it.
function OrdersSidePanel({ row, viewer, onClose }) {
  const order = boardOrder(row)
  const bookingOnly = isBookingOnly(row)

  // The fixed engineer list, for the visit forms — only a handler needs it.
  const engineersQuery = useCachedQuery(['orders', 'site-engineers'], fetchSiteEngineers, {
    enabled: canHandleOrders(viewer?.role) && !bookingOnly,
  })
  const engineers =
    engineersQuery.result && !engineersQuery.result.error ? engineersQuery.result.data ?? NO_ROWS : NO_ROWS

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const won = orderDay(row.won_at)
  const ago = daysAgoLabel(row.won_at)

  return (
    <>
      <div className="vip-dd-backdrop" onClick={onClose} />
      <div className="vip-dd-panel vip-or-panel vip-ob-panel" role="dialog" aria-modal="true" aria-labelledby="vip-ob-panel-title">
        <div className="vip-dd-head">
          <div className="vip-dd-head-text">
            <span className="vip-dd-eyebrow">Order #{row.order_id}</span>
            <h2 className="vip-dd-title" id="vip-ob-panel-title">
              {orderLeadName(row)}
            </h2>
          </div>
          <button type="button" className="vip-dd-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <section className="vip-or-card" aria-label="The deal">
          <Facts
            rows={[
              [
                'Mobile',
                row.party_mobile ? (
                  <a key="tel" href={`tel:${row.party_mobile}`}>
                    {row.party_mobile}
                  </a>
                ) : null,
              ],
              ['Site', orderSiteAddress(row)],
              // P12: the lead's current figure, which can still change until dispatch.
              ['Order value', row.order_value != null ? `${formatCurrency(row.order_value)} (current)` : '—'],
              ['Won', won ? `${won}${ago ? ` · ${ago}` : ''}` : '—'],
              ['Salesperson', row.owner_name ?? '—'],
              ['Office', row.office_territory ? territoryLabel(row.office_territory) : 'Not set'],
            ]}
          />
          {row.can_open_lead && (
            <Link className="vip-t2-link vip-wo-open" to={`/leads/${row.lead_id}`}>
              Open the lead ›
            </Link>
          )}
        </section>

        <LeadOrderCard
          key={row.order_id}
          order={order}
          viewer={viewer}
          ownerName={row.owner_name}
          engineers={engineers}
          bookingOnly={bookingOnly}
        />
      </div>
    </>
  )
}

export default OrdersSidePanel
