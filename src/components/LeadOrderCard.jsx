import { useEffect, useRef, useState } from 'react'
import { BookingBlock } from './BookingBlock'
import { cancelVisit } from '../lib/orderQueries'
import { errorMessage } from '../lib/errorMessage'
import { DocumentRow, FirstVisitForm, MeasurementForm, NextVisitForm, RecordVisitForm } from './OrderForms'
import {
  ORDER_DOCUMENTS,
  civilReadyLabel,
  daysFromFirstVisit,
  journeySteps,
  orderNextStep,
  orderStamp,
  plannedVisit,
  visitDayLabel,
  visitGateMissing,
  visitList,
} from '../lib/orders'
import { canHandleOrders } from '../lib/roles'
import { currentStepText } from '../lib/ordersBoard'

// "After the win" — the whole post-sales journey of a won lead, on the lead
// page (owner's rulings P25-P27, POST-SALES.md): the next step, then booking
// amount, documents, site visits and "ready for final measurement". Everyone
// who can open the lead reads it; only the order's handler (its coordinator or
// an owner) gets controls. The booking step is a plain "received" (no figure
// is kept). A first draft; Claude Design will redraw it.

const ACTIONS = {
  first_visit: { label: 'Set first visit', form: { type: 'first' } },
  record: { label: 'Record visit' },
  next: { label: 'Set next visit', form: { type: 'next' } },
  measure: { label: 'Record final measurement', form: { type: 'measure' } },
}

function Fact({ k, v }) {
  if (!v) return null
  return (
    <div className="vip-la-fact">
      <span className="vip-la-fact-k">{k}</span>
      <span className="vip-la-fact-v">{v}</span>
    </div>
  )
}

function VisitCard({ visit, canHandle, onRecord, onChange, onCancelVisit, children }) {
  const planned = visit.status === 'planned'
  const [confirming, setConfirming] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState(null)

  async function cancel() {
    setCancelling(true)
    setError(null)
    const message = await onCancelVisit(visit)
    setCancelling(false)
    if (message) setError(message)
  }

  const who = [visit.site_engineers?.name, visit.exec?.name].filter(Boolean).join(' with ')
  return (
    <div className="vip-aw-visit">
      <div className="vip-aw-visit-head">
        <b>Visit {visit.visit_no}</b>
        <span className="vip-aw-when">
          {planned ? `Planned · ${visitDayLabel(visit.planned_for)}` : visitDayLabel(visit.done_on)}
        </span>
      </div>
      {who && <span className="vip-or-quiet">{who}</span>}
      {!planned && (
        <div className="vip-la-facts">
          <Fact k="Site stage" v={visit.site_stage_found} />
          <Fact k="Civil work ready" v={visit.civil_ready ? civilReadyLabel(visit.civil_ready) : null} />
          <Fact k="Points to fix" v={visit.points_to_fix} />
          <Fact k="Ready to measure" v={visit.ready_for_measurement == null ? null : visit.ready_for_measurement ? 'Yes' : 'No'} />
          <Fact k="Remarks" v={visit.remarks} />
          <Fact
            k="Recorded"
            v={visit.recorded_at ? [visit.recorder?.name, orderStamp(visit.recorded_at)].filter(Boolean).join(' · ') : null}
          />
        </div>
      )}
      {planned && canHandle && !children && (
        <div className="vip-aw-actions">
          <button type="button" className="vip-btn" onClick={onRecord}>
            Record what happened
          </button>
          <button type="button" className="vip-btn vip-btn-secondary" onClick={onChange}>
            Change
          </button>
          {!confirming && (
            <button type="button" className="vip-btn vip-btn-secondary" onClick={() => setConfirming(true)}>
              Cancel visit
            </button>
          )}
        </div>
      )}
      {planned && canHandle && !children && confirming && (
        <div className="vip-or-foot">
          <p className="vip-or-quiet">Cancel this visit? It is removed from the plan.</p>
          <div className="vip-or-foot-btns">
            <button type="button" className="vip-btn vip-btn-secondary" onClick={() => setConfirming(false)} disabled={cancelling}>
              Keep it
            </button>
            <button type="button" className="vip-btn" onClick={cancel} disabled={cancelling}>
              {cancelling ? 'Saving…' : 'Yes, cancel it'}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="vip-error" role="alert">
          {error}
        </p>
      )}
      {children}
    </div>
  )
}

// What the final measurement found, once it is recorded.
function MeasurementFacts({ order }) {
  const m = order.measurement
  const days = daysFromFirstVisit(order)
  return (
    <div className="vip-la-facts">
      <Fact k="Measured on" v={visitDayLabel(m.measured_on)} />
      <Fact k="Days after the first visit" v={days == null ? null : String(days)} />
      <Fact k="Measured by" v={m.site_engineers?.name} />
      <Fact k="Windows" v={String(m.windows)} />
      <Fact k="Frost glass" v={m.frost_glass ? 'Yes' : 'No'} />
      <Fact k="Exhaust cut" v={m.exhaust_cut ? 'Yes' : 'No'} />
      <Fact k="Remarks" v={m.remarks} />
      <Fact k="Recorded" v={m.recorded_at ? [m.recorder?.name, orderStamp(m.recorded_at)].filter(Boolean).join(' · ') : null} />
    </div>
  )
}

