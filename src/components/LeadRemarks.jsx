import { useState } from 'react'
import LeadFeedRow, { buildFeedEntries } from './LeadFeedRow'

// General, lead-wide context log — not Lixil-specific. The Lixil intake
// call-notes box (LeadQuickCapture) just writes the first row here; from
// then on any editing role can add one, any time, so context a coordinator
// or exec leaves for the next person doesn't only exist inside a one-time
// notification that gets dismissed.
//
// Brand v2, screen 6 (the owner's 0A drawing): the box to add one sits at the
// top of the card, and each remark is a row like the Timeline's. The remarks
// themselves come from useLeadRemarks in LeadDetail, which the phone's merged
// Activity feed shares.

// The "Add a remark…" box — this card and the phone's Activity feed.
export function RemarkComposer({ onAdd }) {
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  async function handleSave() {
    if (!draft.trim()) return
    setSaving(true)
    setError(null)
    const err = await onAdd(draft)
    setSaving(false)
    if (err) {
      setError(err)
      return
    }
    setDraft('')
  }

  return (
    <div className="vip-l2-compose">
      <div className="vip-l2-compose-row">
        <textarea
          className="vip-textarea vip-l2-compose-input"
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a remark…"
          aria-label="Add a remark"
        />
        <button
          type="button"
          className="vip-btn vip-btn-secondary vip-btn-sm vip-l2-compose-btn"
          onClick={handleSave}
          disabled={saving || !draft.trim()}
        >
          {saving ? 'Saving…' : 'Add'}
        </button>
      </div>
      {error && (
        <p className="vip-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function LeadRemarks({ remarks, canAdd, onAdd }) {
  const entries = remarks ? buildFeedEntries({ remarks }) : null
  return (
    <div className="vip-card vip-l2-listcard">
      <div className="vip-card-head">
        <h2 className="vip-card-title">Remarks</h2>
        {entries?.length > 0 && <span className="vip-card-note">{entries.length}</span>}
      </div>
      {canAdd && <RemarkComposer onAdd={onAdd} />}
      {entries === null ? (
        <p className="vip-empty">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="vip-empty">No remarks yet.</p>
      ) : (
        entries.map((e) => <LeadFeedRow key={e.key} entry={e} />)
      )}
    </div>
  )
}

export default LeadRemarks
