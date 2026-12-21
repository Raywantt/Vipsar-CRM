import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { DayKpiStrip } from '../components/DayReviewHeader'
import WonOrderPanel from '../components/WonOrderPanel'
import { fetchCoordinatorOrders, fetchSiteEngineers } from '../lib/orderQueries'
import {
  ORDER_DOCUMENTS,
  daysAgoLabel,
  documentReceivedAt,
  isVisitOverdue,
  orderDay,
  orderLeadName,
  splitWonOrders,
  visitDayLabel,
} from '../lib/orders'
import { formatCurrency } from '../lib/format'
import { errorMessage } from '../lib/errorMessage'
import { invalidateAllQueries } from '../lib/queryCache'
import { ROLES } from '../lib/roles'
import { territoryLabel } from '../lib/territoryOptions'

// Won orders — post-sales Step 2 (POST-SALES.md §6), the sales coordinator's
// page (owner's pick, 2026-12-21: a page of its own) and the owner's. A first
// draft by Claude Code; Claude Design will redraw it.
//
// One read (coordinator_orders(): the orders the caller handles, P9) makes
// three lists, the order a won deal moves through:
//   Waiting      — a document or the booking amount is still missing
//   Ready        — everything's in: set the first visit
//   Visit set    — the first visit is planned (soonest first)
// A row opens the order in the side panel (WonOrderPanel), where the
// documents are ticked and the visit set. Laid out like the Estimation
// Executive's Today: a switch between the lists on a phone, side by side from
// 1024px. ?order=<id> opens one straight away (the coordinator's alert lands
// here).

const LISTS = [
  { key: 'waiting', label: 'Waiting', title: 'Waiting for documents', note: 'oldest win first' },
  { key: 'ready', label: 'Ready', title: 'Ready for the first visit', note: 'oldest win first' },
  { key: 'visitSet', label: 'Visit set', title: 'First visit set', note: 'soonest first' },
]

const EMPTY = {
  waiting: 'Nothing waiting. A deal appears here as soon as it is marked Won.',
  ready: 'No order is ready for its first visit yet.',
  visitSet: 'No first visit set yet.',
}

function RowMeta({ order, list }) {
  if (list === 'waiting') {
    const marks = [
      ['Booking amount', Boolean(order.booking_recorded_at)],
      ...ORDER_DOCUMENTS.map((d) => [d.label, Boolean(documentReceivedAt(order, d.key))]),
    ]
    return (
      <span className="vip-wo-marks">
        {marks.map(([label, ok]) => (
          <span key={label} className={ok ? 'vip-wo-mark vip-wo-mark-ok' : 'vip-wo-mark'}>
            <span aria-hidden="true">{ok ? '✓' : '○'}</span> {label}
            <span className="vip-sr-only">{ok ? ' — in' : ' — missing'}</span>
          </span>
        ))}
      </span>
    )
  }
  if (list === 'visitSet') {
    const late = isVisitOverdue(order)
    return (
      <span className={`vip-wo-visitline${late ? ' vip-wo-status-late' : ''}`}>
        {visitDayLabel(order.visit_planned_for)}
        {order.visit_engineer_name ? ` · ${order.visit_engineer_name}` : ''}
        {late ? ' · the day has passed' : ''}
      </span>
    )
  }
  return <span className="vip-wo-visitline vip-wo-status-ok">Everything's in — set the visit</span>
}

