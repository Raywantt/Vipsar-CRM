import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { DayKpiStrip } from '../components/DayReviewHeader'
import { fetchCoordinatorOrders } from '../lib/orderQueries'
import {
  ORDER_DOCUMENTS,
  daysAgoLabel,
  documentReceivedAt,
  isVisitOverdue,
  orderDay,
  orderLeadName,
  plannedDayFor,
  splitWonOrders,
  visitDayLabel,
} from '../lib/orders'
import { formatCurrency } from '../lib/format'
import { errorMessage } from '../lib/errorMessage'
import { invalidateAllQueries } from '../lib/queryCache'
import { territoryLabel } from '../lib/territoryOptions'

// Won orders (POST-SALES.md §6) — the sales coordinator's and the owner's
// organiser of won deals. A first draft by Claude Code; Claude Design will
// redraw it.
//
// One read (coordinator_orders(): the orders the caller handles, P9) makes four
// lists, the order a won deal moves through:
//   Waiting          — a document or the booking amount is still missing
//   Ready            — everything's in: set the first visit
//   Site visits      — visits under way (no next date first, then soonest)
//   Ready to measure — the last visit found the site ready
// It only organises: a row opens the lead page, where "After the win" holds the
// documents and the visits (owner's ruling P25). A switch between the lists on a
// phone; two by two from 1024px, side by side from 1280px.

const LISTS = [
  { key: 'waiting', label: 'Waiting', title: 'Waiting', note: 'oldest win first' },
  { key: 'ready', label: 'Ready', title: 'Ready for first visit', note: 'oldest win first' },
  { key: 'visits', label: 'Visits', title: 'Site visits', note: 'no date first' },
  { key: 'measure', label: 'Measure', title: 'Ready to measure', note: 'longest first' },
]

const EMPTY = {
  waiting: 'Nothing waiting. A deal appears here as soon as it is marked Won.',
  ready: 'No order is ready for its first visit.',
  visits: 'No site visits under way.',
  measure: 'No site is ready for final measurement yet.',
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
  if (list === 'visits') {
    const day = plannedDayFor(order)
    if (!day) {
      return (
        <span className="vip-wo-visitline vip-wo-status-late">
          {order.next_visit_unknown ? 'No date yet — the client will call' : 'No next visit set'}
        </span>
      )
    }
    const late = isVisitOverdue(order)
    const engineer = order.planned_engineer_name ?? order.visit_engineer_name
    return (
      <span className={`vip-wo-visitline${late ? ' vip-wo-status-late' : ''}`}>
        Visit {order.planned_visit_no ?? 1} · {visitDayLabel(day)}
        {engineer ? ` · ${engineer}` : ''}
        {late ? ' · the day has passed' : ''}
      </span>
    )
  }
  if (list === 'measure') {
    return (
      <span className="vip-wo-visitline vip-wo-status-ok">
        Ready{order.last_done_on ? ` · seen ${visitDayLabel(order.last_done_on)}` : ''}
      </span>
    )
  }
  return <span className="vip-wo-visitline vip-wo-status-ok">Everything's in — set the visit</span>
}

function WonOrders() {
  useBrandV2Page()
  const [phoneList, setPhoneList] = useState('waiting')

  const query = useCachedQuery(['orders', 'coordinator'], fetchCoordinatorOrders)
  const result = query.result
  const rows = useMemo(() => (result && !result.error ? result.data ?? [] : null), [result])
  const loadError = result?.error ? errorMessage(result.error) : null

  const lists = useMemo(() => splitWonOrders(rows ?? []), [rows])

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
          <Link key={o.order_id} to={`/leads/${o.lead_id}`} className="vip-or-row">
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
          </Link>
        ))}
      </div>
    )
  }

  const count = (key) => (rows ? lists[key].length : '—')

  return (
    <div className="vip-wide vip-t2 vip-e2 vip-or vip-wo">
      <section className="vip-t2-card vip-t2-hero vip-or-month" aria-label="Won orders summary">
        <div className="vip-t2-hero-done-label">Won orders right now</div>
        <DayKpiStrip
          kpis={[
            { key: 'waiting', label: 'Waiting', value: count('waiting'), sub: 'not all in yet' },
            { key: 'ready', label: 'Ready', value: count('ready'), sub: 'for the first visit' },
            { key: 'visits', label: 'Site visits', value: count('visits'), sub: 'under way' },
            { key: 'measure', label: 'To measure', value: count('measure'), sub: 'site is ready' },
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
    </div>
  )
}

export default WonOrders
