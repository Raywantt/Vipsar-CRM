import { useState } from 'react'
import { recordBooking, undoBooking } from '../lib/orderQueries'
import { orderStamp } from '../lib/orders'
import { errorMessage } from '../lib/errorMessage'
import { canRecordBooking, canUndoBooking } from '../lib/roles'

// The booking amount, as one yes: "Did you receive the booking amount?" — the
// one place it is asked, wherever the order is drawn (the Orders screen's panel,
// the accountant's Today and a lead's "After the win"). No figure, mode or note
// is kept any more (owner's ruling, 2026-12-23). A Yes is saved once, with the
// accountant's name and the CRM's own date and time; a No saves nothing, so the
// deal simply keeps waiting. Only an owner can undo a Yes, and only before a
// visit is planned (order_undo_booking). A first draft; Claude Design will
// redraw it.

export function Facts({ rows }) {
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

function BookingQuestion({ order }) {
  const [answer, setAnswer] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  async function handleSave(e) {
    e.preventDefault()
    if (answer !== 'yes') return
    setSaving(true)
    setError(null)
    const { error: err } = await recordBooking(order.order_id)
    setSaving(false)
    if (err) setError(errorMessage(err))
  }

  return (
    <form className="vip-or-form" onSubmit={handleSave} noValidate>
      <div className="vip-field">
        <span id="vip-or-received-q">Did you receive the booking amount?</span>
        <div className="vip-nl-opts" role="group" aria-labelledby="vip-or-received-q">
          {[
            ['yes', 'Yes'],
            ['no', 'No'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`vip-nl-opt${answer === value ? ' vip-nl-opt-on' : ''}`}
              aria-pressed={answer === value}
              onClick={() => setAnswer(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {answer === 'no' && <p className="vip-or-quiet">Nothing is saved. The deal keeps waiting.</p>}
      {error && (
        <p className="vip-error" role="alert">
          {error}
        </p>
      )}
      {answer === 'yes' && (
        <div className="vip-or-foot">
          <p className="vip-or-quiet">The date and time are recorded automatically. Only an owner can undo it after you save.</p>
          <div className="vip-or-foot-btns">
            <button type="submit" className="vip-btn" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}
    </form>
  )
}

// `order` is a board row (boardOrder) or an accountant_orders() row — both carry
// order_id and booking_recorded_at; the board's also lists the visits.
export function BookingBlock({ order, viewer }) {
  const booked = Boolean(order.booking_recorded_at)
  const canRecord = canRecordBooking(viewer?.role)
  const canUndo = canUndoBooking(viewer?.role)
  const [confirming, setConfirming] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [error, setError] = useState(null)

  if (!booked) {
    if (!canRecord) return <span className="vip-or-quiet">Not received yet — the accountant marks it.</span>
    return <BookingQuestion order={order} />
  }

  const stamp = orderStamp(order.booking_recorded_at)
  const by = order.booking_recorded_by_name ?? order.booking_recorded_by
  // The database refuses an undo once a visit exists; hide the button too.
  const hasVisits = (order.order_visits ?? order.visits ?? []).some((v) => v.status !== 'cancelled')

  async function handleUndo() {
    setUndoing(true)
    setError(null)
    const { error: err } = await undoBooking(order.order_id)
    setUndoing(false)
    if (err) setError(errorMessage(err))
    else setConfirming(false)
  }

  return (
    <div>
      <span className="vip-or-quiet vip-wo-status-ok">
        Received{stamp ? ` · ${stamp}` : ''}
        {by && (canRecord || canUndo) ? ` · marked by ${by}` : ''}
      </span>
      {error && (
        <p className="vip-error" role="alert">
          {error}
        </p>
      )}
      {canUndo && !hasVisits && !confirming && (
        <div className="vip-or-foot-btns">
          <button type="button" className="vip-btn vip-la-btn-tint" onClick={() => setConfirming(true)}>
            Undo — not received
          </button>
        </div>
      )}
      {canUndo && confirming && (
        <div className="vip-or-foot">
          <p className="vip-or-quiet">Mark this order as waiting for the booking amount again?</p>
          <div className="vip-or-foot-btns">
            <button type="button" className="vip-btn vip-btn-secondary" onClick={() => setConfirming(false)} disabled={undoing}>
              Keep it
            </button>
            <button type="button" className="vip-btn" onClick={handleUndo} disabled={undoing}>
              {undoing ? 'Saving…' : 'Yes, undo'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
