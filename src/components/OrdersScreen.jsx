import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useCachedQuery } from '../hooks/useCachedQuery'
import OrdersSidePanel from './OrdersSidePanel'
import { fetchOrdersBoard } from '../lib/orderQueries'
import {
  BOARD_STALE_MS,
  ORDER_PHASES,
  ORDER_STAGES,
  currentStepText,
  docketPhaseOf,
  filterOrders,
  officeOptions,
  orderPhase,
  orderStagesFor,
  ownerOptions,
  phaseLabel,
  postSalesRows,
  productionRows,
  progressMarks,
  sortOrders,
  sortProductionRows,
} from '../lib/ordersBoard'
import { daysAgoLabel, orderDay, orderLeadName, orderSiteAddress, visitDayLabel } from '../lib/orders'
import { docketSummary } from '../lib/docket'
import { formatCurrency } from '../lib/format'
import { errorMessage } from '../lib/errorMessage'
import { invalidateAllQueries } from '../lib/queryCache'
import { territoryLabel } from '../lib/territoryOptions'

// The one Orders screen (POST-SALES.md section 7, P28-P31), the same for every
// role. A toggle across the top for the stage of a won deal (only stages that
// are built are on it), then one table: a row per order with where it stands
// and its progress so far, a search box and filters. A row opens the order in
// a side panel holding the same section the lead page shows (P30).
//
// One read, orders_board(): the database sends each role its own orders and its
// own fields. The accountant's rows carry no documents, visits or mobile
// number, and the screen simply has nothing to draw there. A first draft;
// Claude Design will redraw it.

const NO_ROWS = []
const NO_PHASES = []
const SHORT = { booking: 'Booking', documents: 'Documents', visits: 'Visits', measure: 'Measurement' }

function Marks({ row }) {
  return (
    <span className="vip-ob-marks">
      {progressMarks(row).map((m) => (
        <span key={m.key} className={`vip-ob-mark vip-ob-mark-${m.state}`}>
          <span aria-hidden="true">{m.state === 'done' ? '✓' : '○'}</span> {SHORT[m.key]}
          {m.detail ? ` ${m.detail}` : ''}
          <span className="vip-sr-only">{m.state === 'done' ? ' — done' : ' — not yet'}</span>
        </span>
      ))}
    </span>
  )
}

function ClientCell({ row, onOpen }) {
  return (
    <td data-label="Client" className="vip-ob-client">
      <button type="button" className="vip-ob-open" onClick={() => onOpen(row.order_id)}>
        <span className="vip-ob-name">{orderLeadName(row)}</span>
        {orderSiteAddress(row) && <span className="vip-ob-site">{orderSiteAddress(row)}</span>}
      </button>
    </td>
  )
}