// `bookingOnly`: the accountant's view (P14) — the order's details and the
// booking amount, no documents and no visits (the database sends none).
function LeadOrderCard({ order, viewer, ownerName, engineers = [], onSiteStage, bookingOnly = false }) {
  const canHandle = canHandleOrders(viewer?.role)

  // One form open at a time: { type: 'first' | 'record' | 'change' | 'next', id }.
  const [form, setForm] = useState(null)
  const [saved, setSaved] = useState(null)
  const formRef = useRef(null)
  const savedRef = useRef(null)
  useEffect(() => {
    if (form) formRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [form])
  // The form closes on save and its note sits at the top of the card: bring it
  // into view, or a save far down the card looks like nothing happened.
  useEffect(() => {
    if (saved) savedRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [saved])

  const next = orderNextStep(order)
  const visits = visitList(order)
  const planned = plannedVisit(order)
  const gate = visitGateMissing(order).length === 0
  // A ticked document can't be unticked once the first visit is set (P4).
  const docsLocked = visits.some((v) => v.kind === 'initial')

  const open = (f) => {
    setSaved(null)
    setForm(f)
  }
  const close = () => setForm(null)
  const done = (message) => {
    setForm(null)
    setSaved(message)
  }
  // A visit's site stage lands on the lead's site (P20) — unless a later visit
  // already said otherwise (order_record_visit does the same).
  const recorded = (message, values) => {
    done(message)
    if (!visits.some((v) => v.status === 'done' && String(v.done_on) > values.doneOn)) onSiteStage?.(values.siteStage)
  }

  const action = canHandle && !form ? ACTIONS[next.key] : null

  // The open form, when it belongs to the visit `v` (or, with no v, to none).
  function formFor(v) {
    if (!form || !canHandle || (form.id ?? null) !== (v?.id ?? null)) return null
    const props = { order, engineers, onCancel: close }
    let body = null
    if (form.type === 'record') body = <RecordVisitForm {...props} visit={v} onSaved={recorded} />
    else if (form.type === 'first') body = <FirstVisitForm {...props} visit={v} ownerName={ownerName} onSaved={done} />
    else if (form.type === 'next') body = <NextVisitForm {...props} visit={v} onSaved={done} />
    return body && <div ref={formRef}>{body}</div>
  }
  // Cancel a planned visit; returns the database's message if it refused.
  async function cancelPlanned(v) {
    const { error: err } = await cancelVisit(order.id, v.id)
    if (err) return errorMessage(err)
    setSaved(`Visit ${v.visit_no} cancelled.`)
    return null
  }
  const changeForm = (v) => ({ type: v.kind === 'initial' ? 'first' : 'next', id: v.id })

  const content = {
    booking: <BookingBlock order={order} viewer={viewer} />,
    documents: (
      <div>
        {ORDER_DOCUMENTS.map((doc) => (
          <DocumentRow key={doc.key} order={order} doc={doc} canTick={canHandle} locked={docsLocked} />
        ))}
      </div>
    ),
    visits: (
      <>
        {visits.length === 0 && (
          <span className="vip-or-quiet">
            {gate ? 'No visit yet.' : 'The first visit is set once the booking amount and both documents are in.'}
          </span>
        )}
        {visits.map((v) => (
          <VisitCard
            key={v.id}
            visit={v}
            canHandle={canHandle && !form}
            onRecord={() => open({ type: 'record', id: v.id })}
            onChange={() => open(changeForm(v))}
            onCancelVisit={cancelPlanned}
          >
            {formFor(v)}
          </VisitCard>
        ))}
        {!planned && formFor(null)}
        {canHandle && !form && gate && !planned && (
          <button type="button" className="vip-t2-link vip-aw-add" onClick={() => open({ type: 'record', id: null })}>
            Add a visit that already happened
          </button>
        )}
      </>
    ),
    measure: (
      <>
        {order.measurement && <MeasurementFacts order={order} />}
        {next.key === 'measure' && !form && <span className="vip-or-quiet">Ready to be measured.</span>}
        {canHandle && form?.type === 'measure' && (
          <div ref={formRef}>
            <MeasurementForm order={order} engineers={engineers} onSaved={done} onCancel={close} />
          </div>
        )}
      </>
    ),
  }

  function start() {
    open(next.key === 'record' ? { type: 'record', id: next.visit.id } : action.form)
  }

  if (bookingOnly) {
    return (
      <div className="vip-card vip-aw">
        <div className="vip-card-head">
          <h2 className="vip-card-title">Booking amount</h2>
        </div>
        <div className="vip-aw-next">
          <div className="vip-aw-next-text">
            <span className="vip-l2-k">Next step</span>
            <b>{currentStepText(order)}</b>
          </div>
        </div>
        <div className="vip-ob-bookonly">{content.booking}</div>
      </div>
    )
  }

  return (
    <div className="vip-card vip-aw">
      <div className="vip-card-head">
        <h2 className="vip-card-title">After the win</h2>
      </div>

      <div className="vip-aw-next">
        <div className="vip-aw-next-text">
          <span className="vip-l2-k">Next step</span>
          <b>{next.text}</b>
        </div>
        {action && (
          <button type="button" className="vip-btn" onClick={start}>
            {action.label}
          </button>
        )}
      </div>

      {saved && (
        <p className="vip-wo-saved" role="status" ref={savedRef}>
          {saved}
        </p>
      )}

      <ol className="vip-aw-steps">
        {journeySteps(order).map((step, i) => (
          <li key={step.key} className={`vip-aw-step vip-aw-step-${step.state}`}>
            <span className="vip-aw-mark" aria-hidden="true">
              {step.state === 'done' ? '✓' : i + 1}
            </span>
            <div className="vip-aw-body">
              <span className="vip-aw-title">
                {step.label}
                <span className="vip-sr-only">{step.state === 'done' ? ' — done' : ''}</span>
              </span>
              {content[step.key]}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

export default LeadOrderCard
