import { ROLES, roleLabel } from '../lib/roles'
import { useState } from 'react'
import { CONFIG } from '../lib/businessConfig'

// "What the team did today" — one row per sales exec, eleven columns under
// three group headers, sorted by activity volume so quiet days sink to the
// bottom on their own. Desktop is the real table; below 1024px the same rows
// become stacked cards (the design handoff called the table desktop-only, but
// Dashboard is a mobile tab in this app and the owner works from a phone —
// see CLAUDE.md's Day Review section).
//
// Deliberately NOT a scored leaderboard: raw counts only, no weighting, no
// composite index, no ranking badge. Sorting is the only ordering.

// The exec table's columns and group headers. Architect Network passes its
// own set for the BDMs (BDM_DAY_COLUMNS below) — one table component, so the
// two can't drift in sorting, the done/missed rule or the mobile cards.
//
// The owner's column set (2026-12-04): every activity that matters gets its own
// column — Meetings is Old + New together, Arch mtg and RFQ their own — and
// Quotes left the Leads group. Design sheets, office days and booking updates
// have no column but are in Total and in the day sheet a row click opens.
const EVERY_COLUMN = [
  { key: 'total', label: 'Total', groupStart: true, strong: true },
  { key: 'calls', label: 'Calls' },
  { key: 'visits', label: 'Visits' },
  { key: 'meetings', label: 'Meetings', title: 'Client meetings, old and new' },
  { key: 'architectMeetings', label: 'Arch mtg', title: 'Architect meetings' },
  { key: 'rfqs', label: 'RFQ', title: 'RFQs raised (revisions included)' },
  { key: 'touched', label: 'Touched', groupStart: true },
  { key: 'newLeads', label: 'New' },
  { key: 'changes', label: 'Changes' },
  { key: 'done', label: 'Done/miss', groupStart: true, pair: true },
  { key: 'tomorrow', label: 'Tomorrow' },
]
// No RFQ desk on Seaform, so no RFQ column.
const COLUMNS = EVERY_COLUMN.filter((c) => CONFIG.rfqDesk || c.key !== 'rfqs')
const GROUPS = [
  { label: 'Activity', span: CONFIG.rfqDesk ? 6 : 5 },
  { label: 'Leads', span: 3 },
  { label: 'Follow-ups', span: 2 },
]

// The phone card's first line: only the types this person logged, so a card
// reads "7 calls · 2 visits · 1 RFQ" rather than five figures that are mostly
// zero. "other" covers what has no column, so the line adds up to Total.
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
function activityMix(row) {
  const parts = [
    row.calls && plural(row.calls, 'call'),
    row.visits && plural(row.visits, 'visit'),
    row.meetings && plural(row.meetings, 'meeting'),
    row.architectMeetings && plural(row.architectMeetings, 'architect meeting'),
    row.rfqs && plural(row.rfqs, 'RFQ'),
  ].filter(Boolean)
  const other = row.total - row.calls - row.visits - row.meetings - row.architectMeetings - row.rfqs
  if (other > 0) parts.push(`${other} other`)
  return parts.length ? parts.join(' · ') : 'Nothing logged'
}

function execMobileStats(row, isPast) {
  return (
    <>
      <span>{activityMix(row)}</span>
      <span>
        {row.touched} touched · {row.newLeads} new · {plural(row.changes, 'change')}
      </span>
      <span>
        <DoneMissCell row={row} isPast={isPast} /> follow-ups
      </span>
    </>
  )
}

function execMobileTotals(totals, isPast) {
  return (
    <>
      {totals.total} activities · {totals.touched} leads touched · <DoneMissCell row={totals} isPast={isPast} />
    </>
  )
}

