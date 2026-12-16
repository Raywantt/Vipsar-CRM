import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { officeDayDetail } from '../lib/officeDay'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useHeaderOverride } from '../contexts/HeaderContext'
import { rangeForPreset } from '../lib/dateRanges'
import { periodForPreset } from '../lib/targetPeriods'
import { fetchDecidedStageHistory, fetchLastActivityPerLead, fetchLeadsForBreakdown, fetchStageHistoryForFunnel } from '../lib/dashboardQueries'
import { fetchDashboardPeriod } from '../lib/screenQueries'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { fetchTargetsForPeriod, fetchWonStageHistory } from '../lib/targetQueries'
import { fetchAccompaniedLogForEmployee, fetchActiveSalesExecs, fetchActivityLogForEmployee, fetchEmployeeProfile } from '../lib/employeeQueries'
import { fetchFollowUpsForEmployee, markFollowUpDone, cancelFollowUp, rescheduleFollowUp, reopenFollowUp, compareFollowUps, lockedFollowUpIds } from '../lib/followUpQueries'
import { computeActivityActuals, computeOrderValueActuals, computeQuoteSentActuals, computeWonCountActuals, targetFor } from '../components/TargetsVsActualsCard'
import { computeStale7Bucket, STALE_DAYS, ATTENTION_DAYS, staleGateDays, buildLastStageChangeByLead } from '../lib/attention'
import { dealValueFor } from '../lib/pipelineValue'
import BdmChip from '../components/BdmChip'
import { ACTIVITY_TYPES, ACTIVITY_LABELS } from '../lib/activityTypes'
import { stageChipClass, attainmentTone } from '../lib/statusColors'
import { stageLabel } from '../lib/leadStageOptions'
import { leadDisplayName, leadSiteLabel } from '../lib/leadName'
import { formatCurrencyCompact } from '../lib/format'
import { getInitials } from '../lib/initials'
import { roleLabel } from '../lib/roles'
import { parseTimestamp } from '../lib/dbTime'
import { todayISO } from '../lib/followupDates'
import FollowUpForm from '../components/FollowUpForm'
import FollowUpList from '../components/FollowUpList'
import ShowMoreRows from '../components/ShowMoreRows'
import { errorMessage } from '../lib/errorMessage'
import { CONFIG } from '../lib/businessConfig'

const GOOD = '#0f6b6b'
const OK = '#b8791f'
const BAD = '#b4232a'
// Same muted grey attention.js's ownerRows use for "not enough to alarm
// over" — reused here for "no data to judge at all", not a new token.
const NEUTRAL = '#9aa5a6'

const PERIOD_OPTIONS = ['week', 'month', 'quarter']

// fetchFollowUpsForEmployee returns every follow-up ever assigned to this
// exec, any status — years of Done/Cancelled rows on a long-tenured rep.
// Rendered in chunks, revealed in place — see ShowMoreRows.
const FOLLOWUP_ROW_CHUNK = 40

// "Leads assigned" is every OPEN lead this exec owns, no natural cap — the
// legacy-import reps carry 80-150+ leads each. Rendered in chunks, revealed
// in place — see ShowMoreRows.
const LEADS_ROW_CHUNK = 40

const EVERY_METRIC_TILE = [
  { key: 'order_value', label: 'Order value', money: true },
  { key: 'site_visit', label: 'Site visits' },
  { key: 'call', label: 'Calls made' },
  { key: 'rfq_raised', label: 'RFQs raised' },
  { key: 'quote_sent', label: 'Offers sent' },
  { key: 'won_count', label: 'Bookings' },
]
const METRIC_TILES = EVERY_METRIC_TILE.filter((m) => CONFIG.rfqDesk || m.key !== 'rfq_raised')

const STAGE_NEXT_ACTION = {
  calling: 'First call due',
  presentation: 'Book presentation',
  joinery_follow_up: 'Joinery follow up',
  rfq: 'Raise RFQ',
  quote_submission: 'Submit quote',
  negotiation: 'Close negotiation',
  enquiry: 'First call due',
  showroom_visit: 'Book showroom visit',
  measurement: 'Take measurements',
  design: 'Prepare design',
  quote: 'Submit quote',
  on_hold: 'Follow up when due',
}

// Reads the shared constants rather than repeating their values. Same fix
// LeadDetail's health pill got on 2026-08-10; this call site was missed. The
// numbers are identical today, so nothing renders differently — but retuning
// STALE_DAYS or ATTENTION_DAYS would otherwise have left this one screen
// confidently colouring by the old thresholds.
//
// `days == null` real bug fix: a lead with no activity and no created_at
// (see leadsAssigned below) used to reach here as a fake ~20687 (epoch
// fallback from new Date(null)) and render solid red. Genuinely unknown now
// renders as neutral grey instead of the worst possible color.
// `gate` is the age floored at HISTORY_STARTS_AT (attention.js); `days` stays
// the real one and is what the row prints. Passing only `days` here would
// paint 300+ legacy leads solid red on a screen whose own stale STAT, which
// reads computeStale7Bucket, correctly reports zero.
function touchColor(days, gate = days) {
  if (days == null) return NEUTRAL
  if (gate == null) return NEUTRAL
  return gate >= ATTENTION_DAYS ? BAD : gate >= STALE_DAYS ? OK : GOOD
}

function leadTitle(lead) {
  return leadDisplayName(lead)
}

// The Activity log card's list: what they logged, plus meetings they went
// ALONG to on a colleague's lead (accompaniedQueries.js), newest first and
// capped at the same 20 fetchActivityLogForEmployee already caps at. Only
// this card merges them — every count on this page reads `activities`, and an
// accompanied meeting is shown, never counted.
const ACTIVITY_LOG_LIMIT = 20

function mergeActivityLog(logged, accompanied) {
  return [...logged, ...accompanied]
    .sort((a, b) => (parseTimestamp(b.created_at)?.getTime() ?? 0) - (parseTimestamp(a.created_at)?.getTime() ?? 0))
    .slice(0, ACTIVITY_LOG_LIMIT)
}

function startOfISOWeek(date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  const day = d.getDay()
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day))
  return d
}

