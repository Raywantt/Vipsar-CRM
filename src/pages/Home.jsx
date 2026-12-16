import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { rangeForPreset } from '../lib/dateRanges'
import { periodForPreset } from '../lib/targetPeriods'
import { fetchTargetBarBundle } from '../lib/screenQueries'
import { fetchDueFollowUpsForEmployee, markFollowUpDone, cancelFollowUp, rescheduleFollowUp, logActivityPathFor, reminderSavedMessage, lockedFollowUpIds } from '../lib/followUpQueries'
import { fetchDayReview } from '../lib/dayReviewQueries'
import { buildDayRows, buildSignificantEntries, buildDaySheetPanel } from '../lib/dayReview'
import { todayISO } from '../lib/followupDates'
import { computeOrderValueActuals, targetFor } from '../components/TargetsVsActualsCard'
import { buildAgeingPanel } from '../lib/attention'
import { useAttentionBuckets } from '../hooks/useAttentionBuckets'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { formatCurrencyCompact } from '../lib/format'
import { leadDisplayName } from '../lib/leadName'
import BdmChip from '../components/BdmChip'
import FollowUpForm from '../components/FollowUpForm'
import FollowUpList from '../components/FollowUpList'
import { errorMessage } from '../lib/errorMessage'
import DrilldownPanel from '../components/DrilldownPanel'
import { DayKpiStrip } from '../components/DayReviewHeader'
import TodayGreetingHeader from '../components/TodayGreetingHeader'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { CONFIG } from '../lib/businessConfig'

function formatDate(value) {
  if (!value) return '—'
  return new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}

const PERIOD_OPTIONS = [
  { value: 'week', short: 'W', label: 'This week' },
  { value: 'month', short: 'M', label: 'This month' },
  { value: 'quarter', short: 'Q', label: 'This quarter' },
  { value: 'year', short: 'Y', label: 'This year' },
]

// (PERIOD_LABEL_SUFFIX is gone with the "My numbers" grid — the target card's
// own W/M/Q/Y control now says which period it's showing.)

// "Days left" in the target's own period — deliberately not derived from
// rangeForPreset(period), whose `end` is always "today" (a rolling
// week/month/quarter-to-date range, see dateRanges.js), not the period's
// actual close date.
function periodEndDate(period, now = new Date()) {
  if (period === 'week') {
    const day = now.getDay() // 0=Sun..6=Sat, week starts Monday
    const diffToSunday = day === 0 ? 0 : 7 - day
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToSunday, 23, 59, 59, 999)
  }
  if (period === 'month') return new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)
  if (period === 'quarter') {
    const endMonth = Math.floor(now.getMonth() / 3) * 3 + 3
    return new Date(now.getFullYear(), endMonth, 0, 23, 59, 59, 999)
  }
  if (period === 'year') return new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999)
  return null
}

function daysLeftLabel(period) {
  const end = periodEndDate(period)
  if (!end) return null
  const days = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86400000))
  return `${days} day${days === 1 ? '' : 's'} left`
}

function followUpPanel(title, rows, viewerId, onMarkDone, onCancel, onReschedule, onLogActivity) {
  return {
    kind: 'followup',
    eyebrow: 'Your work queue',
    title,
    value: String(rows.length),
    followUps: rows,
    viewerId,
    onMarkDone,
    onCancel,
    onReschedule,
    onLogActivity,
    lockedIds: lockedFollowUpIds(rows),
  }
}

