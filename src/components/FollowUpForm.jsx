import { useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { FOLLOWUP_OPTIONS, followupDateFor } from '../lib/followupDates'
import { createFollowUp } from '../lib/followUpQueries'
import { defaultFollowUpTitle } from '../lib/followUpTitle'
import { LOGGABLE_ACTIVITY_TYPES } from '../lib/activityTypes'
import LeadSearchSelect from './LeadSearchSelect'
import { errorMessage } from '../lib/errorMessage'

// Quick times. Nothing picked means 10 am, the reminder sender's own default.
const TIME_OPTIONS = [
  { value: '12:00', label: '12 pm' },
  { value: '15:00', label: '3 pm' },
  { value: '17:00', label: '5 pm' },
]

// "Sun 27 Dec", the day a date button lands on.
function dayLabel(iso) {
  const d = new Date(`${iso}T00:00:00`)
  const weekday = d.toLocaleDateString('en-GB', { weekday: 'short' })
  const month = d.toLocaleDateString('en-GB', { month: 'short' })
  return `${weekday} ${d.getDate()} ${month}`
}

// assignedTo is locked, not a picker — the caller (Home for a self reminder,
// EmployeeProfile for an owner assigning one, LeadQuickActions for a reminder
// on a specific lead) decides who this is for.
//
// The link is now a **lead**, picked explicitly, not a party whose most recent
// lead was silently resolved behind the scenes (the old behaviour — it meant a
// reminder often ended up with no lead attached at all, or attached to a lead
// the user never chose). `party_id` still gets written, derived from whichever
// lead is linked, so FollowUpList keeps showing a client name.
//
// `lead` (optional) presets the link and hides the picker entirely — passed by
// LeadQuickActions, where the lead is already the screen you're on, so asking
// "which lead?" would be redundant. Everywhere else the picker shows and the
// link stays optional (a reminder with no lead is still valid).
function FollowUpForm({ assignedTo, createdBy, lead = null, onSaved, onCancel }) {
  const { employee } = useAuth()
  // An owner picking a lead for their own reminder searches the whole
  // pipeline, not just leads they personally carry (which on a real database
  // is often none) — see LeadSearchSelect's `allLeads`. Assigning to someone
  // else still scopes to that person's leads.
  const searchAllLeads = employee?.role === 'owner' && assignedTo === employee?.id

  const [followupChoice, setFollowupChoice] = useState('')
  const [customDate, setCustomDate] = useState('')
  const [dueTime, setDueTime] = useState('')
  const [otherTime, setOtherTime] = useState(false)
  const [notes, setNotes] = useState('')
  const [pickedLead, setPickedLead] = useState(null)
  const [activityType, setActivityType] = useState('')

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const dueDate = followupDateFor(followupChoice, customDate)
  // A preset lead always wins over the picker (the picker isn't rendered in
  // that case anyway).
  const linkedLead = lead ?? pickedLead
  const typeOptions = [...LOGGABLE_ACTIVITY_TYPES, { value: 'other', label: 'Other' }]

  async function handleSave() {
    if (!dueDate || saving) return
    setSaving(true)
    setError(null)

    const { data, error: saveError } = await createFollowUp({
      assignedTo,
      createdBy,
      partyId: linkedLead?.party_id ?? null,
      leadId: linkedLead?.id ?? null,
      activityType: activityType || null,
      // Never shown. The column is required, so it is written for the row.
      title: defaultFollowUpTitle(linkedLead, activityType),
      notes: notes.trim() || null,
      dueDate,
      dueTime: dueTime || null,
    })

    if (saveError) {
      setSaving(false)
      setError(errorMessage(saveError))
      return
    }

    // NOTE: this used to also stamp leads.next_followup_date here, as a
    // blind unchecked overwrite. It doesn't anymore, and nothing else may
    // either — that column is derived by a database trigger now
    // (FOLLOWUPS.md Rule 1.2). Hand-syncing it was what produced the 78%
    // orphan rate: creation kept the two in step, every reschedule broke
    // them apart again, and a lead carrying two reminders ended up showing
    // whichever was saved last rather than the soonest.
    setSaving(false)
    onSaved(data)
  }

  return (
    <div className="vip-form vip-section-split vip-nf">
      {!lead && (
        <div className="vip-nf-group">
          {pickedLead && <span className="vip-nf-label">Lead</span>}
          <LeadSearchSelect
            onSelect={setPickedLead}
            employeeId={assignedTo}
            allLeads={searchAllLeads}
            label={
              <span>
                Lead <span className="vip-field-hint">optional</span>
              </span>
            }
            introNote={false}
          />
        </div>
      )}

      <div className="vip-nf-group">
        <span className="vip-nf-label">
          Type <span className="vip-field-hint">optional</span>
        </span>
        <div className="vip-nf-opts" role="group" aria-label="Type">
          {typeOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="vip-nf-opt"
              aria-pressed={activityType === opt.value}
              onClick={() => setActivityType(activityType === opt.value ? '' : opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="vip-nf-group">
        <span className="vip-nf-label">When</span>
        <div className="vip-nf-dates" role="group" aria-label="When">
          {FOLLOWUP_OPTIONS.map((label) => {
            const isCustom = label === 'Custom date'
            const day = followupDateFor(label, customDate)
            return (
              <button
                key={label}
                type="button"
                className="vip-nf-opt vip-nf-date"
                aria-pressed={followupChoice === label}
                onClick={() => setFollowupChoice(label)}
              >
                <span>{isCustom ? 'Pick date' : label}</span>
                <span className="vip-nf-day">{day ? dayLabel(day) : 'Any day'}</span>
              </button>
            )
          })}
        </div>
        {followupChoice === 'Custom date' && (
          <input
            type="date"
            className="vip-input"
            aria-label="Date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
          />
        )}
      </div>

      <div className="vip-nf-group">
        <span className="vip-nf-label">
          Time <span className="vip-field-hint">10 am if you don&apos;t pick</span>
        </span>
        <div className="vip-nf-opts" role="group" aria-label="Time">
          {TIME_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="vip-nf-opt"
              aria-pressed={!otherTime && dueTime === opt.value}
              onClick={() => {
                setDueTime(!otherTime && dueTime === opt.value ? '' : opt.value)
                setOtherTime(false)
              }}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            className="vip-nf-opt"
            aria-pressed={otherTime}
            onClick={() => {
              setDueTime('')
              setOtherTime(!otherTime)
            }}
          >
            Other time
          </button>
        </div>
        {otherTime && (
          <input
            type="time"
            className="vip-input"
            aria-label="Time"
            value={dueTime}
            onChange={(e) => setDueTime(e.target.value)}
          />
        )}
      </div>

      <label className="vip-field">
        <span>
          Notes <span className="vip-field-hint">optional</span>
        </span>
        <textarea className="vip-textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>

      {error && <p className="vip-error" role="alert">{error}</p>}

      <div className="vip-btn-row vip-nf-actions">
        <button type="button" className="vip-btn vip-nf-save" disabled={!dueDate || saving} onClick={handleSave}>
          {saving ? 'Saving…' : 'Save reminder'}
        </button>
        {onCancel && (
          <button type="button" className="vip-btn vip-btn-secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        )}
      </div>
    </div>
  )
}

export default FollowUpForm