// One bucket per working day (week) / ISO week touched (month) / calendar
// month touched (quarter) — per DATA_CONTRACT.md §2. VIPSAR works Saturdays
// (see attention.js/CLAUDE.md), so Sunday is skipped in the 'week' view.
function buildChartBuckets(preset, range) {
  const buckets = []
  const cursor = new Date(range.start)
  cursor.setHours(0, 0, 0, 0)

  if (preset === 'week') {
    while (cursor <= range.end) {
      if (cursor.getDay() !== 0) {
        const start = new Date(cursor)
        const end = new Date(cursor)
        end.setHours(23, 59, 59, 999)
        buckets.push({ label: cursor.toLocaleDateString('en-IN', { weekday: 'short' }), start, end })
      }
      cursor.setDate(cursor.getDate() + 1)
    }
    return buckets
  }

  if (preset === 'month') {
    let currentWeekStart = null
    while (cursor <= range.end) {
      const weekStart = startOfISOWeek(cursor)
      if (!currentWeekStart || weekStart.getTime() !== currentWeekStart.getTime()) {
        currentWeekStart = weekStart
        buckets.push({ label: `W${buckets.length + 1}`, start: new Date(cursor), end: new Date(cursor.setHours(23, 59, 59, 999)) })
      } else {
        buckets[buckets.length - 1].end = new Date(new Date(cursor).setHours(23, 59, 59, 999))
      }
      cursor.setDate(cursor.getDate() + 1)
      cursor.setHours(0, 0, 0, 0)
    }
    return buckets
  }

  // quarter: one per calendar month touched
  let currentMonth = null
  while (cursor <= range.end) {
    const m = cursor.getMonth()
    if (currentMonth !== m) {
      currentMonth = m
      buckets.push({ label: cursor.toLocaleDateString('en-IN', { month: 'short' }), start: new Date(cursor), end: new Date(cursor.setHours(23, 59, 59, 999)) })
    } else {
      buckets[buckets.length - 1].end = new Date(new Date(cursor).setHours(23, 59, 59, 999))
    }
    cursor.setDate(cursor.getDate() + 1)
    cursor.setHours(0, 0, 0, 0)
  }
  return buckets
}

function inBucket(date, bucket) {
  const t = new Date(date).getTime()
  return t >= bucket.start.getTime() && t <= bucket.end.getTime()
}

// Blended attainment = mean of the six metric ratios, each capped at 100%,
// skipping metrics with no target set (same "skip when no target" rule
// DashboardHeatmap's Overall column already uses) — per DATA_CONTRACT.md §3.
// Capped at exactly 100%, not above it (owner's ruling, 2026-09-10, same
// change applied to TargetsVsActualsCard.jsx's own ATTAINMENT_CAP — see that
// file's comment): a metric already at or past its target contributes its
// maximum, full credit, and no more, so overperforming on one metric can't
// inflate this rank past what hitting every target outright would give.
function blendedAttainment(actuals, targets, execId) {
  const ratios = METRIC_TILES.map((m) => {
    const t = targetFor(targets, execId, m.key)
    if (!t) return null
    const a = actuals[m.key]?.get(execId) ?? 0
    return Math.min(a / t, 1)
  }).filter((r) => r != null)
  if (!ratios.length) return null
  return Math.round((ratios.reduce((s, r) => s + r, 0) / ratios.length) * 100)
}

