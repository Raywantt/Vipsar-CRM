import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { fetchActiveSalesExecs } from '../lib/employeeQueries'
import { fetchDayReview } from '../lib/dayReviewQueries'
import { buildDayRows, buildDayTotals, buildDayKpis, withSingleFollowUpNumber, buildDaySheetPanel, buildDayTilePanel } from '../lib/dayReview'
import { buildAgeingPanel } from '../lib/attention'
import { useAttentionBuckets } from '../hooks/useAttentionBuckets'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { fetchDueFollowUpsForEmployee, markFollowUpDone, cancelFollowUp, rescheduleFollowUp, reminderSavedMessage, lockedFollowUpIds } from '../lib/followUpQueries'
import { todayISO } from '../lib/followupDates'
import DayReviewCard from '../components/DayReviewCard'
import { DayKpiStrip } from '../components/DayReviewHeader'
import FollowUpForm from '../components/FollowUpForm'
import FollowUpList from '../components/FollowUpList'
import DrilldownPanel from '../components/DrilldownPanel'
import TodayGreetingHeader from '../components/TodayGreetingHeader'
import BdmPoolCard from '../components/BdmPoolCard'
import { errorMessage } from '../lib/errorMessage'
import { useBrandV2Page } from '../hooks/useBrandV2Page'

