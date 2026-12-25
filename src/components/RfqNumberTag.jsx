import { useState } from 'react'
import { errorMessage } from '../lib/errorMessage'
import { canRenumberRfq, isRfqMovedOnError, rfqNumber, rfqNumberChoices } from '../lib/rfqDesk'
import { setRfqNumber } from '../lib/rfqQueries'

// The "Fresh / R1 / R2" tag on an RFQ. For the Estimation Executive and the
// owner it is a button that changes the number (owner's ruling, 2026-12-25);
// for everyone else it is the plain text it always was. One component for the
// estimation queue rows and Lead Detail's RFQ card.
//
// onDone(rfq) gets the row as it now is, the caller's embeds kept. `suffix` is
// text that stays on the tag's own line, above the picker.
function RfqNumberTag({ rfq, viewer, label, suffix = '', className, onDone, onMovedOn }) {
  const [choice, setChoice] = useState(null) // null = closed
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  if (!canRenumberRfq(viewer?.role)) {
    return (
      <>
        <span className={className}>{label}</span>
        {suffix}
      </>
    )
  }

  async function handleSave() {
    setBusy(true)
    setError(null)
    const { data, error: err } = await setRfqNumber(rfq.id, choice)
    setBusy(false)
    if (err) {
      if (isRfqMovedOnError(err) && onMovedOn) onMovedOn(errorMessage(err))
      else setError(errorMessage(err))
      return
    }
    setChoice(null)
    onDone({ ...rfq, ...data })
  }

  return (
    <>
      <button
        type="button"
        className={`vip-rfq-numtag ${className ?? ''}`}
        aria-expanded={choice != null}
        aria-label={`${label} — change the RFQ number`}
        onClick={() => {
          setError(null)
          setChoice(choice == null ? rfqNumber(rfq) : null)
        }}
      >
        {label} <span aria-hidden="true">▾</span>
      </button>
      {suffix}
      {choice != null && (
        <span className="vip-rfq-numedit">
          <select
            className="vip-select"
            aria-label="RFQ number"
            value={choice}
            disabled={busy}
            onChange={(e) => setChoice(Number(e.target.value))}
          >
            {rfqNumberChoices(rfq).map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="vip-btn vip-btn-sm vip-rfq-action"
            disabled={busy || choice === rfqNumber(rfq)}
            onClick={handleSave}
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            className="vip-btn vip-btn-secondary vip-btn-sm vip-rfq-action"
            disabled={busy}
            onClick={() => setChoice(null)}
          >
            Cancel
          </button>
          {error && (
            <span className="vip-error" role="alert">
              {error}
            </span>
          )}
        </span>
      )}
    </>
  )
}

export default RfqNumberTag