function Home({ embedded = false }) {
  const { employee } = useAuth()
  useBrandV2Page(!embedded)
  const navigate = useNavigate()

  const [period, setPeriod] = useState('week')
  const [followUps, setFollowUps] = useState([])
  const [addingFollowUp, setAddingFollowUp] = useState(false)
  const [savedNote, setSavedNote] = useState(null)
  const [panel, setPanel] = useState(null)
  const [followUpError, setFollowUpError] = useState(null)

  // Remembered on the device (instant open — src/lib/queryClient.js): a
  // repeat open paints these at once and refreshes behind the "Updating…"
  // pill. Day-scoped ones are keyed by the day, so yesterday's never stand in
  // for today's.
  const enabled = Boolean(employee?.id)
  const today = todayISO()

  // Seeded into state because the row actions (done, cancel, reschedule)
  // edit the list in place; re-seeded whenever the query refreshes.
  const followUpsQuery = useCachedQuery(
    ['today', 'due-follow-ups', employee?.id, today],
    () => fetchDueFollowUpsForEmployee(employee.id),
    { enabled }
  )
  useEffect(() => {
    const res = followUpsQuery.result
    if (res && !res.error) setFollowUps(res.data ?? [])
  }, [followUpsQuery.result])

  // One day-scoped fetch powering the whole "Done today" half — the same
  // queries the Dashboard's Day Review runs, scoped by RLS to this employee.
  const dayQuery = useCachedQuery(['today', 'day-review', today], () => fetchDayReview(today), { enabled })
  const dayData = dayQuery.result ?? null

  // The attention buckets, scoped to this employee's own leads — a manager's
  // RLS also returns their team's leads, so `onlyOwnerId` is the "make it
  // personal" step, same as EmployeeProfile's myLeads/myAttention.
  // Independent of the period switch below (the work queue is always "right
  // now"). One server request — see useAttentionBuckets.
  const attentionBuckets = useAttentionBuckets(employee?.id, { onlyOwnerId: employee?.id ?? null })

  async function handleMarkDone(id) {
    const { data, error } = await markFollowUpDone(id)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    setFollowUps((prev) => prev.filter((f) => f.id !== data.id))
    // Keep an already-open follow-up drill-down (if this row's bucket is the
    // one on screen) in sync rather than leaving a stale, already-done row.
    setPanel((prev) => {
      if (!prev || prev.kind !== 'followup') return prev
      const rows = prev.followUps.filter((f) => f.id !== data.id)
      return { ...prev, followUps: rows, value: String(rows.length) }
    })
  }

  async function handleMove(id, dueDate) {
    const { error } = await rescheduleFollowUp(id, dueDate)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    // It's no longer due today or earlier, so it leaves this list.
    setFollowUps((prev) => prev.filter((f) => f.id !== id))
  }

  // Rule 2.1 — cancelled is a real third outcome, kept in history, and never
  // counted as done. It leaves this queue either way.
  async function handleCancelFollowUp(id, reason) {
    const { error } = await cancelFollowUp(id, reason)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    setFollowUps((prev) => prev.filter((f) => f.id !== id))
  }

  // Rule 4.1 — the primary way a lead-anchored reminder is completed: hand
  // off to Log Activity with the lead and type pre-filled. ActivityLog closes
  // the follow-up when the activity saves, so nothing is marked done here.
  function handleLogActivityFor(f) {
    const path = logActivityPathFor(f)
    if (path) navigate(path)
  }

  // The period's target bar and "Closing next". Won history + forecast +
  // targets in one remembered query per period.
  const targetQuery = useCachedQuery(
    ['today', 'target', employee?.id, period],
    () => fetchTargetBarBundle(period),
    { enabled }
  )
  const closing = useMemo(() => (targetQuery.result?.data?.forecast ?? []).slice(0, 4), [targetQuery.result])
  // undefined = loading, null = no target for this period
  const target = useMemo(() => {
    const data = targetQuery.result?.data
    if (!data || !employee?.id) return undefined
    const targetPeriod = periodForPreset(period)
    if (!targetPeriod) return null
    const targetValue = targetFor(data.targets, employee.id, 'order_value')
    const myWon = computeOrderValueActuals(data.won, rangeForPreset(period), true).get(employee.id) ?? 0
    return targetValue == null ? null : { value: targetValue, actual: myWon }
  }, [targetQuery.result, period, employee?.id])

  // "Done today" — one row's worth of the same aggregation the Dashboard's
  // team table builds, for this employee alone.
  const myDay = dayData && employee ? buildDayRows([employee], dayData, false)[0] : null
  const entries = dayData && employee ? buildSignificantEntries(employee, dayData) : []

  function openMyDaySheet() {
    if (!dayData || !employee) return
    setPanel(
      buildDaySheetPanel({
        employee,
        data: dayData,
        dateISO: todayISO(),
        isPast: false,
        changesUnavailable: dayData.changesUnavailable,
        changeLogStart: null,
        onReschedule: rescheduleFollowUp,
      })
    )
  }

  // Everything actually outstanding: due today or already late. These cards
  // replaced the old "Your reminders" card and the work queue's own two
  // follow-up rows — one list, not the same reminders in three places.
  const openFollowUps = followUps
  const shownFollowUps = openFollowUps.slice(0, 3)

  const queueRows = attentionBuckets
    ? ['stale', 'silent_quotes', 'slipped'].map((key) => {
        const bucket = attentionBuckets.find((b) => b.key === key)
        return {
          key,
          title: bucket.title,
          sub: bucket.sub,
          count: bucket.count,
          color: bucket.color,
          onOpen: () => setPanel(buildAgeingPanel(bucket, 'You', employee.id)),
        }
      })
    : []
  const queueTotal = queueRows.reduce((s, r) => s + r.count, 0)

  // Shaped for DayKpiStrip (src/components/DayReviewHeader.jsx), the same
  // tile component the Day Review's team table already uses — swapped in
  // during the Today Briefing redesign to stop this screen hand-rolling its
  // own copy of the same grid. The Follow-ups tile shows the done count as
  // its one number and "N still open" in the sub line (brand v2, option D);
  // it used to be DayKpiStrip's coloured "done / open" split.
  const doneTiles = myDay
    ? [
        { key: 'activities', label: 'Activities', value: String(myDay.total), sub: `${myDay.calls} calls · ${myDay.visits} visits` },
        {
          key: 'followups',
          label: 'Follow-ups',
          // One number, like every other tile (brand v2, option D): the done
          // count up top, the still-open count in the line underneath.
          value: String(myDay.done),
          sub: myDay.pending > 0 ? `${myDay.pending} still open` : 'all clear',
        },
        { key: 'touched', label: 'Leads touched', value: String(myDay.touched), sub: `${myDay.newLeads} new · ${myDay.changes} changes` },
        {
          key: 'quotes',
          label: 'Quotes sent',
          value: String(myDay.quotes),
          sub: myDay.quotesValue > 0 ? formatCurrencyCompact(myDay.quotesValue) : 'none today',
        },
      ]
    : []


  return (
    // `embedded` is set only by ManagerToday's "My day" tab, which supplies
    // its own page wrapper and greeting bar and would otherwise render a
    // second one inside a nested .vip-wide. Nothing else about this screen
    // changes by role: a manager IS a rep here, so they get the identical
    // hero, work queue and target bar an exec does, scoped by RLS to their
    // own leads and activities.
    //
    // 2026-12 redesign (screen 1 of the one-screen-at-a-time brand rollout,
    // see CLAUDE.md "Brand v2"): same data and handlers as before, new
    // arrangement — target + done-today in one block, reminders with one-tap
    // Call / Log & close, today's activity, then "Also worth a look" holding
    // the rarely-opened Stale leads and Closing next as two expandable rows.
    // The v2 palette/type/shapes are switched on for the whole document by
    // useBrandV2Page() below, only while this screen is mounted on its own.
    <div className={embedded ? 'vip-t2' : 'vip-wide vip-pad-fab-overhang vip-t2'}>
      {!embedded && <TodayGreetingHeader employee={employee} />}

      <TodayHero target={target} period={period} onPeriodChange={setPeriod} doneTiles={doneTiles} />

      <div className="vip-featured-row">
        <div className="vip-today-col">
          <section className="vip-t2-card" aria-labelledby="t2-attention-title">
            <div className="vip-t2-card-head">
              <div className="vip-t2-card-title-wrap">
                <h2 className="vip-t2-card-title" id="t2-attention-title">Needs your attention</h2>
                {openFollowUps.length > 0 && <span className="vip-t2-count">{openFollowUps.length}</span>}
              </div>
              <button type="button" className="vip-t2-link" onClick={() => { setSavedNote(null); setAddingFollowUp((v) => !v) }}>
                {addingFollowUp ? 'Cancel' : '+ Add reminder'}
              </button>
            </div>

            {addingFollowUp && (
              <div className="vip-t2-card-pad">
                <FollowUpForm
                  assignedTo={employee.id}
                  createdBy={employee.id}
                  onSaved={(row) => {
                    if (row.due_date <= todayISO()) setFollowUps((prev) => [...prev, row])
                    setSavedNote(reminderSavedMessage(row))
                    setAddingFollowUp(false)
                  }}
                  onCancel={() => setAddingFollowUp(false)}
                />
              </div>
            )}

            {savedNote && !addingFollowUp && <p className="vip-success vip-t2-card-pad" role="status" aria-live="polite">{savedNote}</p>}
            {followUpError && <p className="vip-error vip-t2-card-pad" role="alert">{followUpError}</p>}

            {openFollowUps.length === 0 ? (
              <p className="vip-empty vip-t2-card-pad">Nothing outstanding. Set a reminder and it shows up here on the day it's due.</p>
            ) : (
              <>
                {/* Oldest due date first (the query's own order), so a missed
                    reminder is never below today's. quickActions puts
                    Call and Log & close on the row itself; Just mark done,
                    Reschedule, Cancel and History stay behind ···, keeping
                    FOLLOWUPS.md Rule 4.4 (logging is the faster path). */}
                <FollowUpList
                  followUps={shownFollowUps}
                  viewerId={employee.id}
                  onMarkDone={handleMarkDone}
                  onCancel={handleCancelFollowUp}
                  onReschedule={handleMove}
                  onLogActivity={handleLogActivityFor}
                  lockedIds={lockedFollowUpIds(shownFollowUps)}
                  emptyLabel="Nothing outstanding."
                  quickActions
                />
                {openFollowUps.length > shownFollowUps.length && (
                  <button
                    type="button"
                    className="vip-t2-more"
                    onClick={() => setPanel(followUpPanel('Still to do', openFollowUps, employee.id, handleMarkDone, handleCancelFollowUp, handleMove, handleLogActivityFor))}
                  >
                    +{openFollowUps.length - shownFollowUps.length} more · see all
                  </button>
                )}
              </>
            )}

            {myDay && myDay.tomorrow > 0 && (
              <div className="vip-t2-foot">
                <span className="vip-t2-foot-label">Tomorrow</span>
                <span className="vip-t2-foot-text">
                  {myDay.tomorrow} reminder{myDay.tomorrow === 1 ? '' : 's'} · {myDay.tomorrowVisits} site visit
                  {myDay.tomorrowVisits === 1 ? '' : 's'}
                </span>
              </div>
            )}
          </section>
        </div>

        <div className="vip-today-col">
          {entries.length > 0 && (
            <section className="vip-t2-card" aria-labelledby="t2-activity-title">
              <div className="vip-t2-card-head">
                <h2 className="vip-t2-card-title" id="t2-activity-title">Today's activity</h2>
                {myDay?.firstActivityAt && <span className="vip-t2-card-note">since {myDay.firstActivityAt}</span>}
              </div>
              <div className="vip-t2-entries">
                {entries.map((e) => (
                  <div key={e.id} className="vip-day-entry">
                    <span className="vip-day-entry-dot" style={{ background: e.color }} />
                    {e.accompanied ? (
                      // A meeting they went along to on a colleague's lead —
                      // shown here, never counted in "Done today" above, and
                      // never a link (they can't open a lead they don't own).
                      <span className="vip-day-entry-stack">
                        <span className="vip-day-entry-text">{e.text}</span>
                        <span className="vip-day-entry-sub">
                          <span className="vip-accompanied-tag">Accompanied</span>
                          <span className="vip-day-entry-sub-text">{e.withText}</span>
                        </span>
                      </span>
                    ) : e.leadId ? (
                      <Link to={`/leads/${e.leadId}`} className="vip-day-entry-text">
                        {e.text}
                      </Link>
                    ) : (
                      <span className="vip-day-entry-text">{e.text}</span>
                    )}
                    <span className="vip-day-entry-time">{e.time}</span>
                  </div>
                ))}
              </div>
              <button type="button" className="vip-t2-more" onClick={openMyDaySheet}>
                See your full day ›
              </button>
            </section>
          )}

          <WorthALook queueRows={queueRows} queueTotal={queueTotal} loadingQueue={!attentionBuckets} closing={closing} />
        </div>
      </div>

      <DrilldownPanel panel={panel} onClose={() => setPanel(null)} />
    </div>
  )
}