// The owner's Today screen — a bird's-eye view of the whole sales team's
// day, not a personal activity tracker. An owner doesn't log activities,
// rarely has follow-ups of their own, and doesn't touch leads or send
// quotes themselves, so Home.jsx's rep-shaped "Done today" hero and
// personal work queue read as a wall of zeros for this role (real feedback,
// 2026-09-01 — every tile on the original shared Home screen was blank for
// the owner). This is structurally the same screen as CoordinatorToday.jsx
// — same Day Review plumbing, same Hero → Overview → Act-now grammar — just
// scoped to *every* active sales exec (fetchActiveSalesExecs, unfiltered)
// instead of one coordinator's team. Kept as its own file rather than a
// shared component with CoordinatorToday: the two differ in roster source,
// in how many attention categories they surface, and in carrying a personal
// reminders card here that CoordinatorToday has no equivalent of — three
// real differences, not one abstraction away from being the same screen.
//
// Two-only attention categories (stale leads, overdue follow-ups) rather
// than all 5 computeAttentionBuckets produces, and personal reminders kept
// as a small secondary card rather than full Home.jsx billing — both
// deliberate choices, confirmed with the owner rather than assumed.
//
// Brand v2 (2026-12-04, screen 2 of the rollout — see CLAUDE.md): the
// owner's screen is desktop-first and leads with "who's doing what today":
// the BDM pool (only when leads wait), then one hero card with the headcount
// and the 4 team tiles, then the full team table, then Needs attention and
// Your reminders side by side. No "quiet exec" flag (owner's choice) — the
// busiest-first sort already sinks an empty row to the bottom.
function OwnerToday() {
  const { employee } = useAuth()
  useBrandV2Page()

  const [panel, setPanel] = useState(null)
  const [selectedExecId, setSelectedExecId] = useState(null)

  const [followUps, setFollowUps] = useState([])
  const [addingFollowUp, setAddingFollowUp] = useState(false)
  const [savedNote, setSavedNote] = useState(null)
  const [followUpError, setFollowUpError] = useState(null)

  // Remembered on the device (instant open — src/lib/queryClient.js): a
  // repeat open paints these at once and refreshes behind the "Updating…"
  // pill. The day review and reminders are keyed by the day, so yesterday's
  // never stand in for today's.
  const enabled = Boolean(employee?.id)
  const today = todayISO()
  const execsQuery = useCachedQuery(['today', 'execs'], fetchActiveSalesExecs, { enabled })
  const dayQuery = useCachedQuery(['today', 'day-review', today], () => fetchDayReview(today), { enabled })
  // The owner's own occasional reminders — a real but small use case
  // ("a few times which they want to remember themselves"), so this stays
  // its own personal fetch rather than folded into the org-wide data above.
  const followUpsQuery = useCachedQuery(
    ['today', 'due-follow-ups', employee?.id, today],
    () => fetchDueFollowUpsForEmployee(employee.id),
    { enabled }
  )

  const employees = execsQuery.result?.data ?? []
  const employeesLoaded = execsQuery.result !== undefined
  const loadError = useMemo(
    () => (execsQuery.result?.error ? errorMessage(execsQuery.result.error) : null),
    [execsQuery.result]
  )
  const dayData = dayQuery.result ?? null

  // The list is also edited in place by the row actions below (done, cancel,
  // reschedule), so it lives in state seeded from the query — and re-seeded
  // whenever the query refreshes.
  useEffect(() => {
    const res = followUpsQuery.result
    if (res && !res.error) setFollowUps(res.data ?? [])
  }, [followUpsQuery.result])

  const dayRows = dayData ? buildDayRows(employees, dayData, false) : []
  const dayTotals = buildDayTotals(dayRows)
  const dayKpis = dayData
    ? withSingleFollowUpNumber(buildDayKpis(dayData, dayRows, false, (key) =>
        setPanel(buildDayTilePanel(key, { data: dayData, employees, dateISO: todayISO(), scopeLabel: 'Your team' }))
      ))
    : []

  // Org-wide under the owner's RLS — see useAttentionBuckets.
  const attentionBuckets = useAttentionBuckets(employee?.id)

  // Just the 2 most urgent categories, matching CoordinatorToday's own
  // scope — confirmed with the owner rather than defaulting to all 5, to
  // keep a screen billed as "brief" actually brief.
  const attentionRows = attentionBuckets
    ? ['stale', 'followups_overdue'].map((key) => {
        const bucket = attentionBuckets.find((b) => b.key === key)
        return {
          key,
          title: bucket.title,
          sub: bucket.sub,
          count: bucket.count,
          color: bucket.color,
          onOpen: () => setPanel(buildAgeingPanel(bucket, 'Your team', null, false)),
        }
      })
    : []
  const attentionTotal = attentionRows.reduce((s, r) => s + r.count, 0)
  const loggedCount = dayRows.filter((r) => r.total > 0).length

  function openDaySheet(employeeId) {
    if (!dayData) return
    const emp = employees.find((e) => e.id === employeeId)
    if (!emp) return
    setSelectedExecId(employeeId)
    setPanel(
      buildDaySheetPanel({
        employee: emp,
        data: dayData,
        dateISO: todayISO(),
        isPast: false,
        changesUnavailable: dayData.changesUnavailable,
        changeLogStart: null,
        onReschedule: rescheduleFollowUp,
      })
    )
  }

  async function handleMarkDone(id) {
    const { data, error } = await markFollowUpDone(id)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    setFollowUps((prev) => prev.filter((f) => f.id !== data.id))
  }

  async function handleReschedule(id, dueDate) {
    const { error } = await rescheduleFollowUp(id, dueDate)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    setFollowUps((prev) => prev.filter((f) => f.id !== id))
  }

  async function handleCancelFollowUp(id, reason) {
    const { error } = await cancelFollowUp(id, reason)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    setFollowUps((prev) => prev.filter((f) => f.id !== id))
  }

  return (
    <div className="vip-wide vip-pad-fab-overhang vip-t2 vip-o2">
      <TodayGreetingHeader employee={employee} />

      {/* Leads a BDM sent over, waiting for the owner to assign — first thing
          on the page (owner's ruling), and absent entirely when none wait.
          Rendered outside the roster's loading gate so a slow roster can't
          hide it; Assign stays disabled until the roster arrives. */}
      <BdmPoolCard execs={employees} />

      {!employeesLoaded ? (
        <p className="vip-empty">Loading your team…</p>
      ) : loadError ? (
        <p className="vip-error" role="alert">{loadError}</p>
      ) : (
        <>
          {/* ---------- Hero: who has logged anything, and the team's day in
              4 tiles. ---------- */}
          <section className="vip-t2-card vip-t2-hero vip-o2-hero" aria-labelledby="vip-o2-team-title">
            <div className="vip-o2-team">
              <h2 id="vip-o2-team-title" className="vip-t2-card-title">Your team today</h2>
              <div className="vip-o2-headcount">
                <span className="vip-o2-headcount-num">{employees.length}</span>
                <span className="vip-o2-headcount-label">sales exec{employees.length === 1 ? '' : 's'}</span>
              </div>
              {dayData && employees.length > 0 && (
                <p className="vip-o2-logged">
                  <span className="vip-o2-logged-dot" aria-hidden="true" />
                  {loggedCount} of {employees.length} {loggedCount === 1 && employees.length === 1 ? 'has' : 'have'} logged something today
                </p>
              )}
            </div>
            <div className="vip-o2-done">
              <div className="vip-t2-hero-done-label">Done today, whole team</div>
              {dayData ? <DayKpiStrip kpis={dayKpis} /> : <p className="vip-empty">Loading…</p>}
            </div>
          </section>

          {/* ---------- Overview: what every sales exec has done today,
              the exact same team table Dashboard's own Today period already
              renders. Full width (owner's choice, 2026-12-04): eleven columns
              and the rows that open in place don't fit beside another card. */}
          <DayReviewCard
            rows={dayRows}
            totals={dayTotals}
            isPast={false}
            onOpenExec={openDaySheet}
            selectedExecId={selectedExecId}
            title="What each exec did today"
          />

          <div className="vip-o2-cols">
            {/* ---------- Act now: the 2 attention buckets, org-wide. ---------- */}
            <section className="vip-t2-card" aria-labelledby="vip-o2-attention-title">
              <div className="vip-t2-card-head">
                <div className="vip-t2-card-title-wrap">
                  <h2 id="vip-o2-attention-title" className="vip-t2-card-title">Needs attention</h2>
                  {attentionTotal > 0 && <span className="vip-t2-count">{attentionTotal}</span>}
                </div>
                <span className="vip-t2-card-note">Whole company</span>
              </div>
              {!attentionBuckets ? (
                <p className="vip-empty vip-t2-card-pad">Loading…</p>
              ) : attentionTotal === 0 ? (
                <p className="vip-empty vip-t2-card-pad">Nothing needs attention right now.</p>
              ) : (
                attentionRows
                  .filter((r) => r.count > 0)
                  .map((row) => (
                    <button key={row.key} type="button" className="vip-t2-worth-row" onClick={row.onOpen}>
                      <span className="vip-t2-worth-bar" style={{ background: row.color }} aria-hidden="true" />
                      <span className="vip-t2-worth-main">
                        <span className="vip-t2-worth-title">{row.title}</span>
                        <span className="vip-t2-worth-sub">{row.sub}</span>
                      </span>
                      <span className="vip-t2-worth-num">{row.count}</span>
                      <span className="vip-t2-chev" aria-hidden="true">›</span>
                    </button>
                  ))
              )}
            </section>

            {/* ---------- A small, secondary card — a few personal
                reminders, kept out of the owner's way but not gone. ---------- */}
            <section className="vip-t2-card" aria-labelledby="vip-o2-reminders-title">
              <div className="vip-t2-card-head">
                <div className="vip-t2-card-title-wrap">
                  <h2 id="vip-o2-reminders-title" className="vip-t2-card-title">Your reminders</h2>
                  {followUps.length > 0 && <span className="vip-t2-count">{followUps.length}</span>}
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
              {followUps.length === 0 ? (
                <p className="vip-empty vip-t2-card-pad">Nothing due today.</p>
              ) : (
                <FollowUpList
                  followUps={followUps}
                  viewerId={employee.id}
                  onMarkDone={handleMarkDone}
                  onCancel={handleCancelFollowUp}
                  onReschedule={handleReschedule}
                  lockedIds={lockedFollowUpIds(followUps)}
                  emptyLabel="Nothing due today."
                  quickActions
                />
              )}
            </section>
          </div>
        </>
      )}

      <DrilldownPanel panel={panel} onClose={() => setPanel(null)} />
    </div>
  )
}

export default OwnerToday
