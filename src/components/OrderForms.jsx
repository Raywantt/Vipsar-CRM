import { useState } from 'react'
import Switch from './Switch'
import { useCachedQuery } from '../hooks/useCachedQuery'
import {
  tickOrderDocument,
  setFirstVisit,
  recordVisit,
  setNextVisit,
  recordMeasurement,
  makeDocket,
  correctDocket,
  fetchDocketColours,
} from '../lib/orderQueries'
import { SHIPPING_OPTIONS, docketError, docketInitialValues } from '../lib/docket'
import NumPadInput from './NumPadInput'
import {
  CIVIL_READY_OPTIONS,
  documentReceivedAt,
  measurementError,
  orderStamp,
  visitDayLabel,
  visitRecordError,
} from '../lib/orders'
import { SITE_STAGE_OPTIONS } from '../lib/siteStageOptions'
import { errorMessage } from '../lib/errorMessage'
import { todayISO } from '../lib/followupDates'

// The controls inside "After the win" (LeadOrderCard.jsx, POST-SALES.md §6):
// the two document ticks and the three visit forms. Shown only to the order's
// handler; every write is a SECURITY DEFINER function that re-checks who may
// make it and what it needs, and supabaseFetch drops the remembered reads after
// it, so the card refreshes itself.

export function DocumentRow({ order, doc, canTick, locked }) {
  const at = documentReceivedAt(order, doc.key)
  const by = doc.key === 'joinery_details' ? order.joinery_by?.name : order.design_by?.name
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  async function toggle(e) {
    const received = e.target.checked
    setSaving(true)
    setError(null)
    const { error: err } = await tickOrderDocument(order.id, doc.key, received)
    setSaving(false)
    if (err) setError(errorMessage(err))
  }

  return (
    <div className="vip-wo-doc">
      <div className="vip-wo-doc-text">
        <span className="vip-wo-doc-name">{doc.label}</span>
        <span className={at ? 'vip-wo-doc-sub vip-wo-status-ok' : 'vip-wo-doc-sub'}>
          {at ? `Received · ${orderStamp(at) ?? ''}${canTick && by ? ` · ticked by ${by}` : ''}` : 'Not received yet'}
        </span>
        {error && (
          <span className="vip-error" role="alert">
            {error}
          </span>
        )}
      </div>
      {canTick && (
        <Switch checked={Boolean(at)} disabled={saving || (locked && Boolean(at))} onChange={toggle} label={doc.label} />
      )}
    </div>
  )
}

