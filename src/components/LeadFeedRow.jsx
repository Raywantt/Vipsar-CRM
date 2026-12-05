import { ACTIVITY_LABELS } from '../lib/activityTypes'
import { RFQ_KIND_LABELS } from '../lib/rfqKind'
import { stageLabel } from '../lib/leadStageOptions'
import { parseTimestamp } from '../lib/dbTime'
import { EmployeeNameLink } from './EmployeeLink'

// One row of Lead Detail's history (brand v2, screen 6 — the owner's 0A / P1
// drawings): a round icon for what happened, a title, when on the right, and
// the note underneath. Shared by the desktop Remarks and Timeline cards and
// the phone's merged Activity feed, so the three can't drift apart.

const PATHS = {
  phone:
    'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z',
  pin: 'M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  people:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  doc: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  check: 'M20 6 9 17l-5-5',
  flag: 'M4 22V4M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1',
  swap: 'M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16',
  note: 'M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5zM15 3v6h6',
  briefcase: 'M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16',
}

export function FeedIcon({ name, size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? PATHS.note} />
    </svg>
  )
}

// Which icon an activity type gets. Anything new falls back to the note.
const ACTIVITY_ICON = {
  call: 'phone',
  calling: 'phone',
  site_visit: 'pin',
  architect_meeting: 'people',
  rfq_raised: 'doc',
  design_sheet: 'doc',
  office_day: 'briefcase',
  booking_update: 'check',
}
function activityIcon(type) {
  if (ACTIVITY_ICON[type]) return ACTIVITY_ICON[type]
  return /meeting/.test(type ?? '') ? 'people' : 'note'
}

function dayKey(d) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

// "Today", "Yesterday", "3 Dec" (and the year once it isn't this year).
// parseTimestamp, not new Date(): these columns are naive TIMESTAMPs holding
// UTC — see src/lib/dbTime.js.
export function feedDay(value) {
  const d = parseTimestamp(value)
  if (!d || Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (dayKey(d) === dayKey(now)) return 'Today'
  if (dayKey(d) === dayKey(yesterday)) return 'Yesterday'
  const opts = { day: 'numeric', month: 'short' }
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric'
  return d.toLocaleDateString('en-IN', opts)
}

export function feedTime(value) {
  const d = parseTimestamp(value)
  if (!d || Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()
}

function firstName(name) {
  return name?.trim().split(/\s+/)[0] ?? null
}

// Every entry the lead's history can show, newest first. `kind` is what the
// phone feed's filters key on: activity, remark, stage, owner.
export function buildFeedEntries({ activities = [], stageHistory = [], ownerHistory = [], remarks = [] }) {
  return [
    ...stageHistory.map((h) => ({
      key: `stage-${h.id}`,
      at: h.changed_at,
      kind: 'stage',
      icon: 'flag',
      title: `Stage → ${stageLabel(h.stage)}`,
      when: [feedDay(h.changed_at), firstName(h.employees?.name)].filter(Boolean).join(' · '),
    })),
    ...activities.map((a) => ({
      key: `activity-${a.id}`,
      at: a.created_at,
      kind: 'activity',
      icon: activityIcon(a.activity_type),
      // rfq_kind is null on every row logged before that distinction existed
      // — those just render the plain label.
      label:
        a.activity_type === 'rfq_raised' && a.rfq_kind
          ? `${ACTIVITY_LABELS[a.activity_type]} · ${RFQ_KIND_LABELS[a.rfq_kind]}`
          : ACTIVITY_LABELS[a.activity_type] ?? a.activity_type,
      by: a.employees?.name ?? 'Unknown',
      byId: a.employee_id,
      when: [feedDay(a.created_at), feedTime(a.created_at)].filter(Boolean).join(', '),
      notes: a.notes,
      extra: [
        a.accompanied_by_employee?.name ? `with ${a.accompanied_by_employee.name}` : null,
        // Set only when a sales_coordinator entered this on the exec's behalf
        // (logged_by_employee_id != employee_id) — migration_coordinator_entry.sql.
        a.logged_by?.role === 'sales_coordinator' && a.logged_by_employee_id !== a.employee_id
          ? `logged by sales coordinator ${a.logged_by.name}`
          : null,
      ]
        .filter(Boolean)
        .join(' · '),
    })),
    ...ownerHistory.map((h) => ({
      key: `owner-${h.id}`,
      at: h.changed_at,
      kind: 'owner',
      icon: 'swap',
      title: `Owner → ${h.new?.name ?? 'Unknown'}`,
      when: [feedDay(h.changed_at), firstName(h.changed_by_employee?.name)].filter(Boolean).join(' · '),
      notes: h.old ? `Was ${h.old.name}` : null,
    })),
    ...remarks.map((r) => ({
      key: `remark-${r.id}`,
      at: r.created_at,
      kind: 'remark',
      icon: 'note',
      label: 'Remark',
      by: r.employees?.name ?? 'Someone',
      byId: null,
      when: [feedDay(r.created_at), feedTime(r.created_at)].filter(Boolean).join(', '),
      notes: r.body,
    })),
  ].sort((x, y) => (parseTimestamp(y.at)?.getTime() ?? 0) - (parseTimestamp(x.at)?.getTime() ?? 0))
}

function LeadFeedRow({ entry }) {
  return (
    <div className="vip-l2-fe">
      <span className="vip-l2-fi">
        <FeedIcon name={entry.icon} />
      </span>
      <div className="vip-l2-fe-main">
        <div className="vip-l2-fe-head">
          <span className="vip-l2-ft">
            {entry.title ?? (
              <>
                {entry.label} · {entry.byId ? <EmployeeNameLink id={entry.byId} name={entry.by} /> : entry.by}
              </>
            )}
          </span>
          <span className="vip-l2-fw">{entry.when}</span>
        </div>
        {entry.notes && <div className="vip-l2-fx">{entry.notes}</div>}
        {entry.extra && <div className="vip-l2-fby">{entry.extra}</div>}
      </div>
    </div>
  )
}

export default LeadFeedRow
