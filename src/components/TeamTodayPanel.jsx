import { useState } from 'react'
import { fetchDayReview } from '../lib/dayReviewQueries'
import { buildDayRows, buildDayTotals, buildDayKpis, withSingleFollowUpNumber, buildDaySheetPanel, buildDayTilePanel } from '../lib/dayReview'
import { buildAgeingPanel } from '../lib/attention'
import { useAttentionBuckets } from '../hooks/useAttentionBuckets'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { rescheduleFollowUp, reminderSavedMessage } from '../lib/followUpQueries'
import { todayISO } from '../lib/followupDates'
import DayReviewCard from './DayReviewCard'
import { DayKpiStrip } from './DayReviewHeader'
import FollowUpForm from './FollowUpForm'
import DrilldownPanel from './DrilldownPanel'

// "Your team today" — one supervisor's team day, shared by BOTH supervising
// roles: the sales coordinator's Today screen and the sales manager's "My
// team" tab.
//
// EXTRACTED, not written fresh (2026-09-03). This is CoordinatorToday.jsx's
// own body, lifted verbatim and parameterised. The alternative was a second
// copy inside ManagerToday differing only in which attention buckets it
// shows — and this repo has already paid for that shape twice (BottomNav's
// duplicated capability flags cost a coordinator two core actions on an
// entire breakpoint; the mobile/desktop quick-actions props on LeadDetail
// were nearly the same story). One rendering, two callers.
//
// What each caller supplies, and why it's a prop rather than a role check
// inside here:
//   execs         — the roster. The caller fetches it (fetchMyTeamExecs for
//                   a coordinator, fetchMyManagedExecs for a manager), so
//                   this component never needs to know which role it is
//                   serving. Every query below is RLS-driven and
//                   role-agnostic; scoping "my team" only ever means passing
//                   a smaller array in.
//   attentionKeys — which of computeAttentionBuckets' 5 buckets to surface.
//                   A coordinator sees 2 (the Phase 4 spec's own scope); a
//                   manager sees all 5 (the owner's ruling, 2026-09-03).
//                   Order is the caller's, so the list reads deliberately
//                   rather than in whatever order the buckets happen to come
//                   back.
//   heroTitle / attentionTitle — copy only. "Your team" reads correctly for
//                   both roles, so the drill-down's scope label is fixed.
//
// Deliberately NOT here, unchanged from CoordinatorToday's original scope: a
// date picker (Dashboard already owns past-day review, already team-scoped
// for both roles) and a team target/attainment card.
function TeamTodayPanel({
  employee,
  execs,
  attentionKeys = ['stale', 'followups_overdue'],
  heroTitle = 'Your team today',
  attentionTitle = "Needs your team's attention",
  // Inline row actions in the red-flag drill-down: swipe a lead to set a
  // follow-up on it without leaving the queue. Off by default so the
  // coordinator's Today screen keeps behaving exactly as it did before this
  // component existed; the sales manager turns it on. Only the follow-up
  // half is ever enabled — see the allowLogCall argument below.
  rowActions = false,
}) {

  const [panel, setPanel] = useState(null)
  const [selectedExecId, setSelectedExecId] = useState(null)

  const [addingFollowUp, setAddingFollowUp] = useState(false)
  const [pickedExec, setPickedExec] = useState(null)
  const [savedNote, setSavedNote] = useState(null)

  // Same day-scoped fetch Home.jsx's own "Done today" runs — RLS alone
  // decides whose rows come back (this supervisor's team, via
  // coordinator_team_select or manager_team_select), so the call is
  // byte-identical for either role.
  // Remembered on the device (instant open — src/lib/queryClient.js), keyed
  // by the day.
  const today = todayISO()
  const dayQuery = useCachedQuery(['today', 'day-review', today], () => fetchDayReview(today), {
    enabled: Boolean(employee?.id),
  })
  const dayData = dayQuery.result ?? null


  const dayRows = dayData ? buildDayRows(execs, dayData, false) : []
  const dayTotals = buildDayTotals(dayRows)
  // Execs with at least one thing logged today — the hero's "N of M" line.
  const loggedCount = dayRows.filter((r) => r.total > 0).length
  const dayKpis = dayData
    ? withSingleFollowUpNumber(buildDayKpis(dayData, dayRows, false, (key) =>
        setPanel(buildDayTilePanel(key, { data: dayData, employees: execs, dateISO: todayISO(), scopeLabel: 'Your team' }))
      ))
    : []

  // RLS already scopes this to the supervisor's team, so the red-flags
  // queue needs no owner filter the way Home's personal one does — see
  // useAttentionBuckets.
  const attentionBuckets = useAttentionBuckets(employee?.id)

  // Mapped over attentionKeys rather than filtering the buckets, so the
  // caller's chosen ORDER is what renders. A key with no matching bucket is
  // dropped rather than throwing — attention.js owns that list, and a rename
  // there should quietly show one row fewer, not blank the screen.
  const redFlagRows = attentionBuckets
    ? attentionKeys
        .map((key) => attentionBuckets.find((b) => b.key === key))
        .filter(Boolean)
        .map((bucket) => ({
          key: bucket.key,
          title: bucket.title,
          sub: bucket.sub,
          count: bucket.count,
          color: bucket.color,
          // viewerEmployeeId is the acting supervisor: it becomes
          // `created_by` on the follow-up the row action creates, so the
          // rep sees who asked for it ("Assigned by {name}"). The final
          // `false` withholds "Log call" — a supervisor's queue may nudge,
          // not claim credit for, a rep's work.
          onOpen: () => setPanel(buildAgeingPanel(bucket, 'Your team', employee?.id ?? null, rowActions, false)),
        }))
    : []
  const redFlagTotal = redFlagRows.reduce((s, r) => s + r.count, 0)

  function openDaySheet(employeeId) {
    if (!dayData) return
    const emp = execs.find((e) => e.id === employeeId)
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

  function closeAssignForm() {
    setAddingFollowUp(false)
    setPickedExec(null)
  }

  return (
    <>
      {/* ---------- Hero (brand v2, 2026-12: the owner Today's hero, so the
          three team screens match): headcount, who has logged anything, and
          the team's day in 4 tiles. The caller's page wrapper carries
          .vip-t2 .vip-o2, which is what styles everything below. ---------- */}
      <section className="vip-t2-card vip-t2-hero vip-o2-hero" aria-labelledby="vip-team2-title">
        <div className="vip-o2-team">
          <h2 id="vip-team2-title" className="vip-t2-card-title">{heroTitle}</h2>
          <div className="vip-o2-headcount">
            <span className="vip-o2-headcount-num">{execs.length}</span>
            <span className="vip-o2-headcount-label">sales exec{execs.length === 1 ? '' : 's'}</span>
          </div>
          {dayData && execs.length > 0 && (
            <p className="vip-o2-logged">
              <span className="vip-o2-logged-dot" aria-hidden="true" />
              {loggedCount} of {execs.length} {loggedCount === 1 && execs.length === 1 ? 'has' : 'have'} logged something today
            </p>
          )}
        </div>
        <div className="vip-o2-done">
          <div className="vip-t2-hero-done-label">Done today, whole team</div>
          {dayData ? <DayKpiStrip kpis={dayKpis} /> : <p className="vip-empty">Loading…</p>}
        </div>
      </section>

      {/* ---------- Overview: the team day table, reused verbatim from
          Dashboard's own Today period. Full width (owner's choice,
          2026-12-04), with the attention card below it. ---------- */}
      <DayReviewCard
        rows={dayRows}
        totals={dayTotals}
        isPast={false}
        onOpenExec={openDaySheet}
        selectedExecId={selectedExecId}
        title="What each exec did today"
      />

      {/* ---------- Act now: team red flags + assigning a follow-up to a
          team member, the same "+ Assign follow-up" pattern
          EmployeeProfile.jsx already establishes for owner→exec. Full width
          under the table (owner's choice, 2026-12-04). ---------- */}
      <section className="vip-t2-card" aria-labelledby="vip-team2-attention-title">
        <div className="vip-t2-card-head">
          <div className="vip-t2-card-title-wrap">
            <h2 id="vip-team2-attention-title" className="vip-t2-card-title">{attentionTitle}</h2>
            {redFlagTotal > 0 && <span className="vip-t2-count">{redFlagTotal}</span>}
          </div>
          <button
            type="button"
            className="vip-t2-link"
            onClick={() => {
              setSavedNote(null)
              if (addingFollowUp) closeAssignForm()
              else setAddingFollowUp(true)
            }}
          >
            {addingFollowUp ? 'Cancel' : '+ Assign follow-up'}
          </button>
        </div>

        {addingFollowUp && (
          <div className="vip-t2-card-pad">
            <label className="vip-field">
              Who is this for? *
              <select
                className="vip-select"
                value={pickedExec?.id ?? ''}
                onChange={(e) => setPickedExec(execs.find((emp) => String(emp.id) === e.target.value) ?? null)}
              >
                <option value="">— Choose a sales exec —</option>
                {execs.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
            </label>

            {pickedExec && (
              <FollowUpForm
                assignedTo={pickedExec.id}
                createdBy={employee.id}
                onSaved={(row) => {
                  setSavedNote(reminderSavedMessage(row, pickedExec.name))
                  closeAssignForm()
                }}
                onCancel={closeAssignForm}
              />
            )}
          </div>
        )}

        {savedNote && !addingFollowUp && <p className="vip-success vip-t2-card-pad" role="status" aria-live="polite">{savedNote}</p>}

        {!attentionBuckets ? (
          <p className="vip-empty vip-t2-card-pad">Loading…</p>
        ) : redFlagTotal === 0 ? (
          <p className="vip-empty vip-t2-card-pad">Nothing needs your attention right now.</p>
        ) : (
          redFlagRows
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

      <DrilldownPanel panel={panel} onClose={() => setPanel(null)} />
    </>
  )
}

export default TeamTodayPanel