// A row of tap buttons, any number picked (the docket's colours).
function MultiChoices({ label, options, values, onChange }) {
  const toggle = (value) => onChange(values.includes(value) ? values.filter((v) => v !== value) : [...values, value])
  return (
    <div className="vip-field">
      <span>{label}</span>
      <div className="vip-nl-opts" role="group" aria-label={label.replace(' *', '')}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            className={`vip-nl-opt${values.includes(o.value) ? ' vip-nl-opt-on' : ''}`}
            aria-pressed={values.includes(o.value)}
            onClick={() => toggle(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

// A row of tap buttons, one choice.
function Choices({ label, options, value, onChange }) {
  return (
    <div className="vip-field">
      <span>{label}</span>
      <div className="vip-nl-opts" role="group" aria-label={label.replace(' *', '')}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            className={`vip-nl-opt${value === o.value ? ' vip-nl-opt-on' : ''}`}
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function EngineerChoices({ engineers, value, onChange, label = 'Site engineer *' }) {
  if (engineers.length === 0) return <p className="vip-or-quiet">The site engineer list couldn't be loaded.</p>
  return (
    <Choices label={label} options={engineers.map((e) => ({ value: e.id, label: e.name }))} value={value} onChange={onChange} />
  )
}

function DateField({ id, label, value, onChange, min, max }) {
  return (
    <div className="vip-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="vip-input" type="date" min={min} max={max} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

function Foot({ hint, error, saving, disabled, label, onCancel }) {
  return (
    <>
      {error && (
        <p className="vip-error" role="alert">
          {error}
        </p>
      )}
      <div className="vip-or-foot">
        {hint && <p className="vip-or-quiet">{hint}</p>}
        <div className="vip-or-foot-btns">
          <button type="button" className="vip-btn vip-btn-secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="vip-btn" disabled={disabled || saving}>
            {saving ? 'Saving…' : label}
          </button>
        </div>
      </div>
    </>
  )
}

// One save at a time; the database's own message on refusal.
function useSave(onSaved) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  async function save(action, message) {
    setSaving(true)
    setError(null)
    const { error: err } = await action()
    setSaving(false)
    if (err) setError(errorMessage(err))
    else onSaved(message)
  }
  return { saving, error, save }
}

// Set the first visit, or move it while it is still planned (P4, P23).
export function FirstVisitForm({ order, visit, engineers, ownerName, onSaved, onCancel }) {
  const [date, setDate] = useState(visit?.planned_for ?? '')
  const [engineerId, setEngineerId] = useState(visit?.site_engineer_id ?? null)
  const { saving, error, save } = useSave(onSaved)

  const today = todayISO()
  const changed = !visit || date !== visit.planned_for || engineerId !== visit.site_engineer_id
  const valid = Boolean(date) && date >= today && engineerId != null
  const engineerName = engineers.find((e) => e.id === engineerId)?.name

  function handleSave(e) {
    e.preventDefault()
    if (!valid || !changed) return
    save(
      () => setFirstVisit(order.id, date, engineerId),
      `${visit ? 'Visit changed' : 'First visit set'} — ${visitDayLabel(date)}${engineerName ? ` with ${engineerName}` : ''}. ` +
        `${ownerName ?? 'The sales exec'} has been told.`
    )
  }

  return (
    <form className="vip-or-form" onSubmit={handleSave} noValidate>
      <DateField id="vip-aw-first-date" label="Visit date *" value={date} onChange={setDate} min={today} />
      <EngineerChoices engineers={engineers} value={engineerId} onChange={setEngineerId} />
      <Foot
        hint={`${ownerName ?? 'The sales exec'} goes with the engineer and ${
          visit ? 'is told again if you change it' : 'is told as soon as you set it'
        }.`}
        error={error}
        saving={saving}
        disabled={!valid || !changed}
        label={visit ? 'Save changes' : 'Set first visit'}
        onCancel={onCancel}
      />
    </form>
  )
}

// Plan (or move) the visit after the last recorded one. Alerts nobody.
export function NextVisitForm({ order, visit, engineers, onSaved, onCancel }) {
  const [date, setDate] = useState(visit?.planned_for ?? '')
  const [engineerId, setEngineerId] = useState(visit?.site_engineer_id ?? null)
  const { saving, error, save } = useSave(onSaved)

  const today = todayISO()
  const changed = !visit || date !== visit.planned_for || engineerId !== visit.site_engineer_id
  const valid = Boolean(date) && date >= today && engineerId != null

  function handleSave(e) {
    e.preventDefault()
    if (!valid || !changed) return
    save(() => setNextVisit(order.id, date, engineerId), `Next visit set — ${visitDayLabel(date)}.`)
  }

  return (
    <form className="vip-or-form" onSubmit={handleSave} noValidate>
      <DateField id="vip-aw-next-date" label="Visit date *" value={date} onChange={setDate} min={today} />
      <EngineerChoices engineers={engineers} value={engineerId} onChange={setEngineerId} />
      <Foot
        error={error}
        saving={saving}
        disabled={!valid || !changed}
        label={visit ? 'Save changes' : 'Set next visit'}
        onCancel={onCancel}
      />
    </form>
  )
}

// What a visit found (P15, P18, P20). `visit` is the planned one being
// recorded, or null for a visit nobody had planned.
export function RecordVisitForm({ order, visit, engineers, onSaved, onCancel }) {
  const today = todayISO()
  const [values, setValues] = useState(() => ({
    doneOn: visit?.planned_for && visit.planned_for <= today ? visit.planned_for : today,
    engineerId: visit?.site_engineer_id ?? null,
    siteStage: null,
    civilReady: null,
    points: '',
    ready: null,
    remarks: '',
    nextDate: '',
    nextEngineerId: null,
  }))
  const set = (key) => (value) => setValues((prev) => ({ ...prev, [key]: value }))
  const { saving, error, save } = useSave((message) => onSaved(message, values))

  const problem = visitRecordError(values, today)

  function handleSave(e) {
    e.preventDefault()
    if (problem) return
    save(
      () => recordVisit(order.id, visit?.id ?? null, values),
      `${visit ? `Visit ${visit.visit_no}` : 'Visit'} recorded — ${visitDayLabel(values.doneOn)}.`
    )
  }

  return (
    <form className="vip-or-form" onSubmit={handleSave} noValidate>
      <DateField id="vip-aw-done-on" label="Visit date *" value={values.doneOn} onChange={set('doneOn')} max={today} />
      <EngineerChoices engineers={engineers} value={values.engineerId} onChange={set('engineerId')} label="Visited by *" />
      <Choices
        label="Site stage found *"
        options={SITE_STAGE_OPTIONS.map((s) => ({ value: s, label: s }))}
        value={values.siteStage}
        onChange={set('siteStage')}
      />
      <Choices label="Civil work ready? *" options={CIVIL_READY_OPTIONS} value={values.civilReady} onChange={set('civilReady')} />
      <div className="vip-field">
        <label htmlFor="vip-aw-points">Points for the client to correct</label>
        <textarea
          id="vip-aw-points"
          className="vip-input"
          rows={2}
          value={values.points}
          onChange={(e) => set('points')(e.target.value)}
        />
      </div>
      <Choices
        label="Ready for final measurement? *"
        options={[
          { value: true, label: 'Yes' },
          { value: false, label: 'No' },
        ]}
        value={values.ready}
        onChange={set('ready')}
      />
      <div className="vip-field">
        <label htmlFor="vip-aw-remarks">Remarks</label>
        <textarea
          id="vip-aw-remarks"
          className="vip-input"
          rows={2}
          value={values.remarks}
          onChange={(e) => set('remarks')(e.target.value)}
        />
      </div>
      {values.ready === false && (
        <fieldset className="vip-aw-nextset">
          <legend>Next visit</legend>
          <DateField id="vip-aw-rec-next" label="Date" value={values.nextDate} onChange={set('nextDate')} min={today} />
          <EngineerChoices engineers={engineers} value={values.nextEngineerId} onChange={set('nextEngineerId')} label="Site engineer" />
        </fieldset>
      )}
      <Foot hint={problem} error={error} saving={saving} disabled={Boolean(problem)} label="Save visit" onCancel={onCancel} />
    </form>
  )
}

// The final measurement (owner, 2026-12-23): one entry per order, like a visit
// with more to say. Every question but Remarks is asked; frost glass and exhaust
// cut are plain yes / no.
export function MeasurementForm({ order, engineers, onSaved, onCancel }) {
  const today = todayISO()
  const [values, setValues] = useState(() => ({
    measuredOn: today,
    engineerId: null,
    windows: '',
    frost: null,
    exhaust: null,
    remarks: '',
  }))
  const set = (key) => (value) => setValues((prev) => ({ ...prev, [key]: value }))
  const { saving, error, save } = useSave(onSaved)
  const problem = measurementError(values, today)

  function handleSave(e) {
    e.preventDefault()
    if (problem) return
    save(() => recordMeasurement(order.id, values), `Final measurement recorded — ${visitDayLabel(values.measuredOn)}.`)
  }

  const yesNo = [
    { value: true, label: 'Yes' },
    { value: false, label: 'No' },
  ]

  return (
    <form className="vip-or-form" onSubmit={handleSave} noValidate>
      <DateField id="vip-aw-measured-on" label="Date measured *" value={values.measuredOn} onChange={set('measuredOn')} max={today} />
      <EngineerChoices engineers={engineers} value={values.engineerId} onChange={set('engineerId')} label="Measured by *" />
      <div className="vip-field">
        <label htmlFor="vip-aw-windows">Number of windows *</label>
        <NumPadInput
          id="vip-aw-windows"
          className="vip-input"
          type="text"
          variant="integer"
          label="Number of windows"
          maxLength={3}
          value={values.windows}
          onChange={(e) => set('windows')(e.target.value)}
          autoComplete="off"
        />
      </div>
      <Choices label="Does the site need frost glass? *" options={yesNo} value={values.frost} onChange={set('frost')} />
      <Choices label="Does the site need an exhaust cut? *" options={yesNo} value={values.exhaust} onChange={set('exhaust')} />
      <div className="vip-field">
        <label htmlFor="vip-aw-measure-remarks">Remarks</label>
        <textarea
          id="vip-aw-measure-remarks"
          className="vip-input"
          rows={2}
          value={values.remarks}
          onChange={(e) => set('remarks')(e.target.value)}
        />
      </div>
      <Foot hint={problem} error={error} saving={saving} disabled={Boolean(problem)} label="Save measurement" onCancel={onCancel} />
    </form>
  )
}

// The production docket (owner, 2026-12-24): shipping, colour, total windows,
// MS used, submerge windows, and a tick saying she has made the docket. Used on
// the Production Executive's Docket required screen and, by the owner, in the
// Orders panel. `docket` set = a correction of a saved docket (no tick needed).
export function DocketForm({ orderId, measuredWindows, docket = null, onSaved, onCancel }) {
  const correcting = Boolean(docket)
  const [values, setValues] = useState(() => docketInitialValues({ docket, measuredWindows }))
  const set = (key) => (value) => setValues((prev) => ({ ...prev, [key]: value }))
  const { saving, error, save } = useSave(onSaved)
  const colourQuery = useCachedQuery(['docket', 'colours'], fetchDocketColours)
  const colours = colourQuery.result && !colourQuery.result.error ? colourQuery.result.data ?? [] : []
  const colourFailed = Boolean(colourQuery.result?.error)
  const problem = docketError(values, { requireTick: !correcting })

  function handleSave(e) {
    e.preventDefault()
    if (problem) return
    save(
      () => (correcting ? correctDocket(orderId, values) : makeDocket(orderId, values)),
      correcting ? 'Production docket corrected.' : 'Production docket made — the Estimation Executive has been told.'
    )
  }

  const yesNo = [
    { value: true, label: 'Yes' },
    { value: false, label: 'No' },
  ]

  return (
    <form className="vip-or-form" onSubmit={handleSave} noValidate>
      <Choices label="Shipping *" options={SHIPPING_OPTIONS} value={values.shipping} onChange={set('shipping')} />
      {colours.length > 0 ? (
        <MultiChoices
          label="Colours * (pick every colour in the order)"
          options={colours.map((c) => ({ value: c.name, label: c.name }))}
          values={values.colours}
          onChange={set('colours')}
        />
      ) : (
        <p className="vip-or-quiet">
          {colourFailed ? "The colour list couldn't be loaded." : colourQuery.result ? 'No colours are set up yet — ask the owner to add them.' : 'Loading the colours…'}
        </p>
      )}
      <div className="vip-field">
        <label htmlFor="vip-dk-windows">Total windows *</label>
        <NumPadInput
          id="vip-dk-windows"
          className="vip-input"
          type="text"
          variant="integer"
          label="Total windows"
          maxLength={3}
          value={values.totalWindows}
          onChange={(e) => set('totalWindows')(e.target.value)}
          autoComplete="off"
        />
        {!correcting && measuredWindows != null && (
          <span className="vip-or-quiet">The final measurement found {measuredWindows}. Change it if the docket differs.</span>
        )}
      </div>
      <Choices label="Is MS used? *" options={yesNo} value={values.msUsed} onChange={set('msUsed')} />
      <div className="vip-field">
        <label htmlFor="vip-dk-submerge">Submerge windows * (0 if none)</label>
        <NumPadInput
          id="vip-dk-submerge"
          className="vip-input"
          type="text"
          variant="integer"
          label="Submerge windows"
          maxLength={3}
          value={values.submerge}
          onChange={(e) => set('submerge')(e.target.value)}
          autoComplete="off"
        />
      </div>
      {!correcting && (
        <label className="vip-dk-tick">
          <input type="checkbox" checked={values.madeIt} onChange={(e) => set('madeIt')(e.target.checked)} />
          <span>I have made the production docket</span>
        </label>
      )}
      <Foot
        hint={problem}
        error={error}
        saving={saving}
        disabled={Boolean(problem) || colours.length === 0}
        label={correcting ? 'Save correction' : 'Submit docket'}
        onCancel={onCancel}
      />
    </form>
  )
}
