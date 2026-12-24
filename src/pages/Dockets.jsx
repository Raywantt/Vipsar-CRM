import { useLayoutEffect, useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { DocketForm } from '../components/OrderForms'
import { Fact } from '../components/DocketFacts'
import { fetchDocketQueue } from '../lib/orderQueries'
import { DESK_QUEUE_REFRESH_MS } from '../lib/rfqDesk'
import { errorMessage } from '../lib/errorMessage'
import { orderLeadName, visitDayLabel } from '../lib/orders'
import { territoryLabel } from '../lib/territoryOptions'

// Docket required (owner, 2026-12-24) — the Production Executive's own screen.
// Once an order's final measurement is in she makes the production docket and
// records it here; the deal stays on this list until she submits the form, then
// leaves it and the Estimation Executive is told. The waiting list only (owner's
// choice): order details and what the measurement found — no phone, no lead
// page, no money (docket_queue(), Schema/migration_production_docket.sql).
// Re-asked every minute while on screen, like the desk's queues.

function DocketRow({ row, open, onOpen, onClose, onMade }) {
  const site = [row.site_house_no, row.site_locality, row.site_area].filter(Boolean).join(', ')
  const office = row.office_territory ? territoryLabel(row.office_territory) : null
  return (
    <div className="vip-dk-row">
      <div className="vip-dk-head">
        <div className="vip-dk-who">
          <b className="vip-dk-name">{orderLeadName(row)}</b>
          <span className="vip-or-quiet">{site || '—'}</span>
        </div>
        {!open && (
          <button type="button" className="vip-btn" onClick={onOpen}>
            Make docket
          </button>
        )}
      </div>
      <div className="vip-la-facts">
        <Fact k="Office" v={office} />
        <Fact k="Salesperson" v={row.owner_name} />
        <Fact k="Measured on" v={visitDayLabel(row.measured_on)} />
        <Fact k="Measured by" v={row.measured_by} />
        <Fact k="Windows" v={String(row.windows)} />
        <Fact k="Frost glass" v={row.frost_glass ? 'Yes' : 'No'} />
        <Fact k="Exhaust cut" v={row.exhaust_cut ? 'Yes' : 'No'} />
        <Fact k="Remarks" v={row.remarks} />
      </div>
      {open && (
        <DocketForm orderId={row.order_id} measuredWindows={row.windows} onCancel={onClose} onSaved={(message) => onMade(row, message)} />
      )}
    </div>
  )
}

function Dockets() {
  useBrandV2Page()
  const { employee } = useAuth()
  const [rows, setRows] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [openId, setOpenId] = useState(null)
  const [flash, setFlash] = useState(null)

  // A list the screen edits in place (a made docket takes its row out at once):
  // seeded from the remembered query in a layout effect so it is in the first
  // paint, and re-seeded on every refresh.
  const query = useCachedQuery(['docket', 'queue', employee?.id], fetchDocketQueue, {
    enabled: Boolean(employee?.id),
    refetchInterval: DESK_QUEUE_REFRESH_MS,
  })
  useLayoutEffect(() => {
    const res = query.result
    if (!res) return
    if (res.error) {
      setLoadError(errorMessage(res.error))
      return
    }
    setLoadError(null)
    setRows(res.data ?? [])
  }, [query.result])

  const sorted = useMemo(() => rows ?? [], [rows])

  function made(row, message) {
    setRows((prev) => (prev ?? []).filter((r) => r.order_id !== row.order_id))
    setOpenId(null)
    setFlash(`${orderLeadName(row)}: ${message}`)
  }

  return (
    <div className="vip-wide vip-t2 vip-e2 vip-dk">
      <section className="vip-t2-card" aria-labelledby="vip-dk-title">
        <div className="vip-t2-card-head">
          <div className="vip-t2-card-title-wrap">
            <h2 id="vip-dk-title" className="vip-t2-card-title">
              Docket required
            </h2>
            {rows != null && <span className="vip-t2-count">{rows.length}</span>}
          </div>
          {sorted.length > 0 && <span className="vip-e2-headnote">Oldest measurement first</span>}
        </div>

        {flash && (
          <p className="vip-success vip-t2-card-pad" role="status" aria-live="polite">
            {flash}
          </p>
        )}

        {loadError && rows == null ? (
          <p className="vip-error vip-t2-card-pad" role="alert">
            Couldn't load the list: {loadError}
          </p>
        ) : rows == null ? (
          <p className="vip-empty vip-t2-card-pad">Loading…</p>
        ) : sorted.length === 0 ? (
          <p className="vip-empty vip-t2-card-pad">Nothing waiting. A deal appears here as soon as its final measurement is in.</p>
        ) : (
          <div className="vip-dk-rows">
            {sorted.map((row) => (
              <DocketRow
                key={row.order_id}
                row={row}
                open={openId === row.order_id}
                onOpen={() => {
                  setFlash(null)
                  setOpenId(row.order_id)
                }}
                onClose={() => setOpenId(null)}
                onMade={made}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

export default Dockets