function EmployeeProfile() {
  const { id } = useParams()
  const execId = Number(id)
  const navigate = useNavigate()
  const { employee: viewer } = useAuth()
  const { setOverride } = useHeaderOverride()
  const [searchParams, setSearchParams] = useSearchParams()

  const isOwner = viewer?.role === 'owner'
  const isCoordinator = viewer?.role === 'sales_coordinator'
  const isManager = viewer?.role === 'sales_manager'
  const isSelf = viewer?.id === execId
  const preset = PERIOD_OPTIONS.includes(searchParams.get('period')) ? searchParams.get('period') : 'month'
  const range = rangeForPreset(preset)
  const period = periodForPreset(preset)

  const [followUps, setFollowUps] = useState([])
  const [followUpError, setFollowUpError] = useState(null)
  const [addingFollowUp, setAddingFollowUp] = useState(false)
  const [visibleFollowUps, setVisibleFollowUps] = useState(FOLLOWUP_ROW_CHUNK)
  const [visibleLeads, setVisibleLeads] = useState(LEADS_ROW_CHUNK)
  // Activity card: which type the rhythm strip is filtered to, or null for
  // all. Cleared whenever the period changes — a type with rows this month
  // may have none last quarter, and a filter surviving into an empty strip
  // reads as "no activity" rather than "no activity OF THIS TYPE".
  const [selectedType, setSelectedType] = useState(null)

  useEffect(() => {
    setSelectedType(null)
  }, [execId, preset])

  // Role guard — a sales exec may only open their own page (FLOW.md §4); a
  // sales_coordinator may open any exec who reports to them, same amount of
  // detail as the owner gets, nobody else's. RLS on activities/leads/targets
  // already returns empty for anyone else's data, but `employees` itself is
  // openly readable by any active employee (see Schema/rls_policies.sql), so
  // without this the fetch effects below would still successfully pull a
  // colleague's profile row before the redirect below ever fires — React
  // runs every effect scheduled on the initial mount in the same pass,
  // `navigate()` doesn't preempt them. Every data-fetch effect below is
  // gated on `allowed` for exactly that reason, not just this redirect.
  //
  // A coordinator's answer isn't knowable from role + id alone the way
  // owner/self are — it depends on this exec's own coordinator_id, which
  // only arrives once fetchEmployeeProfile resolves. `pendingSupervisorCheck`
  // marks that "still finding out" window so the redirect (and the final
  // render guard below) wait for it instead of bouncing a legitimate
  // coordinator before their own team-membership check has even run.
  const canOpenDirectly = isOwner || isSelf
  // Both supervising roles answer the same way and for the same reason: their
  // right to this page depends on a column of the PROFILE row (coordinator_id
  // / manager_id), not on their own role plus the id in the URL, so neither
  // can be decided until fetchEmployeeProfile resolves. `pendingSupervisorCheck`
  // marks that "still finding out" window so the redirect (and the render
  // guard below) wait for it instead of bouncing a legitimate supervisor
  // before their own team-membership check has run.
  const isSupervisor = isCoordinator || isManager
  // Anyone whose access *could* end up true — gates the profile-row read, the
  // one read a supervisor needs before `allowed` itself can be computed.
  const mayAttempt = canOpenDirectly || isSupervisor
  const profileQuery = useCachedQuery(['emp', 'profile', execId], () => fetchEmployeeProfile(execId), {
    enabled: Boolean(viewer) && mayAttempt,
  })
  const profileEmployee = profileQuery.result && !profileQuery.result.error ? profileQuery.result.data : null
  const profileError = profileQuery.result?.error ? errorMessage(profileQuery.result.error) : null
  const pendingSupervisorCheck = isSupervisor && !canOpenDirectly && profileEmployee == null && profileError == null
  const isMyTeamMember = isCoordinator && profileEmployee != null && profileEmployee.coordinator_id === viewer?.id
  const isMyManagedMember = isManager && profileEmployee != null && profileEmployee.manager_id === viewer?.id
  const allowed = canOpenDirectly || isMyTeamMember || isMyManagedMember

  useEffect(() => {
    if (!viewer || pendingSupervisorCheck) return
    if (!allowed) navigate('/dashboard', { replace: true })
  }, [viewer, pendingSupervisorCheck, allowed, navigate])

  // INSTANT OPEN — every read on this page is remembered on the device, and
  // the ones it shares with the Dashboard (period activities, the breakdown
  // leads, the stage histories, targets) use the Dashboard's own keys, so
  // having opened one warms the other. The access rules are unchanged: the
  // profile row (profileQuery, above) is read only by someone who could be
  // allowed, and nothing else until `allowed` is true.

  const execsQuery = useCachedQuery(['dash', 'active-execs'], fetchActiveSalesExecs, { enabled: Boolean(viewer) && allowed })
  // The rank pill compares this exec against a real peer group this session
  // can actually SEE. A supervisor's activities/leads/targets are RLS-scoped
  // to their own team, so a company-wide roster would score every outsider as
  // zero — not because they did nothing, but because their rows never arrive.
  // A manager's own row is added back: unlike a coordinator they carry a
  // quota, so on their own profile they are part of the group they're ranked in.
  const activeSalesExecs = useMemo(() => {
    const res = execsQuery.result
    if (!res || res.error) return []
    const all = res.data ?? []
    return isCoordinator
      ? all.filter((e) => e.coordinator_id === viewer.id)
      : isManager
        ? all.filter((e) => e.manager_id === viewer.id || e.id === viewer.id)
        : all
  }, [execsQuery.result, isCoordinator, isManager, viewer])

  // Edited in place by the row actions below, so the list is state seeded
  // from its remembered query (in a layout effect, so it's there in the
  // first paint) and re-seeded whenever the query refreshes.
  const followUpsQuery = useCachedQuery(['emp', 'followups', execId], () => fetchFollowUpsForEmployee(execId), {
    enabled: Boolean(viewer) && allowed,
  })
  useEffect(() => {
    setVisibleFollowUps(FOLLOWUP_ROW_CHUNK)
  }, [execId])
  useLayoutEffect(() => {
    const res = followUpsQuery.result
    if (!res || res.error) return
    setFollowUps(res.data ?? [])
  }, [followUpsQuery.result])

  // This card reviews the full history (Rule 5.4), so a closed follow-up
  // stays visible with its new status rather than being removed — unlike
  // Today's list, which is a "what do I still owe" queue and drops it.
  //
  // The errors are surfaced now. Both handlers used to `if (error) return`
  // with no message, which made a rejected write indistinguishable from the
  // reported "it didn't disappear after marking it done".
  async function handleMarkDone(id) {
    const { data, error } = await markFollowUpDone(id)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    setFollowUps((prev) => prev.map((f) => (f.id === data.id ? data : f)))
  }

  async function handleCancelFollowUp(id, reason) {
    const { data, error } = await cancelFollowUp(id, reason)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    setFollowUps((prev) => prev.map((f) => (f.id === data.id ? data : f)))
  }

  async function handleRescheduleFollowUp(id, dueDate) {
    const { data, error } = await rescheduleFollowUp(id, dueDate)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    setFollowUps((prev) => prev.map((f) => (f.id === data.id ? data : f)))
  }

  async function handleReopenFollowUp(id) {
    const { data, error } = await reopenFollowUp(id)
    if (error) { setFollowUpError(errorMessage(error)); return }
    setFollowUpError(null)
    setFollowUps((prev) => prev.map((f) => (f.id === data.id ? data : f)))
  }

  // Its own effect, keyed only on execId — not the leads-fetch effect below,
  // which also reruns on every Week/Month/Quarter toggle even though
  // myOpenLeads/leadsAssigned don't depend on the period at all. Resetting
  // there would collapse an expanded list back to 40 on every period click.
  useEffect(() => {
    setVisibleLeads(LEADS_ROW_CHUNK)
  }, [execId])

  const on = Boolean(range) && Boolean(viewer) && allowed
  const rangeKey = range ? `${range.start.toISOString()}~${range.end.toISOString()}` : 'none'
  const periodQuery = useCachedQuery(['dash', 'period', rangeKey], () => fetchDashboardPeriod(range), { enabled: on })
  const breakdownQuery = useCachedQuery(['dash', 'breakdown-leads'], () => fetchLeadsForBreakdown(), { enabled: on })
  const wonQuery = useCachedQuery(['dash', 'won-history'], fetchWonStageHistory, { enabled: on })
  const decidedQuery = useCachedQuery(['dash', 'decided-history'], () => fetchDecidedStageHistory(), { enabled: on })
  const targetsQuery = useCachedQuery(
    ['dash', 'targets', period?.periodType ?? '-', period?.periodValue ?? '-'],
    () => fetchTargetsForPeriod(period),
    { enabled: on && Boolean(period) }
  )
  const lastActivityQuery = useCachedQuery(['dash', 'last-activity-per-lead'], fetchLastActivityPerLead, {
    enabled: on,
  })
  const logQuery = useCachedQuery(
    ['emp', 'activity-log', execId, ACTIVITY_LOG_LIMIT],
    () => fetchActivityLogForEmployee(execId, ACTIVITY_LOG_LIMIT),
    { enabled: on }
  )
  const funnelQuery = useCachedQuery(['dash', 'funnel-history'], () => fetchStageHistoryForFunnel(), { enabled: on })
  const accompaniedQuery = useCachedQuery(['emp', 'accompanied', execId], () => fetchAccompaniedLogForEmployee(execId), {
    enabled: on,
  })
  // "Nothing for this period yet" — a remembered answer counts as something.
  // A read that failed counts as settled and shows as empty, as before.
  const loading = [periodQuery, breakdownQuery, wonQuery, decidedQuery, lastActivityQuery, logQuery, funnelQuery, accompaniedQuery]
    .concat(period ? [targetsQuery] : [])
    .some((q) => q.result === undefined)
  const rowsOf = (q) => (q.result && !q.result.error ? q.result.data ?? [] : [])
  const activities = useMemo(() => periodQuery.result?.data?.activities ?? [], [periodQuery.result])
  // Per exec, the target's own activity tallies — RFQs raised read from here,
  // through the same rule as the Dashboard's heatmap (computeActivityActuals,
  // with the RFQ desk's counted approvals keyed by whoever raised them).
  const rfqTargetActuals = useMemo(() => {
    const data = periodQuery.result?.data
    return computeActivityActuals(data?.activities ?? [], true, {
      liveFrom: data?.rfqLiveFrom ?? null,
      counted: data?.rfqCounted ?? [],
    })
  }, [periodQuery.result])
  const breakdownLeads = useMemo(() => rowsOf(breakdownQuery), [breakdownQuery.result]) // eslint-disable-line react-hooks/exhaustive-deps
  const wonStageHistory = useMemo(() => rowsOf(wonQuery), [wonQuery.result]) // eslint-disable-line react-hooks/exhaustive-deps
  const decidedStageHistory = useMemo(() => rowsOf(decidedQuery), [decidedQuery.result]) // eslint-disable-line react-hooks/exhaustive-deps
  const targets = useMemo(() => (period ? rowsOf(targetsQuery) : []), [targetsQuery.result, period]) // eslint-disable-line react-hooks/exhaustive-deps
  const lastActivityByLead = useMemo(() => {
    const map = new Map()
    rowsOf(lastActivityQuery).forEach((row) => {
      const existing = map.get(row.lead_id)
      if (!existing || new Date(row.created_at) > new Date(existing)) map.set(row.lead_id, row.created_at)
    })
    return map
  }, [lastActivityQuery.result]) // eslint-disable-line react-hooks/exhaustive-deps
  const lastStageChangeByLead = useMemo(
    () => buildLastStageChangeByLead(funnelQuery.result?.data),
    [funnelQuery.result]
  )
  const activityLog = useMemo(
    () => mergeActivityLog(rowsOf(logQuery), rowsOf(accompaniedQuery)),
    [logQuery.result, accompaniedQuery.result] // eslint-disable-line react-hooks/exhaustive-deps
  )

  const execName = profileEmployee?.name ?? ''
  useEffect(() => {
    if (!execName) return
    setOverride({ sub: execName })
    return () => setOverride(null)
  }, [execName, setOverride])

  if (!viewer || pendingSupervisorCheck) return null
  if (!allowed) return null
  if (profileError) return <div className="vip-wide"><p className="vip-error" role="alert">{profileError}</p></div>
  if (!profileEmployee) return <div className="vip-wide"><p className="vip-empty">Loading…</p></div>

  const actuals = {
    order_value: computeOrderValueActuals(wonStageHistory, range, true),
    site_visit: null,
    call: null,
    rfq_raised: null,
    quote_sent: computeQuoteSentActuals(breakdownLeads, range, true),
    won_count: computeWonCountActuals(wonStageHistory, range, true),
  }
  const activityCountFor = (execIdArg, activityType) =>
    activities.filter((a) => a.employee_id === execIdArg && a.activity_type === activityType).length
  // RFQs raised is the TARGET's count, the heatmap's own — fresh RFQs only,
  // and with the desk live, once per lead on the day it passed the technical
  // check (RFQ-DESK.md Step 6). It used to be a raw tally here, revised RFQs
  // included, so this tile and the owner's heatmap could disagree.
  const rfqCountFor = (execIdArg) => rfqTargetActuals.get(execIdArg)?.rfq_raised ?? 0
  const actualFor = (execIdArg, key) =>
    key === 'rfq_raised'
      ? rfqCountFor(execIdArg)
      : key === 'site_visit' || key === 'call'
      ? activityCountFor(execIdArg, key)
      : actuals[key].get(execIdArg) ?? 0

  const myLeads = breakdownLeads.filter((l) => l.owner_employee_id === execId)
  const myOpenLeads = myLeads.filter((l) => !['won', 'lost'].includes(l.current_stage ?? 'calling'))
  // This page's own "Stale leads" stat and the "Leads assigned" card's
  // sub-label both say "7+ days" (STALE_DAYS), not "14+ days"
  // (ATTENTION_DAYS) — so this has to be the same STALE_DAYS-gated bucket
  // RightNowStrip's dashboard tile uses, not computeAttentionBuckets()'s
  // ATTENTION_DAYS-gated 'stale' entry. Both used to silently read the
  // 14-day count under a 7-day label, the same mismatch found and fixed on
  // the Dashboard — see src/lib/attention.js's computeStale7Bucket.
  const staleBucket = computeStale7Bucket(myLeads, lastActivityByLead, lastStageChangeByLead)

  const myDecided = decidedStageHistory.filter((r) => r.leads?.owner_employee_id === execId)
  const winRate = myDecided.length ? Math.round((myDecided.filter((r) => r.stage === 'won').length / myDecided.length) * 100) : null

  const bookedValue = actuals.order_value.get(execId) ?? 0
  const targetActuals = {
    order_value: actuals.order_value,
    quote_sent: actuals.quote_sent,
    won_count: actuals.won_count,
  }
  // Same "as much detail as the owner sees" rule as the access guard above —
  // a coordinator viewing their own team member gets the real peer-relative
  // view too, not the plain self-view a sales exec sees on their own page.
  const canSeeOwnerView = isOwner || isMyTeamMember
  const att = canSeeOwnerView ? blendedAttainment({ ...targetActuals, site_visit: { get: (e) => activityCountFor(e, 'site_visit') }, call: { get: (e) => activityCountFor(e, 'call') }, rfq_raised: { get: rfqCountFor } }, targets, execId) : null

  let rank = null
  let teamSize = 0
  if (canSeeOwnerView) {
    const scored = activeSalesExecs.map((e) => ({
      id: e.id,
      score:
        blendedAttainment(
          {
            order_value: actuals.order_value,
            quote_sent: actuals.quote_sent,
            won_count: actuals.won_count,
            site_visit: { get: (ex) => activityCountFor(ex, 'site_visit') },
            call: { get: (ex) => activityCountFor(ex, 'call') },
            rfq_raised: { get: rfqCountFor },
          },
          targets,
          e.id
        ) ?? -1,
    }))
    scored.sort((a, b) => b.score - a.score)
    rank = scored.findIndex((s) => s.id === execId) + 1
    teamSize = scored.length
  }
  const rankTier = rank && teamSize ? (rank <= Math.ceil(teamSize / 3) ? 'top' : rank <= Math.ceil((2 * teamSize) / 3) ? 'mid' : 'bottom') : null
  const rankStyle = { top: { bg: '#dbeceb', fg: GOOD }, mid: { bg: '#f6ecdb', fg: OK }, bottom: { bg: '#f7dcdd', fg: BAD } }[rankTier] ?? { bg: 'var(--vip-canvas)', fg: 'var(--vip-muted)' }

  const metrics = METRIC_TILES.map((m) => {
    const actual = actualFor(execId, m.key)
    const target = targetFor(targets, execId, m.key)
    const p = target ? Math.round((actual / target) * 100) : null
    const gap = target ? target - actual : null
    return {
      ...m,
      actual,
      target,
      display: m.money ? formatCurrencyCompact(actual) : String(actual),
      targetDisplay: target != null ? (m.money ? formatCurrencyCompact(target) : String(target)) : null,
      pct: p,
      color: p != null ? attainmentTone(p) : 'var(--vip-muted)',
      gapLabel: target == null ? '— / no target' : gap > 0 ? `${m.money ? formatCurrencyCompact(gap) : gap} short` : 'target met',
    }
  })

  // Activity mix — redesigned 2026-09-09. Was a 4-series stacked bar mixing
  // 2 real activity types (Calls/Site visits) with 2 derived business facts
  // (Offers sent = quote_sent_at, Bookings = a won stage transition, neither
  // of which is a loggable activity_type at all). Reported as not matching
  // what's actually loggable — there are 8 tappable activities on Log
  // Activity (LOGGABLE_ACTIVITY_TYPES), 9 once Client Meeting's Old/New
  // split is counted the way every other reporting surface counts it (see
  // meetingBucket.js). A 9-series stacked bar was considered and rejected:
  // for a real exec (Vishal, Q3) Calls alone is ~80% of logged volume, so
  // the other 8 slivers become unreadable — the same "past ~7-8 categories,
  // stop adding hues" rule ActivityCountsCard's own plain bar-list already
  // follows. This is that same shape, in two parts: a single-colour volume
  // TREND (still bucketed by working day/ISO week/calendar month) answers
  // "how much, over time"; the full 9-row breakdown below it, unbucketed and
  // sorted high to low, answers "what mix". Both read the exact same
  // `activities` array, just partitioned two different ways, so the two
  // totals can't disagree the way the old chart's total once silently did.
  const buckets = range ? buildChartBuckets(preset, range) : []
  const myActivities = activities.filter((a) => a.employee_id === execId)
  const typeBreakdown = ACTIVITY_TYPES.map((t) => ({
    value: t.value,
    label: t.label,
    count: myActivities.filter((a) => a.activity_type === t.value).length,
  })).sort((a, b) => b.count - a.count)
  const totalActivityCount = myActivities.length

  // Picking a chip filters the strip to that one type. The chip stays a
  // chip — no second control, no dropdown — so the breakdown doubles as the
  // filter, which is the whole reason the chips are worth their space.
  // Cleared automatically when the period changes (see the effect above) so
  // a filter can't survive onto a period where that type has no rows.
  const stripActivities = selectedType ? myActivities.filter((a) => a.activity_type === selectedType) : myActivities
  const chartBuckets = buckets.map((b) => ({
    label: b.label,
    // parseTimestamp, not raw new Date() — activities.created_at is a naive
    // TIMESTAMP (see src/lib/dbTime.js's header comment), so a plain
    // new Date() would misread it as local time and could bucket an
    // early-morning entry into the previous day.
    total: stripActivities.filter((a) => inBucket(parseTimestamp(a.created_at), b)).length,
  }))
  // Scaled to the tallest bar rather than a rounded "nice" ceiling — there
  // is no axis to label any more, so a round number buys nothing, and the
  // strip reads better using its full height. A non-zero bucket never falls
  // below MIN_BAR_PCT, or a 1 against a 19 is invisible.
  //
  // A PERCENTAGE of the bar track, never a pixel height. The first cut
  // computed pixels against a hardcoded STRIP_H = 76 while the stylesheet
  // owned the real container height — 76px at desktop but 62px on a phone —
  // so every peak bar overflowed its own box on mobile AND pushed the value
  // label out through `overflow: hidden`, making the tallest bar's number
  // invisible at BOTH widths. Measuring the bar said "76px, correct"; only
  // looking at it showed the missing label. CSS owns the geometry now, so
  // the two cannot disagree again.
  const MIN_BAR_PCT = 6
  const peak = Math.max(1, ...chartBuckets.map((b) => b.total))
  const barPct = (n) => (n === 0 ? 2 : Math.max(MIN_BAR_PCT, Math.round((n / peak) * 100)))
  const stripTotal = chartBuckets.reduce((s, b) => s + b.total, 0)
  const selectedLabel = selectedType ? (typeBreakdown.find((t) => t.value === selectedType)?.label ?? null) : null
  const chartHasActivity = totalActivityCount > 0
  // Three tints by share of the period, plus a ghost tier for a type never
  // logged. A threshold, deliberately — not a length. See the chip block in
  // vipsar-theme.css for the two length encodings that were tried here and
  // measured as wrong.
  const chipTier = (count) => {
    if (count === 0) return 0
    const share = count / Math.max(1, totalActivityCount)
    return share >= 0.25 ? 1 : share >= 0.05 ? 2 : 3
  }

  // Leads assigned
  const leadsAssigned = myOpenLeads
    .map((l) => {
      const lastAt = lastActivityByLead.get(l.id) ?? l.created_at
      // Real bug fixed here: a lead with no activity and a null created_at
      // (see LeadDetail.jsx/LeadsListCard.jsx's own fixes for the same root
      // cause) used to fall through to new Date(null) — epoch — and sort to
      // the very top of this list as if it were 56 years overdue.
      const days = lastAt ? Math.floor((Date.now() - new Date(lastAt).getTime()) / 86400000) : null
      const gate = staleGateDays(lastActivityByLead.get(l.id) ?? null, l.created_at, l)
      // Calendar comparison on a DATE column — see attention.js's note. Parsing
      // a date-only string gives UTC midnight (05:30 IST), so comparing it to an
      // instant marked a follow-up due TODAY as overdue for most of the day.
      const overdueFollowup = l.next_followup_date && l.next_followup_date < todayISO()
      const nextStep = l.next_followup_date && !overdueFollowup
        ? `Follow-up ${new Date(`${l.next_followup_date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`
        : overdueFollowup
        ? 'Follow-up overdue'
        : STAGE_NEXT_ACTION[l.current_stage ?? 'calling'] ?? 'No next step'
      return { lead: l, days, gate, nextStep }
    })
    // Unknown (days: null) sorts last, not first — treated as -1 so it
    // never outranks a real, known age. See the null-guard above.
    .sort((a, b) => (b.days ?? -1) - (a.days ?? -1))

  // Conversion funnel (bottom-up, period-scoped — matches DATA_CONTRACT.md §3)
  const won = actualFor(execId, 'won_count')
  const quoted = Math.max(actualFor(execId, 'quote_sent'), won + 1)
  const visited = Math.max(actualFor(execId, 'site_visit'), quoted + 1)
  const contactedLeadIds = new Set(activities.filter((a) => a.employee_id === execId && a.lead_id).map((a) => a.lead_id))
  const contacted = Math.max(contactedLeadIds.size, visited + 1)
  // l.created_at guarded here too — defensive, not an active bug (0 leads
  // have a null created_at other than the one anomalous test row this whole
  // audit was triggered by, and that row isn't open/assigned to anyone's
  // funnel), but new Date(null) silently miscounting into "received" is the
  // same class of gap as every other fix in this file.
  const receivedCount = range
    ? myLeads.filter((l) => {
        if (!l.created_at) return false
        const c = new Date(l.created_at)
        return c >= range.start && c <= range.end
      }).length
    : 0
  const received = Math.max(receivedCount, contacted + 1)
  const funnelSteps = [
    { label: 'Leads received', count: received },
    { label: 'Contacted', count: contacted },
    { label: 'Site visit done', count: visited },
    { label: 'Quoted', count: quoted },
    { label: 'Won', count: won },
  ]
  const funnel = funnelSteps.map((s, i) => ({
    ...s,
    pct: Math.round((s.count / funnelSteps[0].count) * 100),
    drop: i === 0 ? 'entry' : `−${Math.round((1 - s.count / funnelSteps[i - 1].count) * 100)}%`,
    color: ['#c9d2d2', '#9fb3b3', '#5f9a9a', '#2b8080', GOOD][i],
  }))
  const funnelWinRate = quoted ? Math.round((won / quoted) * 100) : null

  // Pipeline owned
  const pipelineByStage = new Map()
  myOpenLeads.forEach((l) => {
    const stage = l.current_stage ?? 'calling'
    if (!pipelineByStage.has(stage)) pipelineByStage.set(stage, { count: 0, value: 0 })
    const entry = pipelineByStage.get(stage)
    entry.count += 1
    entry.value += dealValueFor(l)
  })
  const pipelineRows = [...pipelineByStage.entries()].map(([stage, v]) => ({ stage, ...v }))
  const maxPipelineCount = Math.max(1, ...pipelineRows.map((r) => r.count))
  const pipelineTotal = pipelineRows.reduce((s, r) => s + r.value, 0)

  return (
    <div className="vip-wide">
      <div className="vip-profile-band">
        <div className="vip-profile-id">
          <div className="vip-profile-avatar">{getInitials(profileEmployee.name)}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
            <div className="vip-profile-name-row">
              <h2 className="vip-profile-name">{profileEmployee.name}</h2>
              {rankTier && (
                <span className="vip-pill" style={{ background: rankStyle.bg, color: rankStyle.fg }}>
                  Rank {rank} of {teamSize}
                </span>
              )}
            </div>
            <span className="vip-profile-sub">
              {[
                // roleLabel(), not an owner/else ternary. That ternary
                // predates the third and fourth roles and would print
                // "Sales Executive" on a coordinator's or a manager's own
                // profile — the one place a person reads their own job title
                // back off this app.
                roleLabel(profileEmployee.role),
                profileEmployee.office_location,
                // Guarded defensively — no employee has a null created_at
                // today, but this is the exact same unguarded new Date(x)
                // shape as every other fix in this file, and an employee
                // row created outside the normal signup path could hit it.
                profileEmployee.created_at
                  ? `with VIPSAR since ${new Date(profileEmployee.created_at).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        </div>

        <div className="vip-seg vip-seg-outline" role="group" aria-label="Period">
          {PERIOD_OPTIONS.map((p) => (
            <button
              key={p}
              type="button"
              className={preset === p ? 'vip-seg-btn vip-active' : 'vip-seg-btn'}
              onClick={() => setSearchParams({ period: p })}
            >
              {p[0].toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="vip-profile-strip">
        <div className="vip-profile-strip-cell">
          <span className="vip-profile-strip-label">Attainment</span>
          <span className="vip-profile-strip-value" style={{ color: att != null ? attainmentTone(att) : 'var(--vip-ink)' }}>{att != null ? `${att}%` : '—'}</span>
          <span className="vip-profile-strip-sub">this {preset}, 6 metrics</span>
        </div>
        <div className="vip-profile-strip-cell">
          <span className="vip-profile-strip-label">Booked</span>
          <span className="vip-profile-strip-value">{formatCurrencyCompact(bookedValue)}</span>
          <span className="vip-profile-strip-sub">{targetFor(targets, execId, 'order_value') != null ? `of ${formatCurrencyCompact(targetFor(targets, execId, 'order_value'))} target` : 'no target set'}</span>
        </div>
        <div className="vip-profile-strip-cell">
          <span className="vip-profile-strip-label">Open pipeline</span>
          <span className="vip-profile-strip-value">{formatCurrencyCompact(myOpenLeads.reduce((s, l) => s + dealValueFor(l), 0))}</span>
          <span className="vip-profile-strip-sub">{myOpenLeads.length} live leads</span>
        </div>
        <div className="vip-profile-strip-cell">
          <span className="vip-profile-strip-label">Win rate</span>
          <span className="vip-profile-strip-value" style={{ color: winRate != null ? attainmentTone(winRate + 30) : 'var(--vip-ink)' }}>{winRate != null ? `${winRate}%` : '—'}</span>
          <span className="vip-profile-strip-sub">lifetime, all deals</span>
        </div>
        <div className="vip-profile-strip-cell">
          <span className="vip-profile-strip-label">Stale leads</span>
          <span className="vip-profile-strip-value" style={{ color: staleBucket.count >= 4 ? BAD : OK }}>{staleBucket.count}</span>
          <span className="vip-profile-strip-sub">no touch 7+ days</span>
        </div>
      </div>

      {loading ? (
        <p className="vip-empty">Loading…</p>
      ) : (
        <>
          <div className="vip-dd-kpi-grid">
            {metrics.map((m) => (
              <div key={m.key} className="vip-dd-kpi-tile" style={{ cursor: 'default' }}>
                <span className="vip-dd-kpi-label">{m.label}</span>
                <div className="vip-profile-tile-value-row">
                  <span className="vip-dd-kpi-value">{m.display}</span>
                  {m.targetDisplay != null && <span className="vip-profile-tile-target">/ {m.targetDisplay}</span>}
                </div>
                {m.target != null ? (
                  <div className="vip-bar-track">
                    <div className="vip-bar-fill" style={{ width: `${Math.min(100, m.pct)}%`, background: m.color }} />
                  </div>
                ) : (
                  <div className="vip-bar-track" style={{ background: 'var(--vip-line-soft)' }} />
                )}
                <div className="vip-profile-tile-foot">
                  <span className="vip-profile-tile-pct" style={{ color: m.color }}>{m.pct != null ? `${m.pct}%` : '—'}</span>
                  <span className="vip-profile-tile-gap">{m.gapLabel}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="vip-profile-cols">
            <div className="vip-stack">
              <div className="vip-card">
                <div className="vip-card-head">
                  <h2 className="vip-card-title">Activity</h2>
                  <span className="vip-card-note">
                    {preset === 'week' ? 'this week, by day' : preset === 'month' ? 'this month, by week' : 'this quarter, by month'}
                  </span>
                </div>

                {!chartHasActivity ? (
                  <p className="vip-empty">No activity logged in this period.</p>
                ) : (
                  <div className="vip-actx">
                    <div className="vip-actx-hero">
                      <div className="vip-actx-figure">
                        {/* keyed so the count re-animates when the period or
                            the chip filter changes — the movement is what
                            says "this number is now answering a different
                            question", which a silent swap doesn't. */}
                        <span className="vip-actx-total" key={`${preset}-${selectedType ?? 'all'}`}>{stripTotal}</span>
                        <span className="vip-actx-total-sub">
                          {selectedLabel ? <><b>{selectedLabel}</b> logged</> : 'activities logged'}
                        </span>
                      </div>
                      <div className="vip-actx-rhythm">
                        {chartBuckets.map((b, i) => (
                          <div key={b.label} className="vip-actx-col" title={`${b.label} · ${b.total}`}>
                            <span className={b.total === peak && b.total > 0 ? 'vip-actx-val vip-actx-val-peak' : 'vip-actx-val'}>
                              {b.total || ''}
                            </span>
                            {/* The track is what flexes to whatever height is
                                left after the two labels, so the bar can be a
                                plain % of it and no pixel figure has to be
                                kept in step with the stylesheet. */}
                            <span className="vip-actx-track">
                              <span
                                className={b.total > 0 ? 'vip-actx-fill' : 'vip-actx-fill vip-actx-fill-zero'}
                                style={{ height: `${barPct(b.total)}%`, animationDelay: `${i * 45}ms` }}
                              />
                            </span>
                            <span className="vip-actx-xlabel">{b.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* The breakdown IS the filter — that reuse is what earns
                        the chips their space, since a legend alone would not.
                        Sorted high to low, tinted by share; the count itself
                        carries the precision. */}
                    <div className={selectedType ? 'vip-actx-chips vip-actx-chips-filtered' : 'vip-actx-chips'}>
                      {typeBreakdown.map((t) => {
                        const on = selectedType === t.value
                        const cls = `vip-actx-chip vip-actx-chip-${chipTier(t.count)}`
                        return (
                          <button
                            key={t.value}
                            type="button"
                            className={on ? `${cls} vip-active` : cls}
                            disabled={t.count === 0}
                            aria-pressed={on}
                            onClick={() => setSelectedType(on ? null : t.value)}
                            title={t.count === 0 ? `${t.label} — none logged` : `Show only ${t.label}`}
                          >
                            <span className="vip-actx-chip-name">{t.label}</span>
                            <span className="vip-actx-chip-n">{t.count}</span>
                          </button>
                        )
                      })}
                    </div>

                    {selectedType && (
                      <button type="button" className="vip-actx-clear" onClick={() => setSelectedType(null)}>
                        ← Back to all activity
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="vip-card">
                <div className="vip-card-head">
                  <h2 className="vip-card-title">Leads assigned</h2>
                  {staleBucket.count > 0 && <span style={{ fontSize: 11, fontWeight: 600, color: BAD }}>{staleBucket.count} with no touch in 7+ days</span>}
                </div>
                {leadsAssigned.length === 0 ? (
                  <p className="vip-empty">No open leads assigned.</p>
                ) : (
                  <>
                    {leadsAssigned.slice(0, visibleLeads).map(({ lead, days, gate, nextStep }) => (
                      <Link key={lead.id} to={`/leads/${lead.id}`} className="vip-dd-age-row">
                        <span className="vip-dd-age-bar" style={{ background: touchColor(days, gate) }} />
                        <span className="vip-dd-age-main">
                          <span className="vip-dd-age-head">
                            <span className="vip-dd-age-party">{leadTitle(lead)}</span>
                            <BdmChip bdmEmployeeId={lead.bdm_employee_id} />
                          </span>
                          <span className="vip-dd-age-last">{[leadSiteLabel(lead), stageLabel(lead.current_stage ?? 'calling')].filter(Boolean).join(' · ')} · {nextStep}</span>
                        </span>
                        <span className="vip-dd-age-side">
                          <span className="vip-dd-age-days" style={{ color: touchColor(days, gate) }}>
                            {days != null ? `${days}d ago` : 'no activity'}
                          </span>
                          <span className="vip-dd-age-value">{formatCurrencyCompact(dealValueFor(lead))}</span>
                        </span>
                      </Link>
                    ))}
                    <ShowMoreRows
                      shown={Math.min(visibleLeads, leadsAssigned.length)}
                      total={leadsAssigned.length}
                      noun="leads"
                      onShowMore={() => setVisibleLeads((v) => v + LEADS_ROW_CHUNK)}
                    />
                  </>
                )}
              </div>
            </div>

            <div className="vip-stack">
              <div className="vip-card">
                <div className="vip-card-head">
                  <h2 className="vip-card-title">Conversion funnel</h2>
                  <span className="vip-card-note">win rate {funnelWinRate != null ? `${funnelWinRate}%` : '—'}</span>
                </div>
                {funnel.map((f) => (
                  <div key={f.label} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--vip-ink)' }}>
                      <span>{f.label}</span>
                      <span style={{ fontSize: 10, color: 'var(--vip-faint)' }}>{f.count} · {f.drop}</span>
                    </div>
                    <div className="vip-bar-track vip-thick">
                      <div className="vip-bar-fill" style={{ width: `${f.pct}%`, background: f.color }} />
                    </div>
                  </div>
                ))}
              </div>

              <div className="vip-card">
                <div className="vip-card-head">
                  <h2 className="vip-card-title">Pipeline owned</h2>
                  <span className="vip-card-note">{formatCurrencyCompact(pipelineTotal)} open</span>
                </div>
                {pipelineRows.length === 0 ? (
                  <p className="vip-empty">No open leads assigned.</p>
                ) : (
                  pipelineRows.map((r) => (
                    <div key={r.stage} className="vip-bar-row">
                      <div style={{ flex: '0 0 84px' }}>
                        <span className={stageChipClass(r.stage)}>{stageLabel(r.stage)}</span>
                      </div>
                      <div className="vip-bar-track vip-thick">
                        <div className="vip-bar-fill" style={{ width: `${(r.count / maxPipelineCount) * 100}%` }} />
                      </div>
                      <div className="vip-bar-count">{r.count}</div>
                      <div className="vip-bar-value">{formatCurrencyCompact(r.value)}</div>
                    </div>
                  ))
                )}
              </div>

              <div className="vip-card">
                <div className="vip-card-head">
                  <h2 className="vip-card-title">Activity log</h2>
                  <span className="vip-card-note">last active days</span>
                </div>
                {activityLog.length === 0 ? (
                  <p className="vip-empty">No activity logged recently.</p>
                ) : (
                  activityLog.map((a) => {
                    // A row with no lead_id (Architect Meeting, Office Day) has
                    // nowhere to navigate — it used to still render as a <Link
                    // to="#"> disabled only via pointer-events:none, which a
                    // keyboard user could still Tab to and "activate" (a no-op
                    // jump to the top of the page) with nothing telling a
                    // screen reader it wasn't a real link. A plain element with
                    // the identical markup/classes renders identically and
                    // simply isn't reachable as a control when there's nothing
                    // for it to do.
                    const content = (
                      <>
                        <span className="vip-dd-log-when">
                          {/* parseTimestamp, not new Date() — activities.created_at
                              is a naive TIMESTAMP holding UTC (see src/lib/dbTime.js). */}
                          <span>{parseTimestamp(a.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</span>
                          <span className="vip-dd-log-time">{parseTimestamp(a.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
                        </span>
                        <span className="vip-dd-log-main">
                          <span className="vip-dd-log-head">
                            <b style={{ fontWeight: 600, fontSize: 12, color: 'var(--vip-ink)' }}>{ACTIVITY_LABELS[a.activity_type] ?? a.activity_type}</b>
                            <span className="vip-dd-log-party">
                              {a.leads ? leadTitle(a.leads) : a.accompanied ? a.parties?.name ?? '' : ''}
                            </span>
                            {officeDayDetail(a).hours && <span className="vip-office-hours">{officeDayDetail(a).hours}</span>}
                          </span>
                          {officeDayDetail(a).whatTheyDid && (
                            <span className="vip-dd-log-notes vip-office-did">
                              <span className="vip-office-label">What they did:</span> {officeDayDetail(a).whatTheyDid}
                            </span>
                          )}
                          {/* Went along on a colleague's lead — the same tag +
                              "with {name}" line the day sheet and Today use. */}
                          {a.accompanied && (
                            <span className="vip-day-entry-sub">
                              <span className="vip-accompanied-tag">Accompanied</span>
                              <span className="vip-dd-log-notes">with {a.withName ?? 'a colleague'}</span>
                            </span>
                          )}
                          {a.notes && (
                            <span className="vip-dd-log-notes">
                              {officeDayDetail(a).whatTheyDid && <span className="vip-office-label">Notes: </span>}
                              {a.notes}
                            </span>
                          )}
                          {a.logged_by?.role === 'sales_coordinator' && a.logged_by_employee_id !== execId && (
                            <span className="vip-dd-log-notes">Logged by sales coordinator {a.logged_by.name}</span>
                          )}
                        </span>
                      </>
                    )
                    return a.lead_id ? (
                      <Link key={a.id} to={`/leads/${a.lead_id}`} className="vip-dd-log-row">
                        {content}
                      </Link>
                    ) : (
                      // An accompanied row carries no lead_id (name only, never
                      // a link), so it always lands here.
                      <div key={a.accompanied ? `acc${a.id}` : a.id} className="vip-dd-log-row">
                        {content}
                      </div>
                    )
                  })
                )}
              </div>

              <div className="vip-card">
                <div className="vip-card-head">
                  <h2 className="vip-card-title">Follow-ups</h2>
                  <button type="button" className="vip-btn-link" onClick={() => setAddingFollowUp((v) => !v)}>
                    {addingFollowUp ? 'Cancel' : '+ Assign follow-up'}
                  </button>
                </div>
                {addingFollowUp && (
                  <FollowUpForm
                    assignedTo={execId}
                    createdBy={viewer.id}
                    onSaved={(row) => {
                      // Sorted in, not appended: open rows lead the list, so
                      // the new one lands inside the visible slice.
                      setFollowUps((prev) => [...prev, row].sort(compareFollowUps))
                      setVisibleFollowUps((v) => v + 1)
                      setAddingFollowUp(false)
                    }}
                    onCancel={() => setAddingFollowUp(false)}
                  />
                )}
                {followUpError && <p className="vip-error" role="alert">{followUpError}</p>}
                <FollowUpList
                  followUps={followUps.slice(0, visibleFollowUps)}
                  viewerId={viewer.id}
                  onMarkDone={handleMarkDone}
                  onCancel={handleCancelFollowUp}
                  onReschedule={handleRescheduleFollowUp}
                  onReopen={handleReopenFollowUp}
                  lockedIds={lockedFollowUpIds(followUps)}
                  emptyLabel="No follow-ups set."
                />
                <ShowMoreRows
                  shown={Math.min(visibleFollowUps, followUps.length)}
                  total={followUps.length}
                  noun="follow-ups"
                  onShowMore={() => setVisibleFollowUps((v) => v + FOLLOWUP_ROW_CHUNK)}
                />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default EmployeeProfile
