import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCachedQuery } from '../hooks/useCachedQuery'
import LeadOrderCard from './LeadOrderCard'
import DocketFacts from './DocketFacts'
import { DocketForm } from './OrderForms'
import { Facts } from './BookingBlock'
import { fetchSiteEngineers } from '../lib/orderQueries'
import { boardOrder, isBookingOnly } from '../lib/ordersBoard'
import { daysAgoLabel, orderDay, orderLeadName, orderSiteAddress } from '../lib/orders'
import { canHandleOrders, canMakeDocket } from '../lib/roles'
import { formatCurrency } from '../lib/format'
import { territoryLabel } from '../lib/territoryOptions'

const NO_ROWS = []

// The production docket (owner, 2026-12-24): what it says once made, or that it
// is waiting; the Production Executive and an owner may make or correct it here.
// Shown once the final measurement is in. Everyone else just reads it.
function DocketSection({ row, viewer }) {
  const [form, setForm] = useState(null) // 'make' | 'correct'
  const [saved, setSaved] = useState(null)
  const canMake = canMakeDocket(viewer?.role)
  const docket = row.docket

  function done(message) {
    setForm(null)
    setSaved(message)
  }

  return (
    <section className="vip-or-card vip-dk-section" aria-label="Production docket">
      <div className="vip-card-head">
        <h2 className="vip-card-title">Production docket</h2>
      </div>
      {saved && (
        <p className="vip-wo-saved" role="status">
          {saved}
        </p>
      )}
      {docket ? (
        form === 'correct' ? (
          <DocketForm orderId={row.order_id} docket={docket} onSaved={done} onCancel={() => setForm(null)} />
        ) : (
          <>
            <DocketFacts docket={docket} />
            {canMake && (
              <button type="button" className="vip-t2-link" onClick={() => setForm('correct')}>
                Correct the docket
              </button>
            )}
          </>
        )
      ) : form === 'make' ? (
        <DocketForm orderId={row.order_id} measuredWindows={row.measurement?.windows} onSaved={done} onCancel={() => setForm(null)} />
      ) : (
        <>
          <span className="vip-or-quiet">Waiting for the Production Executive to make the docket.</span>
          {canMake && (
            <button type="button" className="vip-btn" onClick={() => setForm('make')}>
              Make the docket
            </button>
          )}
        </>
      )}
    </section>
  )
}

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

        {!bookingOnly && row.measurement && <DocketSection key={`dk-${row.order_id}`} row={row} viewer={viewer} />}
      </div>
    </>
  )
}

export default OrdersSidePanel
