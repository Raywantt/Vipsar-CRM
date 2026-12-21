import { useState } from 'react'
import NumPadInput from './NumPadInput'
import { LaIcon } from './LogActivityIcons'
import { recordBooking, correctBooking } from '../lib/orderQueries'
import {
  BOOKING_MODES,
  bookingInputError,
  bookingModeLabel,
  daysAgoLabel,
  isBooked,
  orderDay,
  orderLeadName,
  orderStamp,
  parseBookingAmount,
} from '../lib/orders'
import { formatCurrency } from '../lib/format'
import { errorMessage } from '../lib/errorMessage'
import { canCorrectBooking } from '../lib/roles'
import { territoryLabel } from '../lib/territoryOptions'

// One order, in the CRM's side panel (full screen on a phone) — post-sales
// Step 1 (POST-SALES.md §4; brief screens 2 and 3). A first draft built by
// Claude Code on the owner's word (2026-12-21: "make the screens, Claude
// Design will make them better later").
//
// A waiting order opens straight on the Record form. A booked one opens on
// its facts; an OWNER also gets "Correct" (P13), which opens the same form
// pre-filled. The accountant never sees a way into the lead (P14): every fact
// here comes from accountant_orders(), nothing links anywhere.
//
// The date and time are never typed: order_record_booking() stamps them. A
// save goes through supabaseFetch, which drops every remembered read after a
// writing RPC, so the lists behind the panel refresh on their own.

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

function orderFacts(order) {
  const won = orderDay(order.won_at)
  const ago = daysAgoLabel(order.won_at)
  return [
    ['Client', orderLeadName(order)],
    // P12: the lead's current figure, which can still change until dispatch.
    ['Order value', order.order_value != null ? `${formatCurrency(order.order_value)} (current)` : '—'],
    ['Won', won ? `${won}${ago ? ` · ${ago}` : ''}` : '—'],
    ['Salesperson', order.owner_name ?? '—'],
    ['Office', order.office_territory ? territoryLabel(order.office_territory) : 'Not set'],
  ]
}

