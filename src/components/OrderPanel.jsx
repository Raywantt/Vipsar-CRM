import { BookingBlock, Facts } from './BookingBlock'
import {
  daysAgoLabel,
  isBooked,
  orderDay,
  orderLeadName,
} from '../lib/orders'
import { formatCurrency } from '../lib/format'
import { territoryLabel } from '../lib/territoryOptions'

// One order, in the CRM's side panel (full screen on a phone) — post-sales
// Step 1 (POST-SALES.md §4; brief screens 2 and 3). A first draft built by
// Claude Code on the owner's word (2026-12-21: "make the screens, Claude
// Design will make them better later").
//
// A waiting order opens on the one question "Did you receive the booking
// amount?" (BookingBlock); a booked one shows when it was marked, and an OWNER
// can undo it. The accountant never sees a way into the lead (P14): every fact
// here comes from accountant_orders(), nothing links anywhere.
//
// The date and time are never typed: order_record_booking() stamps them. A
// save goes through supabaseFetch, which drops every remembered read after a
// writing RPC, so the lists behind the panel refresh on their own.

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

function OrderPanel({ order, viewer, onClose }) {
  const booked = isBooked(order)
  const title = booked ? 'Booked order' : 'Booking amount'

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

        <section className="vip-or-card" aria-label="The order">
          <Facts rows={orderFacts(order)} />
        </section>

        <section className="vip-or-card" aria-labelledby="vip-or-token-title">
          <h3 className="vip-or-card-title" id="vip-or-token-title">
            Booking amount
          </h3>
          <BookingBlock order={order} viewer={viewer} />
        </section>
      </div>
    </>
  )
}

export default OrderPanel