// "Also worth a look" — the two parts of the old screen the team rarely opens
// (owner's call, 2026-12), demoted to two expandable rows rather than removed.
// Going cold expands to the same three ageing buckets, each still opening its
// drill-down panel; Closing next expands to the same up-to-4 forecast leads.
function WorthALook({ queueRows, queueTotal, loadingQueue, closing }) {
  const [openKey, setOpenKey] = useState(null)
  const toggle = (key) => setOpenKey((k) => (k === key ? null : key))
  const coldOpen = openKey === 'cold'
  const closingOpen = openKey === 'closing'

  return (
    <section className="vip-t2-card" aria-labelledby="t2-worth-title">
      <div className="vip-t2-card-head">
        <h2 className="vip-t2-card-title vip-t2-card-title-sm" id="t2-worth-title">Also worth a look</h2>
      </div>

      <button type="button" className="vip-t2-worth-row" aria-expanded={coldOpen} onClick={() => toggle('cold')}>
        <span className="vip-t2-worth-bar vip-t2-worth-bar-cold" aria-hidden="true" />
        <span className="vip-t2-worth-main">
          <span className="vip-t2-worth-title">Leads going cold</span>
          <span className="vip-t2-worth-sub">No activity in a while, quotes with no reply, close dates slipped</span>
        </span>
        <span className="vip-t2-worth-num">{loadingQueue ? '…' : queueTotal}</span>
        <span className={coldOpen ? 'vip-t2-chev vip-t2-chev-open' : 'vip-t2-chev'} aria-hidden="true">›</span>
      </button>
      {coldOpen && (
        <div className="vip-t2-worth-body">
          {loadingQueue ? (
            <p className="vip-empty">Loading…</p>
          ) : queueTotal === 0 ? (
            <p className="vip-empty">No leads are going cold right now.</p>
          ) : (
            queueRows
              .filter((r) => r.count > 0)
              .map((row) => (
                <button key={row.key} type="button" className="vip-queue-row" onClick={row.onOpen}>
                  <span className="vip-queue-bar" style={{ background: row.color }} />
                  <span className="vip-queue-main">
                    <span className="vip-queue-title">{row.title}</span>
                    <span className="vip-queue-sub">{row.sub}</span>
                  </span>
                  <span className="vip-queue-count-num">{row.count}</span>
                  <span className="vip-queue-chevron" aria-hidden="true">›</span>
                </button>
              ))
          )}
        </div>
      )}

      <button type="button" className="vip-t2-worth-row" aria-expanded={closingOpen} onClick={() => toggle('closing')}>
        <span className="vip-t2-worth-bar vip-t2-worth-bar-closing" aria-hidden="true" />
        <span className="vip-t2-worth-main">
          <span className="vip-t2-worth-title">Closing next</span>
          <span className="vip-t2-worth-sub">Leads expected to close soonest</span>
        </span>
        <span className="vip-t2-worth-num">{closing.length}</span>
        <span className={closingOpen ? 'vip-t2-chev vip-t2-chev-open' : 'vip-t2-chev'} aria-hidden="true">›</span>
      </button>
      {closingOpen && (
        <div className="vip-t2-worth-body">
          {closing.length === 0 ? (
            <p className="vip-empty">No leads with a close date coming up.</p>
          ) : (
            closing.map((lead) => (
              <Link key={lead.id} to={`/leads/${lead.id}`} className="vip-row vip-clickable" style={{ textDecoration: 'none' }}>
                <div className="vip-row-main">
                  <div className="vip-row-title">
                    {leadDisplayName(lead)}
                    <BdmChip bdmEmployeeId={lead.bdm_employee_id} />
                  </div>
                </div>
                <div className="vip-row-side">
                  <div className="vip-row-value">{formatCurrencyCompact(lead.quote_value)}</div>
                  <div className="vip-row-meta">
                    {formatDate(lead.estimated_close_date)}
                    {lead.closure_probability != null ? ` · ${lead.closure_probability}%` : ''}
                  </div>
                </div>
              </Link>
            ))
          )}
        </div>
      )}
    </section>
  )
}