function BookingForm({ order, correcting, onCancel, onSaved }) {
  const [amount, setAmount] = useState(correcting ? String(Number(order.booking_amount)) : '')
  const [mode, setMode] = useState(correcting ? order.booking_mode : null)
  const [note, setNote] = useState(correcting ? order.booking_note ?? '' : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const parsed = parseBookingAmount(amount)
  const valid = bookingInputError({ amount, mode }) == null
  const label = correcting
    ? 'Save correction'
    : parsed != null
      ? `Record ${formatCurrency(parsed)}`
      : 'Record booking amount'

  async function handleSave(e) {
    e.preventDefault()
    const problem = bookingInputError({ amount, mode })
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError(null)
    const save = correcting ? correctBooking : recordBooking
    const { data, error: err } = await save(order.order_id, { amount, mode, note })
    setSaving(false)
    if (err) {
      setError(errorMessage(err))
      return
    }
    onSaved(data)
  }

  return (
    <form className="vip-or-form" onSubmit={handleSave} noValidate>
      <div className="vip-field">
        <label htmlFor="vip-or-amount">
          Booking amount (₹) *
        </label>
        <NumPadInput
          id="vip-or-amount"
          className="vip-input"
          type="text"
          variant="decimal"
          label="Booking amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          autoComplete="off"
        />
      </div>
      <div className="vip-field">
        <span>How it was paid *</span>
        <div className="vip-nl-opts" role="group" aria-label="How it was paid">
          {BOOKING_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              className={`vip-nl-opt${mode === m.value ? ' vip-nl-opt-on' : ''}`}
              aria-pressed={mode === m.value}
              onClick={() => setMode(m.value)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div className="vip-field">
        <label htmlFor="vip-or-note">
          Note
        </label>
        <input
          id="vip-or-note"
          className="vip-input"
          type="text"
          value={note}
          maxLength={200}
          placeholder="Cheque number, where it was paid…"
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {error && (
        <p className="vip-error" role="alert">
          {error}
        </p>
      )}
      <div className="vip-or-foot">
        <p className="vip-or-quiet">
          {correcting
            ? 'The original time stays; the correction is stamped with today’s date and time.'
            : 'The date and time are recorded automatically. Only an owner can change it after you save.'}
        </p>
        <div className="vip-or-foot-btns">
          {onCancel && (
            <button type="button" className="vip-btn vip-la-btn-quiet" onClick={onCancel} disabled={saving}>
              Cancel
            </button>
          )}
          <button type="submit" className="vip-btn" disabled={!valid || saving}>
            {saving ? 'Saving…' : label}
          </button>
        </div>
      </div>
    </form>
  )
}

function Saved({ order, saved, correcting, onClose }) {
  const at = correcting ? saved?.booking_corrected_at : saved?.booking_recorded_at
  return (
    <div className="vip-la-done vip-or-done">
      <div className="vip-la-done-top" role="status" aria-live="polite">
        <span className="vip-la-done-ic">
          <LaIcon name="check" size={26} strokeWidth={2.4} />
        </span>
        <div className="vip-la-done-t">{correcting ? 'Correction saved' : 'Booking amount recorded'}</div>
        <div className="vip-la-done-s">
          {orderLeadName(order)}
          {orderStamp(at) ? ` · ${orderStamp(at)}` : ''}
        </div>
      </div>
      <Facts
        rows={[
          ['Amount', formatCurrency(saved?.booking_amount)],
          ['Paid by', bookingModeLabel(saved?.booking_mode)],
          ['Note', saved?.booking_note],
        ]}
      />
      <p className="vip-la-done-note">
        {correcting
          ? 'The order keeps its original recorded time.'
          : 'The order is now with estimation. Only an owner can change this amount.'}
      </p>
      <div className="vip-la-done-btns">
        <button type="button" className="vip-btn vip-la-btn-tint" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  )
}

function OrderPanel({ order, viewer, onClose }) {
  const booked = isBooked(order)
  const canCorrect = canCorrectBooking(viewer?.role)
  const [correcting, setCorrecting] = useState(false)
  const [saved, setSaved] = useState(null)

  const showForm = !saved && (!booked || correcting)
  const title = saved ? 'Order' : booked ? (correcting ? 'Correct the booking amount' : 'Booked order') : 'Record booking amount'

  return (
    <>
      <div className="vip-dd-backdrop" onClick={onClose} />
      <div className="vip-dd-panel vip-or-panel" role="dialog" aria-modal="true" aria-labelledby="vip-or-panel-title">
        <div className="vip-dd-head">
          <div className="vip-dd-head-text">
            <span className="vip-dd-eyebrow">Order #{order.order_id}</span>
            <h2 className="vip-dd-title" id="vip-or-panel-title">
              {title}
            </h2>
          </div>
          <button type="button" className="vip-dd-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {saved ? (
          <Saved order={order} saved={saved} correcting={correcting} onClose={onClose} />
        ) : (
          <>
            <section className="vip-or-card" aria-label="The order">
              <Facts rows={orderFacts(order)} />
            </section>

            {booked && !correcting && (
              <section className="vip-or-card" aria-labelledby="vip-or-token-title">
                <h3 className="vip-or-card-title" id="vip-or-token-title">
                  Booking amount
                </h3>
                <Facts
                  rows={[
                    ['Amount', formatCurrency(order.booking_amount)],
                    ['Paid by', bookingModeLabel(order.booking_mode)],
                    ['Note', order.booking_note],
                    [
                      'Recorded',
                      `${order.booking_recorded_by ? `by ${order.booking_recorded_by}` : ''}${
                        orderStamp(order.booking_recorded_at) ? ` on ${orderStamp(order.booking_recorded_at)}` : ''
                      }`.trim() || '—',
                    ],
                    [
                      'Corrected',
                      order.booking_corrected_at
                        ? `${order.booking_corrected_by ? `by ${order.booking_corrected_by} ` : ''}on ${orderStamp(order.booking_corrected_at)}`
                        : null,
                    ],
                  ]}
                />
                {canCorrect ? (
                  <div className="vip-or-foot-btns">
                    <button type="button" className="vip-btn vip-la-btn-tint" onClick={() => setCorrecting(true)}>
                      Correct
                    </button>
                  </div>
                ) : (
                  <p className="vip-or-quiet">Only an owner can change this.</p>
                )}
              </section>
            )}

            {showForm && (
              <BookingForm
                key={correcting ? 'correct' : 'record'}
                order={order}
                correcting={correcting}
                onCancel={correcting ? () => setCorrecting(false) : null}
                onSaved={setSaved}
              />
            )}
          </>
        )}
      </div>
    </>
  )
}

export default OrderPanel
