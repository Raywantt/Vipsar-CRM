import { useEffect, useRef, useState } from 'react'
import { DocumentRow, FirstVisitForm, NextVisitForm, RecordVisitForm } from './OrderForms'
import {
  ORDER_DOCUMENTS,
  civilReadyLabel,
  journeySteps,
  orderNextStep,
  orderStamp,
  plannedVisit,
  visitDayLabel,
  visitGateMissing,
  visitList,
} from '../lib/orders'
import { canHandleOrders } from '../lib/roles'

// "After the win" — the whole post-sales journey of a won lead, on the lead
// page (owner's rulings P25-P27, POST-SALES.md): the next step, then booking
// amount, documents, site visits and "ready for final measurement". Everyone
// who can open the lead reads it; only the order's handler (its coordinator or
// an owner) gets controls. The booking amount is never shown here — that column
// isn't granted on the table (P24). A first draft; Claude Design will redraw it.

const ACTIONS = {
  first_visit: { label: 'Set first visit', form: { type: 'first' } },
  record: { label: 'Record visit' },
  next: { label: 'Set next visit', form: { type: 'next' } },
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

function VisitCard({ visit, canHandle, onRecord, onChange, children }) {
  const planned = visit.status === 'planned'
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
        </div>
      )}
      {children}
    </div>
  )
}

function LeadOrderCard({ order, viewer, ownerName, engineers = [], onSiteStage }) {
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
  const changeForm = (v) => ({ type: v.kind === 'initial' ? 'first' : 'next', id: v.id })

  const booked = order.booking_recorded_at
  const content = {
    booking: (
      <span className={booked ? 'vip-or-quiet vip-wo-status-ok' : 'vip-or-quiet'}>
        {booked ? `Received · ${orderStamp(booked)}` : 'Not received yet — the accountant records it.'}
      </span>
    ),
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
    measure: null,
  }

  function start() {
    open(next.key === 'record' ? { type: 'record', id: next.visit.id } : action.form)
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