// The page's single focal point: how the rep stands against target, with the
// same four Done-today tiles folded into the same block (2x2 on a phone, one
// row beside the bar on desktop). The bar is rust until the target is hit,
// then green — a fixed colour by the owner's choice (2026-12), deliberately
// insistent so a rep notices where they stand.
function TodayHero({ target, period, onPeriodChange, doneTiles }) {
  // Targets aren't set on Seaform yet, so there is no pace half there.
  if (!CONFIG.targets && doneTiles.length === 0) return null

  return (
    <section className="vip-t2-card vip-t2-hero" aria-label={CONFIG.targets ? "Today's pace" : 'Done today'}>
      {CONFIG.targets && <div className="vip-t2-hero-pace">
        <div className="vip-t2-hero-head">
          <h2 className="vip-t2-card-title">Today's pace</h2>
          {target !== null && (
            <div className="vip-t2-seg" role="group" aria-label="Target period">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  title={opt.label}
                  aria-label={opt.label}
                  aria-pressed={period === opt.value}
                  className={period === opt.value ? 'vip-t2-seg-btn vip-active' : 'vip-t2-seg-btn'}
                  onClick={() => onPeriodChange(opt.value)}
                >
                  {opt.short}
                </button>
              ))}
            </div>
          )}
        </div>

        {target === undefined ? (
          <p className="vip-empty">Loading…</p>
        ) : target === null ? (
          <p className="vip-empty">No target set for this period.</p>
        ) : (
          <TargetBar target={target} period={period} />
        )}
      </div>}

      {doneTiles.length > 0 && (
        <div className="vip-t2-hero-done">
          <div className="vip-t2-hero-done-label">Done today</div>
          <DayKpiStrip kpis={doneTiles} />
        </div>
      )}
    </section>
  )
}

function TargetBar({ target, period }) {
  const pct = target.value > 0 ? Math.round((target.actual / target.value) * 100) : 0
  const hit = pct >= 100
  const toGo = Math.max(0, target.value - target.actual)
  const daysLeft = daysLeftLabel(period)

  return (
    <div className={hit ? 'vip-t2-target vip-t2-target-hit' : 'vip-t2-target'}>
      <div className="vip-t2-target-top">
        <span className="vip-t2-target-amounts">
          <span className="vip-t2-target-value">{formatCurrencyCompact(target.actual)}</span>
          <span className="vip-t2-target-of">of {formatCurrencyCompact(target.value)}</span>
        </span>
        <span className="vip-t2-target-pct">{pct}%</span>
      </div>
      <div
        className="vip-t2-track"
        role="progressbar"
        aria-label="Order value against target"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, pct)}
      >
        <div className="vip-t2-fill" style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <div className="vip-t2-target-foot">
        <span>{hit ? 'Target reached' : `${formatCurrencyCompact(toGo)} to go`}</span>
        {daysLeft && <span>{daysLeft}</span>}
      </div>
    </div>
  )
}

export default Home
