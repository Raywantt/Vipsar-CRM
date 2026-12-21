import { useMemo, useState } from 'react'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { DayKpiStrip } from './DayReviewHeader'
import OrderPanel from './OrderPanel'
import { fetchAccountantOrders } from '../lib/orderQueries'
import {
  bookingModeLabel,
  daysAgoLabel,
  orderDay,
  orderLeadName,
  orderStamp,
  ordersMonthStats,
  splitOrders,
} from '../lib/orders'
import { formatCurrency, formatCurrencyCompact } from '../lib/format'
import { errorMessage } from '../lib/errorMessage'
import { invalidateAllQueries } from '../lib/queryCache'
import { territoryLabel } from '../lib/territoryOptions'

// The accountant's working screen — her Today, and the owner's /orders page
// (post-sales Step 1, POST-SALES.md §4; brief screen 1). A first draft by
// Claude Code on the owner's word, 2026-12-21; Claude Design will redraw it.
//
// One read (accountant_orders(): order details only, P14) makes three things:
// the summary strip (owner's pick: waiting · booked this month · received this
// month), "Waiting for booking amount" (longest waiting first — the one to
// chase) and "Booked" (latest recorded first, 20 at a time). A row opens the
// order in the side panel (OrderPanel). Laid out like the Estimation
// Executive's Today: a switch between the two lists on a phone, the two side
// by side from 1024px (the shared .vip-e2-seg / .vip-e2-cols classes).

const BOOKED_PAGE = 20

function OrdersBoard({ viewer }) {
  const [phoneList, setPhoneList] = useState('waiting')
  const [shownBooked, setShownBooked] = useState(BOOKED_PAGE)
  const [openId, setOpenId] = useState(null)

  const query = useCachedQuery(['orders', 'accountant'], fetchAccountantOrders)
  const result = query.result
  const rows = useMemo(() => (result && !result.error ? result.data ?? [] : null), [result])
  const loadError = result?.error ? errorMessage(result.error) : null

  const { waiting, booked } = useMemo(() => splitOrders(rows ?? []), [rows])
  const stats = useMemo(() => ordersMonthStats(rows ?? []), [rows])
  // Look the open order up in the latest rows, so the panel shows the fresh
  // copy once a save has refreshed the list.
  const openOrder = openId != null ? (rows ?? []).find((r) => r.order_id === openId) ?? null : null
  const month = new Date().toLocaleDateString('en-IN', { month: 'long' })

  function body(list, kind) {
    if (loadError && rows == null) {
      return (
        <div className="vip-t2-card-pad">
          <p className="vip-error" role="alert">
            Couldn't load the orders: {loadError}
          </p>
          <button type="button" className="vip-t2-link" onClick={() => invalidateAllQueries()}>
            Try again
          </button>
        </div>
      )
    }
    if (rows == null) return <p className="vip-empty vip-t2-card-pad">Loading…</p>
    if (list.length === 0) {
      return (
        <p className="vip-empty vip-t2-card-pad">
          {kind === 'waiting'
            ? 'No won deals waiting. A deal appears here as soon as it is marked Won.'
            : 'No booking amounts recorded yet.'}
        </p>
      )
    }
    const shown = kind === 'booked' ? list.slice(0, shownBooked) : list
    return (
      <>
        <div className="vip-or-rows">
          {shown.map((o) => (
            <button key={o.order_id} type="button" className="vip-or-row" onClick={() => setOpenId(o.order_id)}>
              <span className="vip-or-row-top">
                <span className="vip-or-row-name">{orderLeadName(o)}</span>
                <span className="vip-or-row-amt">
                  {kind === 'waiting' ? formatCurrency(o.order_value) : formatCurrency(o.booking_amount)}
                </span>
              </span>
              <span className="vip-or-row-meta">
                {kind === 'waiting' ? (
                  <>
                    <span>
                      won {orderDay(o.won_at) ?? '—'}
                      {daysAgoLabel(o.won_at) ? ` · ${daysAgoLabel(o.won_at)}` : ''}
                    </span>
                    <span>{o.owner_name ?? 'No salesperson'}</span>
                    <span>{o.office_territory ? territoryLabel(o.office_territory) : 'Office not set'}</span>
                  </>
                ) : (
                  <>
                    <span>{bookingModeLabel(o.booking_mode)}</span>
                    <span>recorded {orderStamp(o.booking_recorded_at) ?? '—'}</span>
                    <span>{o.owner_name ?? 'No salesperson'}</span>
                    {o.booking_corrected_at && <span>corrected</span>}
                  </>
                )}
              </span>
            </button>
          ))}
        </div>
        {kind === 'booked' && list.length > shownBooked && (
          <button type="button" className="vip-t2-more" onClick={() => setShownBooked((n) => n + BOOKED_PAGE)}>
            Show {Math.min(BOOKED_PAGE, list.length - shownBooked)} more
          </button>
        )}
      </>
    )
  }

  function card(key, id, title, list) {
    return (
      <section
        className={`vip-t2-card vip-e2-list${phoneList === key ? '' : ' vip-e2-list-off'}`}
        aria-labelledby={id}
      >
        <div className="vip-t2-card-head">
          <div className="vip-t2-card-title-wrap">
            <h2 className="vip-t2-card-title" id={id}>
              {title}
            </h2>
            {rows != null && <span className="vip-t2-count">{list.length}</span>}
          </div>
          {rows != null && list.length > 0 && (
            <span className="vip-e2-headnote">{key === 'waiting' ? 'longest waiting first' : 'latest first'}</span>
          )}
        </div>
        {body(list, key)}
      </section>
    )
  }

  const tab = (key, label, count) => (
    <button
      type="button"
      className={`vip-seg-btn${phoneList === key ? ' vip-active' : ''}`}
      aria-pressed={phoneList === key}
      onClick={() => setPhoneList(key)}
    >
      {label}
      {rows != null && <span className="vip-t2-count">{count}</span>}
    </button>
  )

  return (
    <>
      <section className="vip-t2-card vip-t2-hero vip-or-month" aria-label="Orders summary">
        <div className="vip-t2-hero-done-label">{month} so far</div>
        <DayKpiStrip
          kpis={[
            { key: 'waiting', label: 'Waiting', value: rows ? stats.waiting : '—', sub: 'for a booking amount' },
            { key: 'booked', label: 'Booked', value: rows ? stats.bookedThisMonth : '—', sub: `in ${month}` },
            {
              key: 'received',
              label: 'Received',
              value: rows ? formatCurrencyCompact(stats.receivedThisMonth) : '—',
              sub: `in ${month}`,
            },
          ]}
        />
      </section>
      <div className="vip-seg vip-e2-seg" aria-label="Show list">
        {tab('waiting', 'Waiting', waiting.length)}
        {tab('booked', 'Booked', booked.length)}
      </div>
      <div className="vip-e2-cols">
        {card('waiting', 'vip-or-waiting-title', 'Waiting for booking amount', waiting)}
        {card('booked', 'vip-or-booked-title', 'Booked', booked)}
      </div>
      {openOrder && <OrderPanel key={openOrder.order_id} order={openOrder} viewer={viewer} onClose={() => setOpenId(null)} />}
    </>
  )
}

export default OrdersBoard