export const BDM_DAY_COLUMNS = [
  { key: 'total', label: 'Total', groupStart: true, strong: true },
  { key: 'calls', label: 'Calls' },
  { key: 'meetings', label: 'Meetings' },
  { key: 'newLeads', label: 'New leads', groupStart: true },
  { key: 'joineries', label: 'Joineries' },
  { key: 'done', label: 'Done/miss', groupStart: true, pair: true },
]
export const BDM_DAY_GROUPS = [
  { label: 'Activity', span: 3 },
  { label: 'Leads', span: 2 },
  { label: 'Follow-ups', span: 1 },
]

export function bdmMobileStats(row, isPast) {
  return (
    <>
      <span>
        {row.calls} calls · {row.meetings} meetings
      </span>
      <span>
        {row.newLeads} new leads · {row.joineries} joineries
      </span>
      <span>
        <DoneMissCell row={row} isPast={isPast} /> follow-ups
      </span>
    </>
  )
}

export function bdmMobileTotals(totals, isPast) {
  return (
    <>
      {totals.total} activities · {totals.joineries} joineries · <DoneMissCell row={totals} isPast={isPast} />
    </>
  )
}

// A zero reads as an em-dash rather than a 0 — eleven columns of zeroes is
// noise, and the eye needs the real numbers to stand out. The Total column
// and the done/missed pair always print a real figure, since "0 activities"
// and "0 done" are the point rather than clutter.

// A sales manager sells alongside the execs and is ranked with them, so their
// row sits in this table like any other — the badge is the only thing marking
// that they also supervise. Renders nothing for a plain sales_executive, so
// the common case stays visually quiet; the full role name is on the tooltip
// rather than in the cell, because the name column is 190px and a spelled-out
// "Sales Manager" would push real names to an ellipsis.
function RoleTag({ role }) {
  if (role !== ROLES.SALES_MANAGER) return null
  return (
    <span className="vip-role-tag" title={roleLabel(role)}>
      MGR
    </span>
  )
}

function Cell({ value, dash }) {
  if (value === 0 && dash) return <span className="vip-daycell-dash">—</span>
  return <span>{value}</span>
}

// done / missed — or done / pending while the day is still running. An open
// follow-up isn't a miss at 10 am, so it stays amber until the day is over
// and only then turns red (see splitFollowUps in dayReview.js).
function DoneMissCell({ row, isPast }) {
  const second = isPast ? row.missed : row.pending
  const title = isPast
    ? `${row.done} completed, ${row.missed} missed`
    : `${row.done} completed, ${second} still pending — the day isn't over`
  return (
    <span title={title}>
      <span className="vip-daycell-done">{row.done}</span>
      <span className="vip-daycell-sep"> / </span>
      <span className={isPast ? 'vip-daycell-missed' : 'vip-daycell-pending'}>{second}</span>
    </span>
  )
}

function sortRows(rows, sortKey, dir) {
  return rows.slice().sort((a, b) => {
    const diff = a[sortKey] - b[sortKey]
    if (diff !== 0) return dir === 'desc' ? -diff : diff
    return a.name.localeCompare(b.name)
  })
}

