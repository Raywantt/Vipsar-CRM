import { useState } from 'react'
import { Link } from 'react-router-dom'
import Switch from './Switch'
import { tickOrderDocument, setFirstVisit } from '../lib/orderQueries'
import {
  ORDER_DOCUMENTS,
  daysAgoLabel,
  documentReceivedAt,
  documentReceivedBy,
  hasFirstVisit,
  isVisitOverdue,
  orderDay,
  orderLeadName,
  orderSiteAddress,
  orderStamp,
  visitDayLabel,
  visitGateMissing,
} from '../lib/orders'
import { formatCurrency } from '../lib/format'
import { errorMessage } from '../lib/errorMessage'
import { todayISO } from '../lib/followupDates'
import { territoryLabel } from '../lib/territoryOptions'

// One won order on the coordinator's Won orders page (post-sales Step 2,
// POST-SALES.md §6), in the CRM's side panel (full screen on a phone). A first
// draft by Claude Code on the owner's word; Claude Design will redraw it.
//
// Top to bottom: the order's facts (enough to set up a visit without opening
// the lead — a BDM deal's coordinator can't open it), the booking amount's
// status, the two document ticks (P3), and the first site visit (P4: only once
// both documents and the booking amount are in). Every write is a SECURITY
// DEFINER function that re-checks who may make it; supabaseFetch drops the
// remembered reads after it, so the list behind the panel refreshes itself.

function Facts({ rows }) {
  return (
    <div className="vip-la-facts">
      {rows
        .filter(([, v]) => v != null && v !== '')
        .map(([k, v]) => (
          <div key={k} className="vip-la-fact">
            <span className="vip-la-fact-k">{k}</span>
            <span className="vip-la-fact-v">{v}</span>
          </div>
        ))}
    </div>
  )
}

function DocumentRow({ order, doc, locked }) {
  const at = documentReceivedAt(order, doc.key)
  const by = documentReceivedBy(order, doc.key)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  async function toggle(e) {
    const received = e.target.checked
    setSaving(true)
    setError(null)
    const { error: err } = await tickOrderDocument(order.order_id, doc.key, received)
    setSaving(false)
    if (err) setError(errorMessage(err))
  }

  return (
    <div className="vip-wo-doc">
      <div className="vip-wo-doc-text">
        <span className="vip-wo-doc-name">{doc.label}</span>
        <span className="vip-wo-doc-sub">
          {at ? `Received${by ? ` · ticked by ${by}` : ''} · ${orderStamp(at) ?? ''}` : 'Not received yet'}
        </span>
        {error && (
          <span className="vip-error" role="alert">
            {error}
          </span>
        )}
      </div>
      <Switch checked={Boolean(at)} disabled={saving || (locked && Boolean(at))} onChange={toggle} label={doc.label} />
    </div>
  )
}

