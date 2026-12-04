import { Link } from 'react-router-dom'

// One logged activity on a person's day: time · type tag · lead · note. Shared
// by the day sheet (DrilldownPanel) and the team table's expanded row
// (DayReviewCard), so the two always draw an entry the same way. The entry is
// shaped by dayReview.js's buildActivityEntries.
export default function ActivityLogRow({ a, expanded, onExpandNotes }) {
  return (
    <div className="vip-day-log-row">
      <span className="vip-day-log-time">{a.time}</span>
      <span className="vip-day-log-main">
        <span className="vip-day-log-head">
          <span className={a.tag.className}>{a.tag.label}</span>
          {a.leadId ? (
            <Link to={`/leads/${a.leadId}`} className="vip-day-log-party">
              {a.party}
            </Link>
          ) : (
            a.party && <span className="vip-day-log-party">{a.party}</span>
          )}
          {a.hours && <span className="vip-office-hours">{a.hours}</span>}
        </span>
        {/* An Office Day's "What did you do?" — labelled, so it can't be read
            as the note below it (officeDayDetail). */}
        {a.whatTheyDid && (
          <span className="vip-day-log-notes vip-office-did">
            <span className="vip-office-label">What they did:</span> {a.whatTheyDid}
          </span>
        )}
        {/* Went along on a colleague's lead (dayReview.js) — named, never
            linked, and not part of any count on this sheet. Tag and "with
            {name}" share one line, the same shape as Home's recap row. */}
        {a.accompaniedWith && (
          <span className="vip-day-entry-sub">
            <span className="vip-accompanied-tag">Accompanied</span>
            <span className="vip-day-log-notes">{a.accompaniedWith}</span>
          </span>
        )}
        {a.notes && (
          <span className="vip-day-log-notes">
            {a.whatTheyDid && <span className="vip-office-label">Notes:</span>}
            {a.whatTheyDid && ' '}
            {expanded && a.more ? `${a.notes} ${a.more}` : a.notes}
            {a.more && !expanded && (
              <button type="button" className="vip-day-more" onClick={onExpandNotes}>
                more
              </button>
            )}
          </span>
        )}
      </span>
    </div>
  )
}