function DayReviewCard({
  rows,
  totals,
  isPast,
  onOpenExec,
  selectedExecId,
  title = 'What the team did today',
  personLabel = 'Sales exec',
  emptyText = 'No sales executives to show.',
  columns = COLUMNS,
  groups = GROUPS,
  mobileStats = execMobileStats,
  mobileTotals = execMobileTotals,
  children,
}) {
  const [sortKey, setSortKey] = useState('total')
  const [dir, setDir] = useState('desc')

  function toggleSort(key) {
    if (key === sortKey) {
      setDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortKey(key)
      setDir('desc')
    }
  }

  const sorted = sortRows(rows, sortKey, dir)
  const gridStyle = { '--vip-daytable-cols': columns.length }

  return (
    <div className="vip-card">
      <div className="vip-card-head">
        <h2 className="vip-card-title">{title}</h2>
        <span className="vip-card-note vip-only-desktop">
          Sorted by {columns.find((c) => c.key === sortKey).label.toLowerCase()} · click a row for the full day
        </span>
        <span className="vip-card-note vip-only-mobile">Tap for the full day</span>
      </div>

      {children}

      {rows.length === 0 ? (
        <p className="vip-empty">{emptyText}</p>
      ) : (
        <>
          {/* ---- desktop: the real table ---- */}
          <div className="vip-only-desktop">
            <div className="vip-daytable" style={gridStyle}>
              <div className="vip-daytable-groups">
                <span />
                {groups.map((g) => (
                  <span key={g.label} className="vip-daytable-group" style={{ gridColumn: `span ${g.span}` }}>
                    {g.label}
                  </span>
                ))}
              </div>

              <div className="vip-daytable-row vip-daytable-head">
                <span className="vip-daytable-collabel">{personLabel}</span>
                {columns.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    className={c.groupStart ? 'vip-daytable-sort vip-daytable-groupstart' : 'vip-daytable-sort'}
                    onClick={() => toggleSort(c.key)}
                    aria-label={`Sort by ${c.title ?? c.label}`}
                    title={c.title}
                  >
                    {c.label}
                    {sortKey === c.key && <span className="vip-daytable-arrow">{dir === 'desc' ? '↓' : '↑'}</span>}
                  </button>
                ))}
              </div>

              {sorted.map((row) => (
                <button
                  key={row.employeeId}
                  type="button"
                  className={
                    selectedExecId === row.employeeId
                      ? 'vip-daytable-row vip-daytable-exec vip-daytable-selected'
                      : 'vip-daytable-row vip-daytable-exec'
                  }
                  onClick={() => onOpenExec(row.employeeId)}
                >
                  <span className="vip-daytable-name">
                    <span className={row.total === 0 ? 'vip-dd-avatar vip-daytable-avatar-quiet' : 'vip-dd-avatar'}>{row.initials}</span>
                    <span className={row.total === 0 ? 'vip-daytable-quiet' : undefined}>{row.name}</span>
                    <RoleTag role={row.role} />
                  </span>
                  {columns.map((c) => (
                    <span
                      key={c.key}
                      className={[
                        'vip-daytable-cell',
                        c.groupStart ? 'vip-daytable-groupstart' : '',
                        c.strong ? 'vip-daytable-total' : '',
                        c.strong && row.total === 0 ? 'vip-daytable-quiet' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      {c.pair ? <DoneMissCell row={row} isPast={isPast} /> : <Cell value={row[c.key]} dash={!c.strong} />}
                    </span>
                  ))}
                </button>
              ))}

              <div className="vip-daytable-row vip-daytable-totals">
                <span className="vip-daytable-collabel">Team total</span>
                {columns.map((c) => (
                  <span key={c.key} className={c.groupStart ? 'vip-daytable-cell vip-daytable-groupstart' : 'vip-daytable-cell'}>
                    {c.pair ? <DoneMissCell row={totals} isPast={isPast} /> : totals[c.key]}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* ---- mobile: the same rows as stacked cards ---- */}
          <div className="vip-only-mobile vip-daycards">
            {sorted.map((row) => (
              <button key={row.employeeId} type="button" className="vip-daycard" onClick={() => onOpenExec(row.employeeId)}>
                <span className="vip-daycard-head">
                  <span className={row.total === 0 ? 'vip-dd-avatar vip-daytable-avatar-quiet' : 'vip-dd-avatar'}>{row.initials}</span>
                  <span className={row.total === 0 ? 'vip-daycard-name vip-daytable-quiet' : 'vip-daycard-name'}>
                    {row.name}
                    <RoleTag role={row.role} />
                  </span>
                  <span className={row.total === 0 ? 'vip-daycard-total vip-daytable-quiet' : 'vip-daycard-total'}>{row.total}</span>
                  <span className="vip-daycard-chevron" aria-hidden="true">›</span>
                </span>
                <span className="vip-daycard-stats">{mobileStats(row, isPast)}</span>
              </button>
            ))}
            <div className="vip-daycard-totals">
              <span>Team total</span>
              <span>{mobileTotals(totals, isPast)}</span>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default DayReviewCard
