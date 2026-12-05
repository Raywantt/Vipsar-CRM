import { useEffect, useState } from 'react'
import { ACTIVITY_LABELS } from '../lib/activityTypes'
import { RFQ_KIND_LABELS } from '../lib/rfqKind'
import { stageLabel } from '../lib/leadStageOptions'
import { parseTimestamp } from '../lib/dbTime'
import ShowMoreRows from './ShowMoreRows'
import { EmployeeNameLink } from './EmployeeLink'

// A lead accumulates stage changes + activities + ownership changes for as
// long as it stays open — years, for an old one — with nothing to page it.
// Rendered in chunks, revealed in place — see ShowMoreRows.
const ROW_CHUNK = 30

// parseTimestamp, not new Date(): activities.created_at and
// stage_history.changed_at are naive TIMESTAMPs holding UTC, so a bare parse
// reads them as local and shifts them 5.5 hours back in IST — enough to date
// anything logged after 6:30 pm to the previous day. See src/lib/dbTime.js.
function formatWhen(value) {
  return parseTimestamp(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}

// stageOnly: the viewer's RLS reaches stage history but not activities or
// ownership changes (the RFQ desk, RFQ-DESK.md Step 2). The card is then
// titled for what it can actually show, so an empty list can't read as "this
// lead has had no activity".
// `limit` + `onShowAll`: the short "Latest" card on Lead Detail's phone
// Overview tab — the newest few entries and a link to the full list, which
// lives on the Activity tab (onShowAll switches to it).
function LeadActivityTimeline({ leadId, activities, stageHistory, ownerHistory = [], stageOnly = false, limit = null, onShowAll = null }) {
  const [visibleCount, setVisibleCount] = useState(ROW_CHUNK)

  // A different lead is a different timeline — start it from the top rather
  // than keeping whatever depth the previous lead's page had been expanded to.
  useEffect(() => {
    setVisibleCount(ROW_CHUNK)
  }, [leadId])

  const entries = [
    ...stageHistory.map((h) => ({
      key: `stage-${h.id}`,
      at: h.changed_at,
      kind: 'Stage',
      title: `Stage changed to ${stageLabel(h.stage)}`,
      by: h.employees?.name ?? 'Unknown',
      byId: h.changed_by,
    })),
    ...activities.map((a) => ({
      key: `activity-${a.id}`,
      at: a.created_at,
      kind: 'Activity',
      // rfq_kind is null on every row logged before this distinction
      // existed (no retroactive reclassification) — those just render the
      // plain label, unchanged.
      title:
        a.activity_type === 'rfq_raised' && a.rfq_kind
          ? `${ACTIVITY_LABELS[a.activity_type]} · ${RFQ_KIND_LABELS[a.rfq_kind]}`
          : ACTIVITY_LABELS[a.activity_type] ?? a.activity_type,
      by: a.employees?.name ?? 'Unknown',
      byId: a.employee_id,
      notes: a.notes,
      accompaniedBy: a.accompanied_by_employee?.name,
      // Set only when a sales_coordinator entered this on the exec's behalf
      // (logged_by_employee_id != employee_id) — see migration_coordinator_entry.sql.
      loggedByCoordinator:
        a.logged_by?.role === 'sales_coordinator' && a.logged_by_employee_id !== a.employee_id
          ? a.logged_by.name
          : null,
    })),
    ...ownerHistory.map((h) => ({
      key: `owner-${h.id}`,
      at: h.changed_at,
      kind: 'Ownership',
      title: h.old ? `Reassigned from ${h.old.name} to ${h.new?.name ?? 'Unknown'}` : `Assigned to ${h.new?.name ?? 'Unknown'}`,
      by: h.changed_by_employee?.name ?? 'Unknown',
      byId: h.changed_by,
    })),
  ].sort((x, y) => new Date(y.at) - new Date(x.at))

  return (
    <div className="vip-card">
      <div className="vip-card-head">
        <h2 className="vip-card-title">{limit ? 'Latest' : stageOnly ? 'Stage history' : 'Activity'}</h2>
        {limit && entries.length > 0 && <span className="vip-card-note">{Math.min(limit, entries.length)} of {entries.length}</span>}
      </div>

      {entries.length === 0 ? (
        <p className="vip-empty">{stageOnly ? 'No stage changes yet.' : 'No activity yet.'}</p>
      ) : (
        <>
          {entries.slice(0, limit ?? visibleCount).map((entry) => (
            <div key={entry.key} className="vip-timeline-item">
              <div className="vip-timeline-when">{formatWhen(entry.at)}</div>
              <div className="vip-timeline-main">
                <div className="vip-timeline-head">
                  <div className="vip-timeline-title">{entry.title}</div>
                  <div className="vip-tag">{entry.kind}</div>
                </div>
                {entry.notes && <div className="vip-timeline-detail">{entry.notes}</div>}
                <div className="vip-timeline-by">
                  {entry.byId ? <EmployeeNameLink id={entry.byId} name={entry.by} /> : entry.by}
                  {entry.accompaniedBy ? ` · with ${entry.accompaniedBy}` : ''}
                  {entry.loggedByCoordinator ? ` · logged by sales coordinator ${entry.loggedByCoordinator}` : ''}
                </div>
              </div>
            </div>
          ))}
          {limit ? (
            onShowAll && entries.length > limit && (
              <button type="button" className="vip-t2-link vip-l2-showall" onClick={onShowAll}>
                See all in Activity
              </button>
            )
          ) : (
            <ShowMoreRows
              shown={Math.min(visibleCount, entries.length)}
              total={entries.length}
              noun="entries"
              onShowMore={() => setVisibleCount((v) => v + ROW_CHUNK)}
            />
          )}
        </>
      )}
    </div>
  )
}

export default LeadActivityTimeline