function OrdersScreen() {
  const { employee } = useAuth()
  const [params, setParams] = useSearchParams()
  const stages = orderStagesFor(employee?.role)
  const [stage, setStage] = useState(stages[0]?.key ?? ORDER_STAGES[0].key)

  const [search, setSearch] = useState('')
  const [phase, setPhase] = useState('')
  const [owner, setOwner] = useState('')
  const [office, setOffice] = useState('')

  const query = useCachedQuery(['orders', 'board'], fetchOrdersBoard, { staleTime: BOARD_STALE_MS })
  const result = query.result
  const rows = useMemo(() => (result && !result.error ? result.data ?? NO_ROWS : null), [result])
  const loadError = result?.error ? errorMessage(result.error) : null

  const everything = rows ?? NO_ROWS
  // The Production tab (owner, 2026-12-24) lists the orders whose final
  // measurement is in; the other tab lists every order.
  const isProduction = stage === 'production'
  const production = useMemo(() => productionRows(everything), [everything])
  const postSales = useMemo(() => postSalesRows(everything), [everything])
  const all = isProduction ? production : postSales
  const phaseOf = isProduction ? docketPhaseOf : orderPhase
  // Production has no step chips: its two sections say it (owner, 2026-12-24).
  const phaseList = isProduction ? NO_PHASES : ORDER_PHASES
  const counts = useMemo(() => {
    const c = Object.fromEntries(phaseList.map((p) => [p.key, 0]))
    for (const r of all) c[phaseOf(r)] += 1
    return c
  }, [all, phaseList, phaseOf])
  const shown = useMemo(() => {
    const kept = filterOrders(all, { search, phase, owner, office, phaseOf })
    return isProduction ? sortProductionRows(kept) : sortOrders(kept)
  }, [all, search, phase, owner, office, phaseOf, isProduction])
  // sortProductionRows puts the waiting ones first, then the made ones.
  const pendingDockets = useMemo(() => (isProduction ? shown.filter((r) => docketPhaseOf(r) === 'waiting') : NO_ROWS), [shown, isProduction])
  const doneDockets = useMemo(() => (isProduction ? shown.filter((r) => docketPhaseOf(r) === 'made') : NO_ROWS), [shown, isProduction])
  const owners = useMemo(() => ownerOptions(all), [all])
  const offices = useMemo(() => officeOptions(all), [all])
  const phases = phaseList.filter((p) => counts[p.key] > 0)
  const filtered = Boolean(search.trim() || phase || owner || office)

  // The open order lives in the address (?order=<id>), so Back closes it and a
  // link opens it; it is read from the rows, so a change refreshes the panel.
  const openId = Number(params.get('order')) || null
  const openRow = openId ? everything.find((r) => r.order_id === openId) ?? null : null
  function openOrder(id) {
    const next = new URLSearchParams(params)
    next.set('order', String(id))
    setParams(next)
  }
  function closeOrder() {
    const next = new URLSearchParams(params)
    next.delete('order')
    setParams(next, { replace: true })
  }

  function clearFilters() {
    setSearch('')
    setPhase('')
    setOwner('')
    setOffice('')
  }

  return (
    <div className="vip-wide vip-t2 vip-e2 vip-or vip-ob">
      <div className="vip-seg vip-ob-stages" role="group" aria-label="Stage of a won deal">
        {stages.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`vip-seg-btn${stage === s.key ? ' vip-active' : ''}`}
            aria-pressed={stage === s.key}
            onClick={() => {
              setStage(s.key)
              setPhase('')
            }}
          >
            {s.label}
            {rows != null && <span className="vip-t2-count">{s.key === 'production' ? production.length : postSales.length}</span>}
          </button>
        ))}
      </div>

      <section className="vip-t2-card vip-ob-card" aria-label={ORDER_STAGES.find((s) => s.key === stage)?.label}>
        {phases.length > 0 && (
          <div className="vip-ob-steps" role="group" aria-label="Filter by step">
            <button
              type="button"
              className={`vip-nl-opt${phase === '' ? ' vip-nl-opt-on' : ''}`}
              aria-pressed={phase === ''}
              onClick={() => setPhase('')}
            >
              All {all.length}
            </button>
            {phases.map((p) => (
              <button
                key={p.key}
                type="button"
                className={`vip-nl-opt${phase === p.key ? ' vip-nl-opt-on' : ''}`}
                aria-pressed={phase === p.key}
                onClick={() => setPhase(phase === p.key ? '' : p.key)}
              >
                {p.label} {counts[p.key]}
              </button>
            ))}
          </div>
        )}

        <div className="vip-ob-filters">
          <input
            className="vip-input vip-ob-search"
            type="search"
            value={search}
            placeholder="Search client, site, salesperson, mobile…"
            aria-label="Search orders"
            onChange={(e) => setSearch(e.target.value)}
          />
          {owners.length > 1 && (
            <select className="vip-input" aria-label="Salesperson" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">All salespeople</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          )}
          {offices.length > 1 && (
            <select className="vip-input" aria-label="Office" value={office} onChange={(e) => setOffice(e.target.value)}>
              <option value="">All offices</option>
              {offices.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
          {filtered && (
            <button type="button" className="vip-t2-link" onClick={clearFilters}>
              Clear
            </button>
          )}
        </div>

        {loadError && rows == null ? (
          <div className="vip-t2-card-pad">
            <p className="vip-error" role="alert">
              Couldn't load the orders: {loadError}
            </p>
            <button type="button" className="vip-t2-link" onClick={() => invalidateAllQueries()}>
              Try again
            </button>
          </div>
        ) : rows == null ? (
          <p className="vip-empty vip-t2-card-pad">Loading…</p>
        ) : isProduction && production.length === 0 ? (
          <p className="vip-empty vip-t2-card-pad">Nothing here yet. A deal appears as soon as its final measurement is in.</p>
        ) : rows.length === 0 ? (
          <p className="vip-empty vip-t2-card-pad">No won deals yet. A deal appears here as soon as it is marked Won.</p>
        ) : isProduction ? (
          <div className="vip-ob-split">
            <div className="vip-ob-sec">
              <h3 className="vip-ob-sec-head">
                Docket pending <span className="vip-t2-count">{pendingDockets.length}</span>
              </h3>
              {pendingDockets.length === 0 ? (
                <p className="vip-empty vip-t2-card-pad">{filtered ? 'No order matches.' : 'No docket is waiting.'}</p>
              ) : (
                <table className="vip-ob-table">
                  <thead>
                    <tr>
                      <th scope="col">Client</th>
                      <th scope="col">Salesperson</th>
                      <th scope="col">Office</th>
                      <th scope="col">Measured</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingDockets.map((r) => (
                      <tr key={r.order_id} className={`vip-ob-row${openId === r.order_id ? ' vip-ob-row-open' : ''}`}>
                        <ClientCell row={r} onOpen={openOrder} />
                        <td data-label="Salesperson">{r.owner_name ?? '—'}</td>
                        <td data-label="Office">{r.office_territory ? territoryLabel(r.office_territory) : '—'}</td>
                        <td data-label="Measured">
                          <span className="vip-ob-cell">
                            {visitDayLabel(r.measurement?.measured_on) ?? '—'}
                            <span className="vip-ob-sub"> · {r.measurement?.windows} windows</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="vip-ob-sec">
              <h3 className="vip-ob-sec-head">
                Docket completed <span className="vip-t2-count">{doneDockets.length}</span>
              </h3>
              {doneDockets.length === 0 ? (
                <p className="vip-empty vip-t2-card-pad">{filtered ? 'No order matches.' : 'No docket has been made yet.'}</p>
              ) : (
                <table className="vip-ob-table">
                  <thead>
                    <tr>
                      <th scope="col">Client</th>
                      <th scope="col">Salesperson</th>
                      <th scope="col">Office</th>
                      <th scope="col">Production docket</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doneDockets.map((r) => (
                      <tr key={r.order_id} className={`vip-ob-row${openId === r.order_id ? ' vip-ob-row-open' : ''}`}>
                        <ClientCell row={r} onOpen={openOrder} />
                        <td data-label="Salesperson">{r.owner_name ?? '—'}</td>
                        <td data-label="Office">{r.office_territory ? territoryLabel(r.office_territory) : '—'}</td>
                        <td data-label="Production docket" className="vip-ob-step">
                          <span className="vip-ob-stepwrap">
                            <span className="vip-ob-steptext">{docketSummary(r.docket)}</span>
                            <span className="vip-ob-sub">
                              Made {orderDay(r.docket?.made_at) ?? '—'}
                              {r.docket?.maker?.name ? ` · ${r.docket.maker.name}` : ''}
                            </span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ) : postSales.length === 0 ? (
          <p className="vip-empty vip-t2-card-pad">No order is waiting for its final measurement.</p>
        ) : shown.length === 0 ? (
          <p className="vip-empty vip-t2-card-pad">No order matches.</p>
        ) : (
          <table className="vip-ob-table">
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col">Salesperson</th>
                <th scope="col">Office</th>
                <th scope="col" className="vip-ob-num">Order value</th>
                <th scope="col">Won</th>
                <th scope="col">Progress</th>
                <th scope="col">Current step</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr
                  key={r.order_id}
                  className={`vip-ob-row${openId === r.order_id ? ' vip-ob-row-open' : ''}`}
                >
                  <td data-label="Client" className="vip-ob-client">
                    <button type="button" className="vip-ob-open" onClick={() => openOrder(r.order_id)}>
                      <span className="vip-ob-name">{orderLeadName(r)}</span>
                      {orderSiteAddress(r) && <span className="vip-ob-site">{orderSiteAddress(r)}</span>}
                    </button>
                  </td>
                  <td data-label="Salesperson">{r.owner_name ?? '—'}</td>
                  <td data-label="Office">{r.office_territory ? territoryLabel(r.office_territory) : '—'}</td>
                  <td data-label="Order value" className="vip-ob-num">{formatCurrency(r.order_value)}</td>
                  <td data-label="Won">
                    <span className="vip-ob-cell">
                      {orderDay(r.won_at) ?? '—'}
                      {daysAgoLabel(r.won_at) ? <span className="vip-ob-sub"> · {daysAgoLabel(r.won_at)}</span> : null}
                    </span>
                  </td>
                  <td data-label="Progress">
                    <Marks row={r} />
                  </td>
                  <td data-label="Current step" className="vip-ob-step">
                    <span className="vip-ob-stepwrap">
                      <span className={`vip-ob-phase vip-ob-phase-${orderPhase(r)}`}>{phaseLabel(orderPhase(r))}</span>
                      {currentStepText(r) !== phaseLabel(orderPhase(r)) && (
                        <span className="vip-ob-steptext">{currentStepText(r)}</span>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {openRow && <OrdersSidePanel row={openRow} viewer={employee} onClose={closeOrder} />}
    </div>
  )
}

export default OrdersScreen
