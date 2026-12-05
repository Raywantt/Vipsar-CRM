import { useEffect, useState } from 'react'
import LeadFeedRow, { buildFeedEntries } from './LeadFeedRow'
import { RemarkComposer } from './LeadRemarks'

// Lead Detail's history (brand v2, screen 6 — the owner's 0A and P1 drawings),
// in three shapes:
//   variant="timeline"  desktop: the Timeline card — stage changes,
//                       activities and owner changes; the newest five, then
//                       "Show all N". Remarks have their own card beside it.
//   variant="latest"    phone Overview tab: the newest two entries of
//                       everything (remarks too) and "See all in Activity"
//                       (onShowAll switches to that tab).
//   variant="feed"      phone Activity tab: remarks and the timeline as one
//                       feed, the remark box on top (canAddRemark) and
//                       filters: All · Calls & visits · Remarks · Stage.
//
// stageOnly: the viewer's RLS reaches stage history but not activities,
// ownership changes or remarks (the RFQ desk, RFQ-DESK.md Step 2). The card
// is then titled for what it can actually show and has no filters or box, so
// an empty list can't read as "this lead has had no activity".

const FIRST_ROWS = { timeline: 5, feed: 6, latest: 2 }

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'activity', label: 'Calls & visits' },
  { key: 'remark', label: 'Remarks' },
  { key: 'stage', label: 'Stage' },
]

function LeadActivityTimeline({
  leadId,
  activities,
  stageHistory,
  ownerHistory = [],
  remarks = null,
  stageOnly = false,
  variant = 'timeline',
  canAddRemark = false,
  onAddRemark = null,
  onShowAll = null,
}) {
  const first = FIRST_ROWS[variant] ?? 5
  const [shown, setShown] = useState(first)
  const [filter, setFilter] = useState('all')

  // A different lead is a different history — start it from the top.
  useEffect(() => {
    setShown(first)
    setFilter('all')
  }, [leadId, first])

  const withRemarks = variant !== 'timeline' && !stageOnly
  const entries = buildFeedEntries({
    activities,
    stageHistory,
    ownerHistory,
    remarks: withRemarks ? remarks ?? [] : [],
  })
  const showFilters = variant === 'feed' && !stageOnly
  const filtered = showFilters && filter !== 'all' ? entries.filter((e) => e.kind === filter) : entries
  const visible = filtered.slice(0, shown)
  const rest = filtered.length - visible.length

  const title = variant === 'latest' ? 'Latest' : stageOnly ? 'Stage history' : variant === 'feed' ? 'Activity' : 'Timeline'
  const note =
    variant === 'latest'
      ? entries.length > 0 && `${Math.min(first, entries.length)} of ${entries.length}`
      : variant === 'timeline' && entries.length > 0 && `${entries.length} ${entries.length === 1 ? 'event' : 'events'}`

  return (
    <div className="vip-card vip-l2-listcard">
      {variant !== 'feed' || stageOnly ? (
        <div className="vip-card-head">
          <h2 className="vip-card-title">{title}</h2>
          {note && <span className="vip-card-note">{note}</span>}
        </div>
      ) : null}

      {variant === 'feed' && !stageOnly && canAddRemark && onAddRemark && <RemarkComposer onAdd={onAddRemark} />}

      {showFilters && (
        <div className="vip-l2-filters" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={filter === f.key ? 'vip-l2-filter vip-l2-filter-on' : 'vip-l2-filter'}
              aria-pressed={filter === f.key}
              onClick={() => {
                setFilter(f.key)
                setShown(first)
              }}
            >
              {f.key === 'all' ? `All · ${entries.length}` : f.label}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="vip-empty">
          {stageOnly
            ? 'No stage changes yet.'
            : filter === 'remark'
              ? 'No remarks yet.'
              : filter === 'stage'
                ? 'No stage changes yet.'
                : 'No activity yet.'}
        </p>
      ) : (
        <>
          {visible.map((entry) => (
            <LeadFeedRow key={entry.key} entry={entry} />
          ))}
          {variant === 'latest'
            ? onShowAll &&
              entries.length > first && (
                <div className="vip-l2-listfoot">
                  <button type="button" className="vip-btn-link" onClick={onShowAll}>
                    See all in Activity
                  </button>
                </div>
              )
            : rest > 0 && (
                <div className="vip-l2-listfoot">
                  <button type="button" className="vip-btn-link" onClick={() => setShown(filtered.length)}>
                    {variant === 'feed' ? `Show ${rest} earlier` : `Show all ${filtered.length}`}
                  </button>
                </div>
              )}
        </>
      )}
    </div>
  )
}

export default LeadActivityTimeline