function WonOrders() {
  const { employee } = useAuth()
  useBrandV2Page()
  const [searchParams, setSearchParams] = useSearchParams()
  const [phoneList, setPhoneList] = useState('waiting')

  const query = useCachedQuery(['orders', 'coordinator'], fetchCoordinatorOrders)
  const engineersQuery = useCachedQuery(['orders', 'site-engineers'], fetchSiteEngineers)
  const result = query.result
  const rows = useMemo(() => (result && !result.error ? result.data ?? [] : null), [result])
  const loadError = result?.error ? errorMessage(result.error) : null
  const engineers = engineersQuery.result && !engineersQuery.result.error ? engineersQuery.result.data ?? [] : []

  const lists = useMemo(() => splitWonOrders(rows ?? []), [rows])
  const openId = Number(searchParams.get('order')) || null
  const openOrder = openId != null ? (rows ?? []).find((r) => r.order_id === openId) ?? null : null

  function open(id) {
    const next = new URLSearchParams(searchParams)
    next.set('order', String(id))
    setSearchParams(next, { replace: true })
  }
  function close() {
    const next = new URLSearchParams(searchParams)
    next.delete('order')
    setSearchParams(next, { replace: true })
  }

  function body(list, key) {
    if (loadError && rows == null) {
      return (
        <div className="vip-t2-card-pad">
          <p className="vip-error" role="alert">
            Couldn't load the won orders: {loadError}
          </p>
          <button type="button" className="vip-t2-link" onClick={() => invalidateAllQueries()}>
            Try again
          </button>
        </div>
      )
    }
    if (rows == null) return <p className="vip-empty vip-t2-card-pad">Loading…</p>
    if (list.length === 0) return <p className="vip-empty vip-t2-card-pad">{EMPTY[key]}</p>
    return (
      <div className="vip-or-rows">
        {list.map((o) => (
          <button key={o.order_id} type="button" className="vip-or-row" onClick={() => open(o.order_id)}>
            <span className="vip-or-row-top">
              <span className="vip-or-row-name">{orderLeadName(o)}</span>
              <span className="vip-or-row-amt">{formatCurrency(o.order_value)}</span>
            </span>
            <span className="vip-or-row-meta">
              <span>
                won {orderDay(o.won_at) ?? '—'}
                {daysAgoLabel(o.won_at) ? ` · ${daysAgoLabel(o.won_at)}` : ''}
              </span>
              <span>{o.owner_name ?? 'No salesperson'}</span>
              <span>{o.office_territory ? territoryLabel(o.office_territory) : 'Office not set'}</span>
            </span>
            <RowMeta order={o} list={key} />
          </button>
        ))}
      </div>
    )
  }

  const today = new Date()
  const upcoming = lists.visitSet.filter((o) => !isVisitOverdue(o, today)).length

  return (
    <div className="vip-wide vip-t2 vip-e2 vip-or vip-wo">
      <section className="vip-t2-card vip-t2-hero vip-or-month" aria-label="Won orders summary">
        <div className="vip-t2-hero-done-label">Won orders right now</div>
        <DayKpiStrip
          kpis={[
            { key: 'waiting', label: 'Waiting', value: rows ? lists.waiting.length : '—', sub: 'not all in yet' },
            { key: 'ready', label: 'Ready', value: rows ? lists.ready.length : '—', sub: 'for the first visit' },
            { key: 'visits', label: 'Visits set', value: rows ? upcoming : '—', sub: 'today or later' },
          ]}
        />
      </section>

      <div className="vip-seg vip-e2-seg" aria-label="Show list">
        {LISTS.map((l) => (
          <button
            key={l.key}
            type="button"
            className={`vip-seg-btn${phoneList === l.key ? ' vip-active' : ''}`}
            aria-pressed={phoneList === l.key}
            onClick={() => setPhoneList(l.key)}
          >
            {l.label}
            {rows != null && <span className="vip-t2-count">{lists[l.key].length}</span>}
          </button>
        ))}
      </div>

      <div className="vip-e2-cols vip-wo-cols">
        {LISTS.map((l) => (
          <section
            key={l.key}
            className={`vip-t2-card vip-e2-list${phoneList === l.key ? '' : ' vip-e2-list-off'}`}
            aria-labelledby={`vip-wo-${l.key}-title`}
          >
            <div className="vip-t2-card-head">
              <div className="vip-t2-card-title-wrap">
                <h2 className="vip-t2-card-title" id={`vip-wo-${l.key}-title`}>
                  {l.title}
                </h2>
                {rows != null && <span className="vip-t2-count">{lists[l.key].length}</span>}
              </div>
              {rows != null && lists[l.key].length > 1 && <span className="vip-e2-headnote">{l.note}</span>}
            </div>
            {body(lists[l.key], l.key)}
          </section>
        ))}
      </div>

      {openOrder && (
        <WonOrderPanel
          key={openOrder.order_id}
          order={openOrder}
          engineers={engineers}
          isOwnerViewer={employee?.role === ROLES.OWNER}
          onClose={close}
        />
      )}
    </div>
  )
}

export default WonOrders