function VisitForm({ order, engineers, onSaved }) {
  const visitSet = hasFirstVisit(order)
  const [date, setDate] = useState(visitSet ? order.visit_planned_for : '')
  const [engineerId, setEngineerId] = useState(visitSet ? order.visit_engineer_id : null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const today = todayISO()
  const changed = !visitSet || date !== order.visit_planned_for || engineerId !== order.visit_engineer_id
  const valid = Boolean(date) && date >= today && engineerId != null
  const engineerName = engineers.find((e) => e.id === engineerId)?.name

  async function handleSave(e) {
    e.preventDefault()
    if (!valid || !changed) return
    setSaving(true)
    setError(null)
    onSaved(null)
    const { error: err } = await setFirstVisit(order.order_id, date, engineerId)
    setSaving(false)
    if (err) {
      setError(errorMessage(err))
      return
    }
    // Held by the panel: the refreshed row re-keys (remounts) this form.
    onSaved(
      `${visitSet ? 'Visit changed' : 'First visit set'} — ${visitDayLabel(date)}${engineerName ? ` with ${engineerName}` : ''}. ` +
        `${order.owner_name ?? 'The sales exec'} has been told.`
    )
  }

  return (
    <form className="vip-or-form" onSubmit={handleSave} noValidate>
      <div className="vip-field">
        <label htmlFor="vip-wo-date">Visit date *</label>
        <input
          id="vip-wo-date"
          className="vip-input"
          type="date"
          min={today}
          value={date ?? ''}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="vip-field">
        <span>Site engineer *</span>
        {engineers.length === 0 ? (
          <p className="vip-or-quiet">The site engineer list couldn't be loaded.</p>
        ) : (
          <div className="vip-nl-opts" role="group" aria-label="Site engineer">
            {engineers.map((eng) => (
              <button
                key={eng.id}
                type="button"
                className={`vip-nl-opt${engineerId === eng.id ? ' vip-nl-opt-on' : ''}`}
                aria-pressed={engineerId === eng.id}
                onClick={() => setEngineerId(eng.id)}
              >
                {eng.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <Facts rows={[['With', order.owner_name ? `${order.owner_name} (the sales exec on this deal)` : '—']]} />
      {error && (
        <p className="vip-error" role="alert">
          {error}
        </p>
      )}
      <div className="vip-or-foot">
        <p className="vip-or-quiet">
          {visitSet
            ? 'Changing the date or the engineer tells the sales exec again.'
            : 'The sales exec is told as soon as you set it.'}
        </p>
        <div className="vip-or-foot-btns">
          <button type="submit" className="vip-btn" disabled={!valid || !changed || saving}>
            {saving ? 'Saving…' : visitSet ? 'Save changes' : 'Set first visit'}
          </button>
        </div>
      </div>
    </form>
  )
}

function WonOrderPanel({ order, engineers, isOwnerViewer, onClose }) {
  const missing = visitGateMissing(order)
  const visitSet = hasFirstVisit(order)
  const won = orderDay(order.won_at)
  const ago = daysAgoLabel(order.won_at)
  const address = orderSiteAddress(order)
  const mobile = order.party_mobile?.trim() || null
  const [visitNote, setVisitNote] = useState(null)

  return (
    <>
      <div className="vip-dd-backdrop" onClick={onClose} />
      <div className="vip-dd-panel vip-or-panel vip-wo-panel" role="dialog" aria-modal="true" aria-labelledby="vip-wo-panel-title">
        <div className="vip-dd-head">
          <div className="vip-dd-head-text">
            <span className="vip-dd-eyebrow">Won order #{order.order_id}</span>
            <h2 className="vip-dd-title" id="vip-wo-panel-title">
              {orderLeadName(order)}
            </h2>
          </div>
          <button type="button" className="vip-dd-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <section className="vip-or-card" aria-label="The order">
          <Facts
            rows={[
              ['Mobile', mobile ? <a key="tel" href={`tel:${mobile}`}>{mobile}</a> : 'Not on file'],
              ['Site', address ?? 'No address on file'],
              ['Sales exec', order.owner_name ?? '—'],
              ['Office', order.office_territory ? territoryLabel(order.office_territory) : 'Not set'],
              ['Won', won ? `${won}${ago ? ` · ${ago}` : ''}` : '—'],
              ['Order value', order.order_value != null ? `${formatCurrency(order.order_value)} (current)` : '—'],
            ]}
          />
          {order.can_open_lead && (
            <Link to={`/leads/${order.lead_id}`} className="vip-t2-link vip-wo-open">
              Open the lead ›
            </Link>
          )}
        </section>

        <section className="vip-or-card" aria-labelledby="vip-wo-token-title">
          <h3 className="vip-or-card-title" id="vip-wo-token-title">
            Booking amount
          </h3>
          <p className={order.booking_recorded_at ? 'vip-wo-status vip-wo-status-ok' : 'vip-wo-status'}>
            {order.booking_recorded_at
              ? `Received${isOwnerViewer && order.booking_amount != null ? ` · ${formatCurrency(order.booking_amount)}` : ''} · recorded ${orderStamp(order.booking_recorded_at)}`
              : 'Not recorded yet — the accountant records it when the exec hands it over.'}
          </p>
        </section>

        <section className="vip-or-card" aria-labelledby="vip-wo-docs-title">
          <h3 className="vip-or-card-title" id="vip-wo-docs-title">
            Documents from the sales exec
          </h3>
          {ORDER_DOCUMENTS.map((doc) => (
            <DocumentRow
              key={`${doc.key}-${documentReceivedAt(order, doc.key) ?? 'none'}`}
              order={order}
              doc={doc}
              locked={visitSet}
            />
          ))}
          {visitSet && <p className="vip-or-quiet">The first visit is set, so a ticked document can't be unticked.</p>}
        </section>

        <section className="vip-or-card" aria-labelledby="vip-wo-visit-title">
          <h3 className="vip-or-card-title" id="vip-wo-visit-title">
            First site visit
          </h3>
          {visitSet && (
            <p className={`vip-wo-status${isVisitOverdue(order) ? ' vip-wo-status-late' : ' vip-wo-status-ok'}`}>
              {visitDayLabel(order.visit_planned_for)}
              {order.visit_engineer_name ? ` · ${order.visit_engineer_name}` : ''}
              {order.visit_exec_name ? ` and ${order.visit_exec_name}` : ''}
              {isVisitOverdue(order) ? ' · the day has passed' : ''}
            </p>
          )}
          {visitNote && (
            <p className="vip-wo-saved" role="status">
              {visitNote}
            </p>
          )}
          {missing.length > 0 ? (
            <p className="vip-or-quiet">It can be set once these are in: {missing.join(', ')}.</p>
          ) : (
            <VisitForm
              key={`${order.visit_id ?? 'new'}-${order.visit_planned_for ?? ''}-${order.visit_engineer_id ?? ''}`}
              order={order}
              engineers={engineers}
              onSaved={setVisitNote}
            />
          )}
        </section>
      </div>
    </>
  )
}

export default WonOrderPanel
