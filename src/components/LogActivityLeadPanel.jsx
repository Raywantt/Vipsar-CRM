import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { fetchLeadDetail } from '../lib/leadDetailQueries'
import { seesManagerActivityOnLeads } from '../lib/roles'
import { leadDisplayName, leadSiteLabel } from '../lib/leadName'
import { stageLabel } from '../lib/leadStageOptions'
import { getInitials } from '../lib/initials'
import { formatCurrencyCompact } from '../lib/format'
import { ACTIVITY_LABELS } from '../lib/activityTypes'
import { FOLLOW_UP_OPEN, compareFollowUps } from '../lib/followUpQueries'
import { PANEL_FUNNEL, dayMonth, dueChip, lastTouchDays, lastTouchLabel, panelTrack } from '../lib/logActivityPanel'
import LeadFeedRow, { buildFeedEntries } from './LeadFeedRow'
import { LaIcon } from './LogActivityIcons'

// Brand v2, screen 7 — Log activity's right-hand column on desktop (canvas
// "Log activity · desktop"). The phone's "Logging on" card grown up: the
// lead's stage, value, close date and last touch, its open follow-ups, and the
// newest three things on its timeline, so a rep can see the visit they're
// about to log isn't already there.
//
// It reads the very same cached query Lead Detail does (['lead', id] →
// fetchLeadDetail), so arriving from a lead costs no fetch, and ActivityLog
// invalidates that key after a save so this list — and the lead page behind it
// — pick up the new row. Asked only on desktop (`enabled`); the column itself
// is .vip-only-desktop.
//
//   mode         'lead' | 'empty' (no lead picked yet) | 'office' | 'architect'
//   leadId       the picked lead's id, for mode 'lead'
//   enabled      false on a phone — nothing is fetched
//   onChange     the "Change" link (clears the picked lead); null hides it
//   justLoggedId the activity just saved, tinted at the top of the list
function LogActivityLeadPanel({ mode, leadId, enabled, onChange, justLoggedId = null }) {
  const { employee } = useAuth()
  const id = leadId != null ? String(leadId) : null
  const withManagerActivity = seesManagerActivityOnLeads(employee?.role)
  const query = useCachedQuery(['lead', id], () => fetchLeadDetail(id, withManagerActivity), {
    enabled: Boolean(enabled && mode === 'lead' && id),
  })

  if (mode === 'office' || mode === 'architect' || mode === 'empty') {
    const copy = {
      empty: {
        icon: 'search',
        title: 'No lead picked yet',
        body: 'Search for one on the left. Its stage, open follow-ups and latest activity show up here, so you don’t log the same thing twice.',
      },
      office: { icon: 'brief', title: 'Office day isn’t on a lead', body: 'Nothing to show here.' },
      architect: { icon: 'compass', title: 'This is logged on the architect, not a lead', body: 'Nothing to show here.' },
    }[mode]
    return (
      <div className="vip-card vip-la-note">
        <span className="vip-la-sq">
          <LaIcon name={copy.icon} size={18} />
        </span>
        <div className="vip-la-note-t">{copy.title}</div>
        <div className="vip-la-note-b">{copy.body}</div>
      </div>
    )
  }

  const d = query.result?.data
  if (!d) {
    return (
      <div className="vip-card vip-la-note">
        <div className="vip-la-note-b">{query.result?.error ? 'Couldn’t load this lead.' : 'Loading the lead…'}</div>
      </div>
    )
  }

  const { lead, party, site, stageHistory, activities, ownerHistory, followUps } = d
  const named = { ...lead, parties: party, sites: site }
  const name = leadDisplayName(named)
  const sub = leadSiteLabel(named)
  const track = panelTrack(lead.current_stage, stageHistory)
  const dealValue = Math.max(Number(lead.order_value ?? 0), Number(lead.quote_value ?? 0))
  const touch = lastTouchDays({ lead, stageHistory, activities })
  const owner = lead.employees?.name
  const stageText =
    track.stage === 'on_hold'
      ? [`was at ${stageLabel(track.pausedAt)}`]
      : track.position
        ? [`${track.position} of ${PANEL_FUNNEL.length}`]
        : []
  const openFollowUps = followUps.filter((f) => f.status === FOLLOW_UP_OPEN).sort(compareFollowUps)
  const feed = buildFeedEntries({ activities, stageHistory, ownerHistory })
  const latest = feed.slice(0, 3)

  return (
    <>
      <div className="vip-card vip-la-lead">
        <div className="vip-la-lead-top">
          <span className="vip-la-av vip-la-av-l">{getInitials(name)}</span>
          <div className="vip-la-lead-main">
            <div className="vip-la-k">Logging on</div>
            <div className="vip-la-lead-name">{name}</div>
            {sub && <div className="vip-la-lead-sub">{sub}</div>}
          </div>
          {onChange && (
            <button type="button" className="vip-btn-link" onClick={onChange}>
              Change
            </button>
          )}
        </div>
        <div className="vip-la-track" aria-hidden="true">
          {track.steps.map((s) => (
            <span key={s.stage} className={`vip-la-seg vip-la-seg-${s.state}`} />
          ))}
          <span className={`vip-la-seg vip-la-seg-end${track.outcome ? ' vip-la-seg-now' : ''}`} />
        </div>
        <p className="vip-la-stagetext">
          <b>{stageLabel(track.stage)}</b>
          {[...stageText, owner ? `owner ${owner}` : null]
            .filter(Boolean)
            .map((t) => ` · ${t}`)
            .join('')}
        </p>
        <div className="vip-la-tiles3">
          <div className="vip-la-t3">
            <span className="vip-la-k">Value</span>
            <span className="vip-la-t3-v">{dealValue > 0 ? formatCurrencyCompact(dealValue) : '—'}</span>
          </div>
          <div className="vip-la-t3">
            <span className="vip-la-k">Close</span>
            <span className="vip-la-t3-v">{dayMonth(lead.estimated_close_date) ?? '—'}</span>
          </div>
          <div className="vip-la-t3">
            <span className="vip-la-k">Last touch</span>
            <span className="vip-la-t3-v">{lastTouchLabel(touch)}</span>
          </div>
        </div>
      </div>

      {openFollowUps.length > 0 && (
        <div className="vip-card vip-la-list">
          <div className="vip-la-list-head">
            <span className="vip-l2-titlerow">
              <h2 className="vip-card-title">Open follow-ups</h2>
              <span className="vip-l2-count">{openFollowUps.length}</span>
            </span>
          </div>
          {openFollowUps.map((f) => {
            const chip = dueChip(f.due_date)
            const meta = [f.activity_type ? ACTIVITY_LABELS[f.activity_type] : null, f.assigned_to_employee?.name]
              .filter(Boolean)
              .join(' · ')
            return (
              <div key={f.id} className="vip-la-fu">
                <div className="vip-la-fu-main">
                  <div className="vip-la-fu-t">{f.title}</div>
                  {meta && <div className="vip-la-fu-m">{meta}</div>}
                </div>
                <span className={`vip-la-chip${chip.tone === 'bad' ? ' vip-la-chip-bad' : ''}`}>{chip.label}</span>
              </div>
            )
          })}
        </div>
      )}

      <div className="vip-card vip-la-list">
        <div className="vip-la-list-head">
          <h2 className="vip-card-title">Latest on this lead</h2>
          {feed.length > 0 && (
            <span className="vip-card-note">
              {latest.length} of {feed.length}
            </span>
          )}
        </div>
        {latest.length === 0 ? (
          <p className="vip-la-empty">Nothing logged on this lead yet.</p>
        ) : (
          latest.map((e) => (
            <div key={e.key} className={e.key === `activity-${justLoggedId}` ? 'vip-la-fresh' : undefined}>
              <LeadFeedRow entry={e} />
            </div>
          ))
        )}
        <div className="vip-la-list-foot">
          <Link className="vip-btn-link" to={`/leads/${lead.id}`}>
            Open the lead
          </Link>
        </div>
      </div>
    </>
  )
}

export default LogActivityLeadPanel
