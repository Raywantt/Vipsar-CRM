import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { fetchAllRows } from '../lib/fetchAllRows'
import { useAuth } from '../contexts/AuthContext'
import LeadSearchSelect from '../components/LeadSearchSelect'
import PartySearchOrCreate from '../components/PartySearchOrCreate'
import NumPadInput from '../components/NumPadInput'
import { LOGGABLE_ACTIVITY_TYPES, ACTIVITY_LABELS, ACCOMPANIABLE_ACTIVITY_TYPES } from '../lib/activityTypes'
import { PICKABLE_MEETING, meetingTypeForStage } from '../lib/meetingBucket'
import {
  FRESH_RFQ,
  RFQ_KIND_LABELS,
  hasStandingPriorRfq,
  rfqKindForLead,
  rfqsBeingReplaced,
  shouldAdvanceToRfq,
} from '../lib/rfqKind'
import { stageLabel } from '../lib/leadStageOptions'
import { SITE_STAGE_OPTIONS } from '../lib/siteStageOptions'
import { MEETING_LOCATION_OPTIONS, meetingLocationLabel } from '../lib/meetingLocationOptions'
import { formatDateShort, formatTimeRange } from '../lib/format'
import { todayISO } from '../lib/followupDates'
import { createFollowUp, markFollowUpDone } from '../lib/followUpQueries'
import { logsActivityOnBehalf, logsActivityOnTeamLeads, isBdm } from '../lib/roles'
import { fetchMyTeamExecs } from '../lib/employeeQueries'
import { materializePartyDraft, setPartyFirm } from '../lib/partyQueries'
import { fetchArchitect } from '../lib/architectQueries'
import { errorMessage } from '../lib/errorMessage'
import { leadDisplayName } from '../lib/leadName'
import { isDeskLive } from '../lib/rfqDesk'
import ProductPicker from '../components/ProductPicker'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { fetchProducts } from '../lib/lookupQueries'
import { leadProductIds, productNames, productsById } from '../lib/productShares'
import { fetchPriorRfqsForKind, fetchRfqDeskSettings } from '../lib/rfqQueries'
import { requestAssignmentPush } from '../lib/notificationQueries'

// The two free-text boxes on this form answer opposite questions, and reps
// were mixing them up. These two strings are one teaching device and only
// work together — the same subject (a revised quote for laminated glass)
// written once in the past tense and once in the future. Don't reword one
// without rewording the other.
//
// Keep the follow-up one SHORT. It is a single-line <input>: the fuller
// sentence this started as MEASURED 575px against 316px of available width
// at 375px, so more than half of it was invisible on exactly the phone this
// form is built for. A placeholder cannot wrap. Re-measure if it grows.
const NOTES_PLACEHOLDER =
  'What happened just now. e.g. Client asked for a revised quote with laminated glass.'
const FOLLOWUP_NOTE_PLACEHOLDER = 'e.g. Take the glass sample and quote'

function leadLabel(lead) {
  return leadDisplayName(lead)
}

// Same derivation LeadDetail's Deal progress stepper and the
// enforce_owner_only_stage_change() trigger already use for an on_hold
// lead: the most recent stage it was at before pausing, falling back to
// 'calling' when there's no stage_history at all. rfqKindForLead only
// consults this resolved stage for its won/lost override — the fresh/
// revised call itself comes from hasStandingPriorRfq below, not from where
// in the funnel a paused lead sits.
async function resolvePausedAtStage(leadId) {
  const { data } = await supabase
    .from('stage_history')
    .select('stage')
    .eq('lead_id', leadId)
    .neq('stage', 'on_hold')
    .order('changed_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data?.stage ?? 'calling'
}

// Whether this lead already has a real rfq_raised activity on file that still
// stands — the signal rfqKindForLead uses instead of current_stage (see that
// function's own comment for why: stage alone can't be trusted as evidence an
// RFQ already happened). An RFQ the Production Executive sent back from the
// technical check doesn't stand: the corrected one is the lead's fresh RFQ
// (owner's ruling, 2026-10-09). Nor does one still waiting there, when the new
// RFQ goes to the desk: it is about to be replaced (owner's ruling,
// 2026-11-30). Two small reads, resolved by rfqKind.js. `waiting` is what will
// be replaced, so the form can say so.
async function resolvePriorRfqs(leadId, goesToDesk) {
  const { activityIds, deskRfqs } = await fetchPriorRfqsForKind(leadId)
  return {
    hasPrior: hasStandingPriorRfq(activityIds, deskRfqs, { replacesWaiting: goesToDesk }),
    waiting: goesToDesk ? rfqsBeingReplaced(deskRfqs) : [],
  }
}

// What an RFQ Raised promises about its approval, once the RFQ desk is on —
// read by the hint before saving and the success card after, so the two say
// the same thing. Only a FRESH RFQ counts toward the target (RFQ-DESK.md §3) —
// once per lead, on the day the lead's first RFQ passes (Step 6,
// rfqs.counts_toward_target). The correction of a fresh one that never passed
// (sent back by the technical check, or replaced while waiting there) is
// itself Fresh (hasStandingPriorRfq), so a revision promises nothing. Any kind
// moves a lead still before RFQ Raised.
function deskApprovalNote(isFresh, leadBeforeRfq) {
  if (isFresh) {
    return ` It counts toward the RFQ target${leadBeforeRfq ? ', and the lead moves to RFQ Raised,' : ''} once it's approved.`
  }
  return leadBeforeRfq ? " The lead moves to RFQ Raised once it's approved." : ''
}

function ActivityLog() {
  const { employee } = useAuth()
  const isCoordinator = logsActivityOnBehalf(employee?.role)
  // A manager can log their own work against a team member's lead too — see
  // loggingOnTeamLead below. Not entry on behalf: the activity stays theirs.
  const isManagerUser = logsActivityOnTeamLeads(employee?.role)
  const isBdmUser = isBdm(employee?.role)
  const [searchParams] = useSearchParams()
  const preselectedLeadId = searchParams.get('lead')
  // Home's "Log call"/"Log visit" button on a due follow-up (Rule 4.1) hands
  // off here with the activity type and the follow-up's own id, so saving the
  // activity can preselect the type and close the follow-up that sent us here
  // — see the effect below and the end of handleSubmit. Read once; neither is
  // meant to change if the URL doesn't.
  const preselectedType = searchParams.get('type')
  const followUpId = searchParams.get('followup')
  const [followUpClosed, setFollowUpClosed] = useState(false)
  // An architect follow-up's "Log activity & close" (BDM.md Step 7) hands off
  // ?type=architect_meeting&party=<architect id> — the architect equivalent of
  // ?lead=. Read once, like the other two.
  const preselectedPartyId = searchParams.get('party')

  // A coordinator owns no leads/activities of their own — this picks who the
  // activity is actually for, and that exec's id is what activities.employee_id
  // gets set to (never the coordinator's). Not reset by resetForm/"Log another
  // activity", same reasoning as LeadQuickCapture's forExec: a coordinator
  // logging several activities in a row is almost always doing it for the
  // same exec who just called in.
  const [teamExecs, setTeamExecs] = useState([])
  const [teamExecsLoaded, setTeamExecsLoaded] = useState(!isCoordinator)
  const [forExec, setForExec] = useState(null)

  const [activityType, setActivityType] = useState(null)
  const [selectedLead, setSelectedLead] = useState(null)
  // "Log activity" links from Lead Detail carry ?lead=<id> so the rep lands
  // with their lead already picked instead of having to find it again in
  // LeadSearchSelect — changingLead lets them back out of that preselection
  // into the normal search picker if they need a different lead.
  // preselectedLead is kept separately (immutable once fetched) so "Log
  // another activity" can restore it rather than clearing back to nothing.
  const [changingLead, setChangingLead] = useState(false)
  const [preselectedLead, setPreselectedLead] = useState(null)
  // Architect Meeting's own anchor — an architect party rather than a lead,
  // since the meeting itself is the point, not a specific deal. The party can
  // be an individual architect or an 'firm' ("architect firm") — a meeting is
  // just as often with the practice as with one person.
  const [selectedArchitect, setSelectedArchitect] = useState(null)
  // Which firm that individual architect works under — a real 'firm' party,
  // not a typed name, so architect→firm is a link the app can walk both ways.
  // Only meaningful when the party is a person; a 'firm' party already IS the
  // firm, so recording it again would just be the name twice.
  const [firmParty, setFirmParty] = useState(null)
  // The architect ?party= named, kept so switching type away and back, or
  // "Log another activity", restores it — same as preselectedLead.
  const [preselectedArchitect, setPreselectedArchitect] = useState(null)
  const [changingArchitect, setChangingArchitect] = useState(false)
  // BDM only: a Call can anchor on an architect instead of a lead, reusing
  // Architect Meeting's own party-anchor path (see anchorOnArchitect below)
  // rather than a lead pick that's often empty for this role. Reset to
  // 'lead' whenever the type changes away from Call, so it doesn't silently
  // carry over to some other type that has no architect UI to show for it.
  const [callAnchorMode, setCallAnchorMode] = useState('lead')
  const [notes, setNotes] = useState('')
  const [accompaniedBy, setAccompaniedBy] = useState('')
  // Office Day's three fields, all required (see canSubmit below). The
  // summary is deliberately separate from `notes` — that screen asks both
  // questions, so folding them into one column would silently merge two
  // things the rep filled in separately. These replaced the old "Leads
  // generated" input (2026-08-18); activities.leads_generated itself stays,
  // holding the entries logged while that field existed.
  const [workSummary, setWorkSummary] = useState('')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  // Client Meeting only — 'site' | 'office', required. Closed list, real
  // CHECK; see src/lib/meetingLocationOptions.js.
  const [meetingLocation, setMeetingLocation] = useState('')
  const [orderValue, setOrderValue] = useState('')
  const [nextFollowupDate, setNextFollowupDate] = useState('')
  // Rule 4.6 — the optional note that turns a bare date into a reminder that
  // actually says what to do. Its absence on every other reminder surface is
  // why notes were unreadable app-wide (FOLLOWUPS.md §6.5).
  const [followupNote, setFollowupNote] = useState('')
  // Site Visit's "change site stage" field — same preset+other shape
  // SiteDetailsSection already uses, synced to whichever lead/site is
  // currently selected by the effect below.
  const [siteStage, setSiteStage] = useState('')
  // RFQ Raised only — shown as a hint before submit (see the effect below)
  // and re-resolved fresh inside handleSubmit itself for the actual write,
  // since the on_hold branch needs an async lookup this can't wait on.
  const [resolvedRfqKind, setResolvedRfqKind] = useState(null)
  // The lead's RFQs still waiting at the technical check — logging another
  // withdraws them, and the form says so before the rep taps Log it.
  const [waitingRfqs, setWaitingRfqs] = useState([])
  // RFQ Raised's two facts for the desk (RFQ-DESK.md §3 "What it changes for
  // sales"): how many windows, and which products (one or more — the lead's
  // own list, below). Both required on this form; the
  // database keeps them optional, since an RFQ logged any other way (an
  // import, admin SQL) still has to reach the desk.
  const [rfqWindowCount, setRfqWindowCount] = useState('')
  // The products are THE lead's products (owner's ruling, 2026-10-06 — one
  // column with Lead Detail): ProductPicker opens on the lead's list, the RFQ
  // keeps its own frozen copy (activities.rfq_product_ids → rfqs.product_ids)
  // and saving sets the lead's list to what was picked.
  const [rfqProductIds, setRfqProductIds] = useState([])
  const productsQuery = useCachedQuery(['lookup', 'products'], fetchProducts)
  const productMap = productsById(productsQuery.result && !productsQuery.result.error ? productsQuery.result.data : [])
  // The RFQ desk's launch switch (rfq_desk_settings). While it is on, an RFQ
  // Raised goes to the Production Executive and the lead moves to RFQ Raised
  // on their approval — so this form stops moving it, and stops stamping
  // leads.rfq_raised/rfq_raised_at, itself. Read for the hint; read again at
  // submit for the write (see handleSubmit). Null until it answers.
  const [deskSettings, setDeskSettings] = useState(null)

  const [employees, setEmployees] = useState([])

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(null)
  const [result, setResult] = useState(null)

  // Active employees only. Deactivating someone is meant to stop them being
  // selectable, not just stop them logging in — without this filter a
  // deactivated colleague stayed in the "Accompanied by" list forever, and a
  // duplicate record (same person added twice, one deactivated) showed up as
  // two identical names with no way to tell them apart. Same .eq('is_active',
  // true) fetchCoordinators/fetchActiveSalesExecs already use.
  useEffect(() => {
    fetchAllRows(() => supabase.from('employees').select('id, name', { count: 'exact' }).eq('is_active', true).order('name')).then(
      ({ data }) => setEmployees(data ?? [])
    )
  }, [])

  useEffect(() => {
    let active = true
    fetchRfqDeskSettings().then(({ data }) => {
      if (active && data) setDeskSettings(data)
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!isCoordinator) return
    let active = true
    fetchMyTeamExecs(employee?.id).then(({ data }) => {
      if (!active) return
      setTeamExecs(data ?? [])
      setTeamExecsLoaded(true)
    })
    return () => {
      active = false
    }
  }, [isCoordinator, employee?.id])

  useEffect(() => {
    if (!preselectedLeadId) return
    let active = true
    supabase
      .from('leads')
      // owner_employee_id + the embed are only used for the coordinator case
      // below — auto-filling "Who is this for?" from the lead that was
      // already picked on Lead Detail, rather than making the coordinator
      // re-identify an exec they've already implicitly selected by opening
      // this specific lead's activity log.
      .select(
        'id, current_stage, source_type, owner_employee_id, product_ids, parties!party_id(name), sites(id, nickname, locality, house_no, site_stage), employees!owner_employee_id(id, name)'
      )
      .eq('id', preselectedLeadId)
      .maybeSingle()
      .then(({ data }) => {
        if (!active) return
        if (data) {
          setPreselectedLead(data)
          setSelectedLead(data)
          if (isCoordinator && data.employees) {
            setForExec({ id: data.employees.id, name: data.employees.name })
          }
        }
      })
    return () => {
      active = false
    }
  }, [preselectedLeadId, isCoordinator])

  useEffect(() => {
    if (!preselectedPartyId) return
    let active = true
    fetchArchitect(Number(preselectedPartyId)).then(({ data }) => {
      if (!active || !data || !['architect', 'firm'].includes(data.party_type)) return
      setPreselectedArchitect(data)
      setSelectedArchitect(data)
    })
    return () => {
      active = false
    }
  }, [preselectedPartyId])

  // Preselects the activity type from Home's follow-up hand-off (?type=) —
  // previously read nowhere, so "Log call"/"Log visit" landed on the plain
  // 8-button grid with nothing chosen despite Home's own comment promising
  // "the lead and type pre-filled". Runs once on mount; selectActivityType
  // handles the rest of the type-switch bookkeeping itself.
  useEffect(() => {
    if (preselectedType && LOGGABLE_ACTIVITY_TYPES.some((t) => t.value === preselectedType)) {
      selectActivityType(preselectedType)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keeps the Site stage field in sync with whichever lead is currently
  // selected (search pick, preselected-from-Lead-Detail, or reset back to
  // none) — same derivation SiteDetailsSection uses for its own initial value.
  // A CLOSED list — "Other…" and its free-text box were removed 2026-09-09
  // (the owner's ruling) and sites.site_stage now carries a DB CHECK, so a
  // non-canonical stored value can no longer exist to fall back FROM.
  useEffect(() => {
    const stage = selectedLead?.sites?.site_stage
    setSiteStage(stage && SITE_STAGE_OPTIONS.includes(stage) ? stage : '')
  }, [selectedLead])

  // RFQ Raised opens on the lead's own products — the same list Lead Detail
  // shows — whenever the lead or the type changes.
  useEffect(() => {
    if (activityType === 'rfq_raised') setRfqProductIds(leadProductIds(selectedLead).map(Number))
  }, [selectedLead, activityType])

  // The firm belongs to the architect, not to this activity — so it follows
  // whoever is selected, pre-filled from their stored link. This is the
  // "type a known architect and their firm comes up on its own" behaviour;
  // the Firm picker below is keyed on the architect's id so it re-seeds.
  // Keyed on the id so re-picking the same architect doesn't wipe an edit in
  // progress.
  useEffect(() => {
    setFirmParty(selectedArchitect?.firm ?? null)
  }, [selectedArchitect?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Says out loud what the CRM is about to decide before the rep taps Log
  // it — same reasoning the Client Meeting hint below already follows.
  // Async only because a lead currently on_hold needs a stage_history
  // lookup to know what it paused at; every other case resolves instantly.
  // This is display-only — handleSubmit resolves its own copy for the
  // actual write, so a slow network never risks writing a stale guess.
  const deskLive = isDeskLive(deskSettings)
  useEffect(() => {
    setResolvedRfqKind(null)
    setWaitingRfqs([])
    if (activityType !== 'rfq_raised' || !selectedLead) return
    let cancelled = false
    async function resolve() {
      const stage =
        selectedLead.current_stage === 'on_hold'
          ? await resolvePausedAtStage(selectedLead.id)
          : selectedLead.current_stage ?? 'calling'
      const prior = await resolvePriorRfqs(selectedLead.id, deskLive)
      if (cancelled) return
      setResolvedRfqKind(rfqKindForLead(stage, prior.hasPrior))
      setWaitingRfqs(prior.waiting)
    }
    resolve()
    return () => {
      cancelled = true
    }
  }, [activityType, selectedLead, deskLive])

  const isOfficeDay = activityType === 'office_day'
  const isSiteVisit = activityType === 'site_visit'
  const isArchitectMeeting = activityType === 'architect_meeting'
  const isClientMeeting = activityType === PICKABLE_MEETING
  // Site Visit, Client Meeting and Architect Meeting — the ones a colleague
  // physically goes along to. ONE flag read by the field, the type-switch
  // reset and the insert, so what's asked and what's written can't drift.
  const offersAccompaniedBy = ACCOMPANIABLE_ACTIVITY_TYPES.includes(activityType)
  // A BDM's Call can anchor on an architect the same way Architect Meeting
  // does — see the toggle in the JSX below. Not offered for any other type:
  // Site Visit/RFQ Raised/Booking Update all write fields that only exist on
  // a lead (site stage, RFQ dates, order value), which is exactly why the
  // party-fallback-anchor pattern was removed everywhere else (2026-08-09).
  const canAnchorOnArchitect = isBdmUser && activityType === 'call'
  const anchorOnArchitect = isArchitectMeeting || (canAnchorOnArchitect && callAnchorMode === 'architect')
  // The Firm box is for an individual architect only — see firmName's own
  // comment. Reading party_type off the selected party (rather than tracking
  // the picker's dropdown) means this is right for an existing party too, not
  // just one created here.
  const showFirmField = anchorOnArchitect && selectedArchitect?.party_type === 'architect'
  // Every lead-anchored activity requires a Lead — Party as a fallback
  // anchor was removed (2026-08-09) so Next follow-up/Order value/Site
  // stage, which all write onto a lead, are never silently hidden behind a
  // party-only pick. Architect Meeting (and a BDM's Call in architect mode)
  // is its own separate case — anchored on an architect party instead of a
  // lead entirely, so it's excluded from this lead-picker block the same way
  // Office Day is.
  const needsAnchor = activityType && !isOfficeDay && !anchorOnArchitect
  const anchorSatisfied = isOfficeDay || (anchorOnArchitect ? Boolean(selectedArchitect) : Boolean(selectedLead))
  // Office Day wants all three of its fields, Client Meeting its location.
  // Both are UI-level gates only: the columns are nullable, because every
  // entry logged before these fields existed has no honest value to carry.
  // A Till at or before the From is a typo, not a night shift — an office day
  // sits inside one working day. Compared as plain strings: <input type="time">
  // always yields a zero-padded "HH:MM", so lexical order is clock order and
  // there is no Date (and no timezone) to get wrong. Deliberately NOT a DB
  // CHECK — a constraint violation would surface as an opaque Postgres error
  // on a form the rep can't argue with; this says what's wrong, in place.
  const timeRangeInvalid = isOfficeDay && Boolean(startTime && endTime) && endTime <= startTime
  const officeDaySatisfied =
    !isOfficeDay || Boolean(workSummary.trim() && startTime && endTime && !timeRangeInvalid)
  const meetingLocationSatisfied = !isClientMeeting || Boolean(meetingLocation)
  // Which umbrella this meeting falls under, decided from the lead's stage
  // right now and frozen onto the row — see meetingBucket.js. Computed here,
  // beside canSubmit, rather than again inside handleSubmit: the value the
  // form PROMISES the rep below and the value it WRITES have to be the same
  // one, or the confirmation lies. Null until a lead is picked, which is also
  // when the hint is allowed to appear.
  const resolvedMeetingType =
    isClientMeeting && selectedLead ? meetingTypeForStage(selectedLead.current_stage) : null
  const isRfqRaised = activityType === 'rfq_raised'
  // Whether this RFQ moves the lead to RFQ Raised stage — only ever for a lead
  // genuinely sitting before it in the funnel right now (never
  // on_hold/won/lost, see shouldAdvanceToRfq). Uses the lead's real current
  // stage, not resolvedRfqKind's possibly-pausedAt-derived one.
  //   desk off — this form moves it, for a FRESH RFQ only (unchanged).
  //   desk on  — the Production Executive's approval moves it, for the lead's
  //              first approved RFQ of any kind (rfqs_after_write() in SQL,
  //              migration_rfq_desk_advance_fix.sql), so the hint says "once
  //              approved" instead of promising it now.
  const leadBeforeRfq = isRfqRaised && selectedLead && shouldAdvanceToRfq(selectedLead.current_stage ?? 'calling')
  const rfqWillAdvance = leadBeforeRfq && resolvedRfqKind === FRESH_RFQ && !deskLive
  // A whole number of windows above zero (the database's own CHECK), and at
  // least one segment.
  const rfqWindowNumber = Number(rfqWindowCount)
  const rfqDetailsSatisfied =
    !isRfqRaised ||
    (rfqWindowCount !== '' && Number.isInteger(rfqWindowNumber) && rfqWindowNumber > 0 && rfqProductIds.length > 0)
  const canSubmit =
    Boolean(activityType) &&
    anchorSatisfied &&
    officeDaySatisfied &&
    meetingLocationSatisfied &&
    rfqDetailsSatisfied &&
    (!isCoordinator || Boolean(forExec)) &&
    !submitting
  const architectPreselectedAndLocked =
    Boolean(preselectedArchitect) && selectedArchitect?.id === preselectedArchitect.id && !changingArchitect
  const leadPreselectedAndLocked =
    Boolean(preselectedLeadId) && selectedLead && String(selectedLead.id) === preselectedLeadId && !changingLead
  // Whose activity this really is — the picked exec for a coordinator
  // entering it on their behalf, otherwise the logged-in employee. Drives
  // activities.employee_id, the lead search scope, and party attribution.
  const actingForId = isCoordinator ? forExec?.id ?? null : employee?.id ?? null
  // A manager stepping in on a team member's lead (owner's ruling, 2026-10-07).
  // The activity is still THE MANAGER'S — employee_id is theirs and it counts
  // toward their numbers, like anything else they log — but the lead is not
  // theirs, so everything below that would write onto the lead or its site
  // stands down: enforce_manager_lock() permits only stage / follow-up / order
  // value / owner on a team lead, and sites UPDATE is creator-or-owner only.
  // One flag, read by every field and write that differs, so what the form
  // shows and what it saves can't drift.
  const loggingOnTeamLead =
    isManagerUser && selectedLead?.owner_employee_id != null && selectedLead.owner_employee_id !== employee?.id
  // Whose lead it is, for the lines that name them. The owner's name comes
  // from the lead embed both ways the lead can arrive (picker or ?lead=).
  const teamLeadOwnerName = loggingOnTeamLead ? selectedLead.employees?.name ?? 'the lead’s owner' : null
  // The reminder this screen was opened from (?followup=) is closed only by an
  // activity on the lead or architect it was about. logActivityPathFor always
  // sends one of ?lead= / ?party= with it. Switching lead, architect or to a
  // type with no anchor used to close it anyway, with the wrong proof.
  const followUpAnchorMatches = preselectedLeadId
    ? selectedLead != null && String(selectedLead.id) === preselectedLeadId
    : preselectedPartyId
      ? anchorOnArchitect && selectedArchitect?.id != null && String(selectedArchitect.id) === preselectedPartyId
      : false

  function selectActivityType(value) {
    setActivityType(value)
    // Kept when switching between two types that both ask it (Site Visit →
    // Client Meeting is the same colleague), cleared for any type that doesn't.
    if (!ACCOMPANIABLE_ACTIVITY_TYPES.includes(value)) {
      setAccompaniedBy('')
    }
    // Leaving Architect Meeting, or leaving a BDM's Call while it was in
    // architect mode, drops the architect anchor and firm — a party picked
    // and then abandoned can't be written by an activity whose form never
    // showed those fields — same reasoning as LeadQuickCapture's selectSource.
    // `nextAnchorsOnArchitect` is recomputed from `value`, not read from the
    // render-scope `anchorOnArchitect`, which still reflects the OUTGOING type.
    const nextAnchorsOnArchitect =
      value === 'architect_meeting' || (isBdmUser && value === 'call' && callAnchorMode === 'architect')
    if (!nextAnchorsOnArchitect) {
      setSelectedArchitect(null)
      setFirmParty(null)
    } else if (preselectedArchitect) {
      setSelectedArchitect(preselectedArchitect)
    }
    if (value !== 'call') {
      setCallAnchorMode('lead')
    }
    // Same reasoning for the two type-specific groups below — a required
    // field filled and then abandoned by switching type must not be written
    // by an activity whose form never showed it.
    if (value !== 'office_day') {
      setWorkSummary('')
      setStartTime('')
      setEndTime('')
    }
    if (value !== PICKABLE_MEETING) {
      setMeetingLocation('')
    }
    if (value !== 'rfq_raised') {
      setRfqWindowCount('')
      setRfqProductIds([])
    }
    // The same rule, finally applied to the follow-up fields and the lead.
    // It wasn't, and that was a real reachable bug: a date typed under Site
    // Visit survived a switch to Office Day or Architect Meeting — both of
    // which hide the lead picker AND the date field — and was then written
    // against a lead the form was no longer showing. Arriving from Lead
    // Detail's "Log activity" link (?lead=) made it reachable with zero
    // switching, since the lead is preselected on mount.
    //
    // `needsAnchor` is recomputed from `value`/`nextAnchorsOnArchitect`, not
    // read from the render-scope constants, which still hold the OUTGOING
    // type at this point.
    const nextNeedsAnchor = value && value !== 'office_day' && !nextAnchorsOnArchitect
    if (!nextNeedsAnchor) {
      setSelectedLead(null)
      setChangingLead(false)
    } else if (preselectedLead) {
      // Coming back to a lead-anchored type restores the lead this screen was
      // opened with, rather than making a rep who arrived from Lead Detail
      // find it again — same reasoning resetForm already uses.
      setSelectedLead(preselectedLead)
    }
    setNextFollowupDate('')
    setFollowupNote('')
  }

  // The BDM-only Lead/Architect toggle for Call. Switching modes clears
  // whichever anchor the form is about to stop showing — same "don't let an
  // abandoned field get written" discipline selectActivityType follows above.
  function selectCallAnchorMode(mode) {
    setCallAnchorMode(mode)
    if (mode === 'architect') {
      setSelectedLead(null)
      setChangingLead(false)
    } else {
      setSelectedArchitect(null)
      setFirmParty(null)
    }
    setNextFollowupDate('')
    setFollowupNote('')
  }

  function resetForm() {
    setActivityType(null)
    setSelectedLead(preselectedLead)
    setSelectedArchitect(null)
    setFirmParty(null)
    setChangingLead(false)
    setChangingArchitect(false)
    setCallAnchorMode('lead')
    setNotes('')
    setAccompaniedBy('')
    setWorkSummary('')
    setStartTime('')
    setEndTime('')
    setMeetingLocation('')
    setRfqWindowCount('')
    setRfqProductIds([])
    setOrderValue('')
    setNextFollowupDate('')
    setFollowupNote('')
    setSubmitError(null)
    setResult(null)
  }


  async function handleSubmit(event) {
    event.preventDefault()
    setSubmitError(null)
    setSubmitting(true)

    // The architect (and, if picked, their firm) may still be an unsaved
    // draft from PartySearchOrCreate's deferCreate mode — materialized here,
    // right before the activity that references it, so backing out of this
    // form before Log it never leaves a real, permanent party behind.
    const architectResult = anchorOnArchitect
      ? await materializePartyDraft(selectedArchitect, actingForId)
      : { data: null }
    if (architectResult.error) {
      setSubmitError(`Couldn't save the architect: ${errorMessage(architectResult.error)}`)
      setSubmitting(false)
      return
    }
    const resolvedArchitect = architectResult.data

    const firmResult = showFirmField
      ? await materializePartyDraft(firmParty, actingForId)
      : { data: firmParty }
    if (firmResult.error) {
      setSubmitError(`Couldn't save the firm: ${errorMessage(firmResult.error)}`)
      setSubmitting(false)
      return
    }
    const resolvedFirmParty = firmResult.data

    // Resolved fresh here rather than trusting resolvedRfqKind (which only
    // drives the on-screen hint) — this is the value that actually gets
    // written, and the on_hold branch needs its own await regardless of
    // whether the hint's effect has finished by the time Log it is tapped.
    let finalRfqKind = null
    let willAdvanceToRfq = false
    // Whether this RFQ goes to the desk, asked again now rather than trusted
    // from page load: the trigger that creates the desk RFQ asks the database
    // at the moment of the insert, and this decides whether the form ALSO
    // moves the lead — the two must not both do it, or both skip it. If the
    // read fails, the answer from page load stands; if that never came either,
    // the desk is taken to be ON (it has been since 2026-10-06): the form
    // moving the lead itself would now be refused by the stage gate
    // (migration_rfq_desk_stage_gate.sql), sinking the rest of the lead update.
    let sendsToDesk = false
    let replacedCount = 0
    if (activityType === 'rfq_raised' && selectedLead) {
      const stageForClassification =
        selectedLead.current_stage === 'on_hold'
          ? await resolvePausedAtStage(selectedLead.id)
          : selectedLead.current_stage ?? 'calling'
      const { data: settingsNow } = await fetchRfqDeskSettings()
      sendsToDesk = settingsNow ? isDeskLive(settingsNow) : deskSettings ? deskLive : true
      // Read before the insert: the trigger behind it withdraws what waits.
      const prior = await resolvePriorRfqs(selectedLead.id, sendsToDesk)
      finalRfqKind = rfqKindForLead(stageForClassification, prior.hasPrior)
      replacedCount = prior.waiting.length
      willAdvanceToRfq =
        !sendsToDesk &&
        !loggingOnTeamLead &&
        finalRfqKind === FRESH_RFQ &&
        shouldAdvanceToRfq(selectedLead.current_stage ?? 'calling')
    }
    // What the success card says about the approval — the same words the
    // hint used (deskApprovalNote), decided from the values actually written.
    const deskOutcome = sendsToDesk
      ? deskApprovalNote(finalRfqKind === FRESH_RFQ, shouldAdvanceToRfq(selectedLead?.current_stage ?? 'calling'))
      : null

    const { data: activity, error: activityError } = await supabase
      .from('activities')
      .insert({
        employee_id: actingForId,
        lead_id: selectedLead?.id ?? null,
        party_id: anchorOnArchitect ? resolvedArchitect?.id ?? null : null,
        // A Client Meeting is never stored as itself — it lands as an Old
        // or New Meeting. The DB CHECK refuses the unbucketed value, so this
        // resolution cannot be skipped by any future write path either.
        activity_type: resolvedMeetingType ?? activityType,
        // Type-guarded like the fields below, and never the person the
        // activity is credited to — a coordinator switching "Who is this
        // for?" to the exec already picked here would otherwise tag someone
        // as accompanying themselves (the dropdown hides them, but the held
        // value survives the switch).
        accompanied_by:
          offersAccompaniedBy && accompaniedBy && Number(accompaniedBy) !== actingForId ? Number(accompaniedBy) : null,
        notes: notes.trim() || null,
        // Each guarded by its own type as well as cleared in
        // selectActivityType — belt-and-braces, matching how leads_generated
        // was guarded before it was retired from this form.
        work_summary: isOfficeDay ? workSummary.trim() || null : null,
        start_time: isOfficeDay ? startTime || null : null,
        end_time: isOfficeDay ? endTime || null : null,
        meeting_location: isClientMeeting ? meetingLocation || null : null,
        // Only ever included for an RFQ Raised submission — omitted
        // entirely (not sent as null) for every other type, so this brand-
        // new column can't break every OTHER activity insert if this ships
        // before Schema/migration_rfq_kind.sql has been run. Matches the
        // Architect Meeting precedent: until the migration runs, only RFQ
        // Raised itself fails (a normal inline "column does not exist"
        // error), nothing else in this form is affected.
        // The window count and segments ride the same guard: the database
        // allows them on an RFQ Raised only (activities_rfq_details_check).
        ...(activityType === 'rfq_raised'
          ? { rfq_kind: finalRfqKind, rfq_window_count: rfqWindowNumber, rfq_product_ids: rfqProductIds }
          : {}),
      })
      .select()
      .single()

    if (activityError) {
      setSubmitError(`Couldn't log the activity: ${errorMessage(activityError)}`)
      setSubmitting(false)
      return
    }

    const warnings = []

    // The desk RFQ and its alert to the Production Executive were written by
    // database triggers with this insert. Ask the push sender to flush now
    // rather than at its next scheduled run — fire and forget, exactly like a
    // reassignment: the activity is already saved, and the schedule is the
    // guarantee.
    if (sendsToDesk) requestAssignmentPush()

    // Rule 4.1/4.2 (FOLLOWUPS.md) — arriving here from Home's "Log call"/"Log
    // visit" on a due follow-up is what's supposed to close it, with this
    // activity recorded as the proof. Previously nothing here read `?followup=`
    // at all, so the reminder stayed open forever no matter what got logged.
    // Guarded on followUpClosed so "Log another activity" (which keeps the
    // same URL) doesn't try to re-close an already-closed reminder.
    //
    // Closed only if the reminder belongs to whoever this activity is credited
    // to — otherwise a manager could close a rep's reminder with their own work.
    let reminderClosed = false
    if (followUpId && !followUpClosed && !followUpAnchorMatches) {
      warnings.push("The reminder you came from wasn't closed — this activity is on a different lead or architect.")
    } else if (followUpId && !followUpClosed) {
      const { data: closedFollowUp, error: followUpCloseError } = await markFollowUpDone(
        followUpId,
        activity.id,
        actingForId
      )
      setFollowUpClosed(true)
      reminderClosed = Boolean(closedFollowUp) && !followUpCloseError
      if (followUpCloseError) {
        warnings.push(`Activity logged, but the follow-up couldn't be marked done: ${errorMessage(followUpCloseError)}`)
      } else if (!closedFollowUp) {
        warnings.push("Activity logged, but the follow-up wasn't closed — it belongs to someone else.")
      }
    }

    // Set once the leads.current_stage write actually succeeds — drives the
    // "Stage moved to RFQ Raised" confirmation on the success card. Declared
    // outside the block below so it's still in scope when setResult reads it.
    let stageMovedToRfq = false

    if (selectedLead) {
      const leadUpdates = {}

      // With the desk on, the approval stamps these (rfqs_after_write() in
      // SQL) — an RFQ only counts as raised once it passes the technical check.
      // A manager on a team lead never writes these: the lock refuses
      // rfq_raised / rfq_raised_at outright, and one refused column would sink
      // the whole UPDATE. Only reachable with the desk switched off.
      if (activityType === 'rfq_raised' && !sendsToDesk && loggingOnTeamLead) {
        warnings.push(`The lead's own RFQ dates weren't updated — it belongs to ${teamLeadOwnerName}.`)
      }
      if (activityType === 'rfq_raised' && !sendsToDesk && !loggingOnTeamLead) {
        leadUpdates.rfq_raised = true
        leadUpdates.rfq_raised_at = todayISO()
        // The owner's request: recording a fresh RFQ also moves the lead to
        // RFQ Raised stage, so the exec doesn't have to separately remember
        // to flip the stage chip by hand. Never fires for a revised RFQ, or
        // for an on_hold/won/lost lead — see shouldAdvanceToRfq.
        if (willAdvanceToRfq) {
          leadUpdates.current_stage = 'rfq'
        }
      }
      if (activityType === 'booking_update' && orderValue !== '') {
        leadUpdates.order_value = Number(orderValue)
      }
      // The RFQ's products ARE the lead's products: picking them here sets the
      // lead's list (owner's ruling) — only when they changed, so an untouched
      // picker never rewrites the lead. Not on a team member's lead: a manager
      // can't edit its product list, so there the picked products live on the
      // RFQ alone (activities.rfq_product_ids) and the lead's list stays theirs.
      if (activityType === 'rfq_raised' && !loggingOnTeamLead) {
        const before = leadProductIds(selectedLead).map(Number)
        const changed = before.length !== rfqProductIds.length || before.some((id, i) => id !== Number(rfqProductIds[i]))
        if (changed) leadUpdates.product_ids = rfqProductIds
      }
      // next_followup_date is NOT written here anymore. It used to be — a bare
      // date stamp with no title, no notes, no push and no row in follow_ups,
      // which made it invisible in every reminder list while still rendering
      // on Lead Detail as though a follow-up were scheduled. This was the
      // single biggest source of the measured 78% orphan rate (21 of 27 leads
      // showing a follow-up date had no reminder behind them).
      //
      // The field now creates a REAL follow-up below (FOLLOWUPS.md Rule 4.6),
      // and the lead's own column is derived from it by a database trigger
      // (Rule 1.2). Writing it by hand here would recreate the orphan.

      if (Object.keys(leadUpdates).length > 0) {
        const { error: leadUpdateError } = await supabase
          .from('leads')
          .update(leadUpdates)
          .eq('id', selectedLead.id)

        if (leadUpdateError) {
          warnings.push(`Activity logged, but updating the lead failed: ${errorMessage(leadUpdateError)}`)
        } else if (willAdvanceToRfq) {
          stageMovedToRfq = true
          // Same two-write shape LeadStageSection's applyStage always uses —
          // stage_history is the only place the funnel reach-counts,
          // avg-days-in-stage, and the Deal progress stepper's per-stage
          // dates come from, so a bare current_stage update with no matching
          // row here would silently go missing from all three. changed_by
          // is the real actor (matters when a coordinator logs this on an
          // exec's behalf), not actingForId.
          const { error: stageHistoryError } = await supabase
            .from('stage_history')
            .insert({ lead_id: selectedLead.id, stage: 'rfq', changed_by: employee?.id ?? null })

          if (stageHistoryError) {
            warnings.push(`Stage moved to RFQ Raised, but logging the stage history failed: ${errorMessage(stageHistoryError)}`)
          }
        }
      }

      // Never on a team member's lead — sites UPDATE is creator-or-owner, and
      // the field isn't shown there, so there is nothing the manager chose.
      if (isSiteVisit && selectedLead.sites?.id && !loggingOnTeamLead) {
        const resolvedSiteStage = siteStage || null
        if (resolvedSiteStage !== (selectedLead.sites.site_stage ?? null)) {
          const { error: siteUpdateError } = await supabase
            .from('sites')
            .update({ site_stage: resolvedSiteStage })
            .eq('id', selectedLead.sites.id)

          if (siteUpdateError) {
            warnings.push(`Activity logged, but updating the site stage failed: ${errorMessage(siteUpdateError)}`)
          }
        }
      }
    }

    // The firm is a property of the architect, not of this meeting, so the
    // link is written onto their party row. setPartyFirm owns the no-op and
    // silent-RLS-rejection handling — see src/lib/partyQueries.js.
    if (showFirmField && resolvedArchitect) {
      const firmWarning = await setPartyFirm({
        partyId: resolvedArchitect.id,
        partyName: resolvedArchitect.name,
        firmId: resolvedFirmParty?.id ?? null,
        currentFirmId: resolvedArchitect.firm?.id ?? null,
      })
      if (firmWarning) warnings.push(`Activity logged, but ${firmWarning}`)
    }

    // Architect Meeting has no lead to write next_followup_date onto, so its
    // "Next follow-up" instead creates a real reminder (same table/helper
    // LeadDetail's On Hold flow already uses) assigned to whoever the meeting
    // is credited to (actingForId — the exec, when a coordinator logged this
    // on their behalf), linked to the architect party. createdBy stays the
    // real actor, so FollowUpList's "Assigned by {name}" shows correctly when
    // the two differ.
    //
    // activityType tags what actually generated this reminder — usually
    // 'architect_meeting' (BDM.md Step 7, owner's ruling: an architect's next
    // meeting IS a follow-up, exactly like an exec's), or 'call' for a BDM's
    // Call logged in architect mode. Either way isArchitectFollowUp() (see
    // followUpQueries.js) identifies it from the PARTY's type, not this
    // column, and "Log activity & close" always comes back here via ?party=
    // regardless of which type is stored — so this only affects how the
    // reminder is labelled on screen, never how it's closed.
    if (anchorOnArchitect && resolvedArchitect && nextFollowupDate) {
      const { error: followUpError } = await createFollowUp({
        assignedTo: actingForId,
        createdBy: employee?.id,
        partyId: resolvedArchitect.id,
        activityType,
        title: `Follow up with ${resolvedArchitect.name}`,
        // Deliberately does NOT fall back to the activity's own notes. It
        // used to, which meant a rep who left the follow-up note blank got
        // the story of the meeting they just had copied into the reminder
        // for the next one — the app performing, at the data layer, exactly
        // the mix-up the form is now shaped to prevent. Blank stays blank,
        // same as the lead-anchored path below.
        notes: followupNote.trim() || null,
        dueDate: nextFollowupDate,
      })

      if (followUpError) {
        warnings.push(`Activity logged, but the follow-up reminder wasn't saved: ${errorMessage(followUpError)}`)
      }
    }

    // A lead-anchored "Next follow-up" creates a real reminder — same table,
    // same helper, same push pipeline as every other reminder in the app.
    // Its own due date is what drives the push notification later; nothing
    // here needs to react to it beyond saving it.
    //
    // Guarded on `needsAnchor` as well as `selectedLead` for the same reason
    // rfq_raised and order_value are type-guarded above: selectActivityType
    // clears these fields on a type change, but the guard is what makes it
    // impossible for a date to be written by a form that never showed it.
    //
    // On a team member's lead the reminder goes to the lead's OWNER, not the
    // manager who stepped in — the same rule LeadQuickActions' "Set follow-up"
    // follows: the rep carries the relationship, and it is their device the push
    // should reach. createdBy stays the manager, so the row reads "Assigned by".
    if (needsAnchor && selectedLead && nextFollowupDate) {
      const { error: followUpError } = await createFollowUp({
        assignedTo: loggingOnTeamLead ? selectedLead.owner_employee_id : actingForId,
        createdBy: employee?.id,
        partyId: selectedLead.party_id ?? null,
        leadId: selectedLead.id,
        activityType,
        title: `Follow up with ${leadLabel(selectedLead)} after ${ACTIVITY_LABELS[activityType] ?? 'activity'}`,
        notes: followupNote.trim() || null,
        dueDate: nextFollowupDate,
      })

      if (followUpError) {
        warnings.push(`Activity logged, but the follow-up reminder wasn't saved: ${errorMessage(followUpError)}`)
      }
    }

    setSubmitting(false)
    setResult({ activity, warnings, stageMovedToRfq, reminderClosed, deskOutcome, replacedCount })
  }

  if (result) {
    return (
      <div className="vip-card vip-narrow">
        <p className="vip-success" role="status" aria-live="polite" style={{ fontSize: 15, fontWeight: 600 }}>
          Activity logged.
        </p>
        <div className="vip-facts" style={{ borderTop: 'none', paddingTop: 0 }}>
          <div>
            <div className="vip-fact-label">Type</div>
            <div className="vip-fact-value">{ACTIVITY_LABELS[result.activity.activity_type]}</div>
          </div>
          {selectedLead && (
            <div>
              <div className="vip-fact-label">Lead</div>
              <div className="vip-fact-value">
                <Link to={`/leads/${selectedLead.id}`}>#{selectedLead.id}</Link>
                {loggingOnTeamLead ? ` · ${teamLeadOwnerName}’s lead` : ''}
              </div>
            </div>
          )}
          {anchorOnArchitect && selectedArchitect && (
            <div>
              <div className="vip-fact-label">
                {selectedArchitect.party_type === 'firm' ? 'Architect firm' : 'Architect'}
              </div>
              <div className="vip-fact-value">{selectedArchitect.name}</div>
            </div>
          )}
          {showFirmField && firmParty && (
            <div>
              <div className="vip-fact-label">Firm</div>
              <div className="vip-fact-value">{firmParty.name}</div>
            </div>
          )}
          {result.activity.accompanied_by && (
            <div>
              <div className="vip-fact-label">Accompanied by</div>
              <div className="vip-fact-value">
                {employees.find((e) => e.id === result.activity.accompanied_by)?.name ?? 'A colleague'}
              </div>
            </div>
          )}
          {isClientMeeting && result.activity.meeting_location && (
            <div>
              <div className="vip-fact-label">Meeting location</div>
              <div className="vip-fact-value">{meetingLocationLabel(result.activity.meeting_location)}</div>
            </div>
          )}
          {result.activity.rfq_kind && (
            <div>
              <div className="vip-fact-label">RFQ</div>
              <div className="vip-fact-value">{RFQ_KIND_LABELS[result.activity.rfq_kind]}</div>
            </div>
          )}
          {result.activity.rfq_window_count && (
            <div>
              <div className="vip-fact-label">Windows</div>
              <div className="vip-fact-value">{result.activity.rfq_window_count}</div>
            </div>
          )}
          {result.activity.rfq_product_ids?.length > 0 && (
            <div>
              <div className="vip-fact-label">Products</div>
              <div className="vip-fact-value">{productNames(result.activity.rfq_product_ids, productMap) ?? '—'}</div>
            </div>
          )}
          {isOfficeDay && formatTimeRange(result.activity.start_time, result.activity.end_time) && (
            <div>
              <div className="vip-fact-label">Time</div>
              <div className="vip-fact-value">
                {formatTimeRange(result.activity.start_time, result.activity.end_time)}
              </div>
            </div>
          )}
        </div>
        {isOfficeDay && result.activity.work_summary && (
          <p className="vip-form-note">What you did: {result.activity.work_summary}</p>
        )}
        {result.stageMovedToRfq && <p className="vip-form-note">Stage moved to RFQ Raised.</p>}
        {result.deskOutcome != null && (
          <p className="vip-form-note">Sent to the technical check.{result.deskOutcome}</p>
        )}
        {result.replacedCount > 0 && (
          <p className="vip-form-note">The earlier RFQ waiting at the technical check was withdrawn.</p>
        )}
        {result.reminderClosed && <p className="vip-form-note">Reminder closed.</p>}
        {notes && <p className="vip-form-note">Notes: {notes}</p>}
        {result.warnings.map((w) => (
          <p key={w} className="vip-error" role="alert">
            {w}
          </p>
        ))}

        <button type="button" className="vip-btn vip-btn-secondary vip-btn-sm" onClick={resetForm}>
          Log another activity
        </button>
      </div>
    )
  }

  // "What happened" then "what's next" — one grammar for every activity type.
  // Reps were typing the story of the call into the follow-up note and the
  // next action into Notes, because the future question used to be asked
  // first and the only field carrying a real example was the follow-up one.
  // The fix is three-part and all three parts matter: Notes now always comes
  // first, the two placeholders name their own tense (see the constants at
  // the top of this file), and the follow-up pair sits below a hairline rule
  // so the two are visibly different regions rather than one column of
  // boxes. Order alone would only change WHICH box collects the wrong text.
  //
  // Defined once rather than repeated in each branch: this markup used to be
  // copy-pasted three times, which is the drift shape this codebase keeps
  // paying for elsewhere (see BottomNav's nav gates).
  //
  // No heading and no explainer line, at the owner's direction — the rule
  // alone marks the seam. .vip-next-step, not .vip-section-split: that rule
  // is --vip-line-soft (#eef2f2), which is LIGHTER than this page's own
  // background (#e6ebeb), so the hairline was invisible here even though it
  // reads fine inside a white card elsewhere. Measured, not eyeballed.
  const nextStepBlock = (
    <div className="vip-next-step vip-stack-s">
      <label className="vip-field">
        Next follow-up{' '}
        <span className="vip-field-hint">
          {loggingOnTeamLead ? `optional · the reminder goes to ${teamLeadOwnerName}` : 'optional'}
        </span>
        <input
          className="vip-input"
          type="date"
          value={nextFollowupDate}
          onChange={(e) => setNextFollowupDate(e.target.value)}
        />
      </label>
      {nextFollowupDate && (
        <label className="vip-field">
          What's the follow-up for? <span className="vip-field-hint">optional</span>
          <input
            className="vip-input"
            type="text"
            value={followupNote}
            onChange={(e) => setFollowupNote(e.target.value)}
            placeholder={FOLLOWUP_NOTE_PLACEHOLDER}
          />
        </label>
      )}
    </div>
  )

  // A colleague who came along — typically a manager at a negotiation. The
  // lead's owner logs the meeting once and tags them here; the colleague then
  // sees it in their own CRM with an "Accompanied" tag, uncounted and
  // name-only (see src/lib/accompaniedQueries.js). Every active employee is
  // offered, as Site Visit always did (the owner's ruling, 2026-09-18).
  // Defined once and placed in each branch as a fact about the meeting, ahead
  // of Notes — the same grammar every branch follows.
  const accompaniedByField = (
    <label className="vip-field">
      Accompanied by <span className="vip-field-hint">optional · they'll see it in their CRM</span>
      <select className="vip-select" value={accompaniedBy} onChange={(e) => setAccompaniedBy(e.target.value)}>
        <option value="">— Not specified —</option>
        {employees
          .filter((e) => e.id !== actingForId)
          .map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
      </select>
    </label>
  )

  return (
    <form className="vip-form vip-narrow vip-pad-sticky-footer" onSubmit={handleSubmit}>
      {isCoordinator && (
        <label className="vip-field">
          Who is this for? *
          {teamExecsLoaded && teamExecs.length === 0 ? (
            <p className="vip-form-note">You have no sales executives assigned to you yet.</p>
          ) : (
            <select
              className="vip-select"
              value={forExec?.id ?? ''}
              onChange={(e) => {
                setForExec(teamExecs.find((ex) => String(ex.id) === e.target.value) ?? null)
                // Switching exec mid-form invalidates any lead already picked
                // for the previous one — LeadSearchSelect re-scopes to the
                // new exec, but a stale selectedLead wouldn't re-validate
                // itself against that scope on its own.
                setSelectedLead(null)
              }}
              disabled={leadPreselectedAndLocked}
            >
              <option value="">{teamExecsLoaded ? '— Select an exec —' : 'Loading your team…'}</option>
              {teamExecs.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name}
                </option>
              ))}
            </select>
          )}
        </label>
      )}

      <h2 className="vip-lede">What did you do?</h2>

      <div className="vip-choice-grid" role="group" aria-label="What did you do?">
        {LOGGABLE_ACTIVITY_TYPES.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={activityType === opt.value ? 'vip-choice vip-active' : 'vip-choice'}
            onClick={() => selectActivityType(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {canAnchorOnArchitect && (
        <div className="vip-stack-s">
          <div className="vip-field-label">Who's this call with?</div>
          <div className="vip-choice-row" role="group" aria-label="Who's this call with?">
            <button
              type="button"
              className={callAnchorMode === 'lead' ? 'vip-choice vip-active' : 'vip-choice'}
              onClick={() => selectCallAnchorMode('lead')}
            >
              A lead
            </button>
            <button
              type="button"
              className={callAnchorMode === 'architect' ? 'vip-choice vip-active' : 'vip-choice'}
              onClick={() => selectCallAnchorMode('architect')}
            >
              An architect
            </button>
          </div>
        </div>
      )}

      {needsAnchor && (
        <>
          <div className="vip-card-head">
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--vip-ink)' }}>Against which lead?</div>
          </div>
          {leadPreselectedAndLocked ? (
            <div className="vip-row">
              <div className="vip-row-main">
                <div className="vip-row-title">{leadLabel(selectedLead)}</div>
                {loggingOnTeamLead && <div className="vip-row-sub">{teamLeadOwnerName}’s lead</div>}
              </div>
              <button type="button" className="vip-btn-link" onClick={() => setChangingLead(true)}>
                Change
              </button>
            </div>
          ) : isCoordinator && !forExec ? (
            <p className="vip-form-note">Select who this is for above, to search their leads.</p>
          ) : (
            // A manager searches their own leads and their team's in one list
            // (allLeads is "everything RLS lets you read", which for a manager
            // is exactly that), each team lead tagged with its owner.
            <LeadSearchSelect
              onSelect={setSelectedLead}
              employeeId={actingForId}
              allLeads={isManagerUser}
              showOwner={isManagerUser}
            />
          )}
        </>
      )}

      {anchorOnArchitect && (
        <>
          <div className="vip-card-head">
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--vip-ink)' }}>Architect</div>
          </div>
          {/* 'firm' renders as "architect firm" (src/lib/partyTypeOptions.js)
              — a meeting is as often with the practice as with one person.
              Two options rather than one means PartySearchOrCreate now shows
              its Type dropdown here, where it used to be hidden. showFirmName
              is deliberately NOT passed: the create form's own firm box only
              covers a party being created, and the always-visible field below
              covers existing architects too, so passing both would put two
              firm inputs on screen at once. */}
          {/* Arrived from an architect follow-up: the architect is already
              known, so confirm it rather than asking again — the ?lead= row's
              shape. "Change" falls back to the normal picker. */}
          {architectPreselectedAndLocked ? (
            <div className="vip-row">
              <div className="vip-row-main">
                <div className="vip-row-title">{selectedArchitect.name}</div>
              </div>
              <button
                type="button"
                className="vip-btn-link"
                onClick={() => {
                  setChangingArchitect(true)
                  setSelectedArchitect(null)
                }}
              >
                Change
              </button>
            </div>
          ) : (
            <PartySearchOrCreate
              label="Architect name"
              defaultPartyType="architect"
              typeOptions={['architect', 'firm']}
              deferCreate
              onSelect={setSelectedArchitect}
              createdByEmployeeId={actingForId}
            />
          )}

          {/* key on the architect's id (or, for one not yet saved, their
              name) so the picker re-seeds when a different architect is
              chosen — initialSelected is a seed, not a controlled value. This
              is what makes a known architect's firm appear on its own. */}
          {showFirmField && (
            <PartySearchOrCreate
              key={selectedArchitect.id ?? selectedArchitect.name}
              label="Firm"
              hint={`optional, saved against ${selectedArchitect.name}`}
              defaultPartyType="firm"
              typeOptions={['firm']}
              deferCreate
              initialSelected={selectedArchitect.firm ?? null}
              onSelect={setFirmParty}
              createdByEmployeeId={actingForId}
            />
          )}
        </>
      )}

      {isSiteVisit ? (
        <>
          {/* Facts about the visit that happened, then what happened, then
              what's next. Site stage and Accompanied by moved above Notes so
              every branch reads the same way; Accompanied by in particular
              used to sit BELOW the follow-up, which put a fact about the past
              after a question about the future. */}
          {/* Not on a team member's lead: a manager can't edit its site. */}
          {selectedLead?.sites?.id && !loggingOnTeamLead && (
            <label className="vip-field">
              Site stage <span className="vip-field-hint">optional</span>
              <select className="vip-select" value={siteStage} onChange={(e) => setSiteStage(e.target.value)}>
                <option value="">— Not specified —</option>
                {SITE_STAGE_OPTIONS.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </select>
            </label>
          )}

          {accompaniedByField}

          <label className="vip-field">
            Notes
            <textarea className="vip-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder={NOTES_PLACEHOLDER} />
          </label>

          {selectedLead && nextStepBlock}
        </>
      ) : isOfficeDay ? (
        <>
          {/* Rebuilt 2026-08-18: "Leads generated" is gone, replaced by what
              the rep actually did and the hours they put in. All three are
              required — see officeDaySatisfied. Office Day still asks for no
              lead at all, matching the loosened activity_needs_an_anchor
              CHECK. */}
          <label className="vip-field">
            What did you do? *
            <textarea
              className="vip-textarea"
              value={workSummary}
              onChange={(e) => setWorkSummary(e.target.value)}
              rows={3}
              placeholder="e.g. quote follow-ups, showroom duty, design sheets"
            />
          </label>

          {/* Not a <label> — a label needs one control to point at, and this
              heads a pair. Same treatment as the tap-select groups on New
              Lead. */}
          <div className="vip-stack-s">
            <div className="vip-field-label">Time range *</div>
            <div className="vip-grid-2">
              <label className="vip-field">
                From
                <input
                  className="vip-input"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </label>
              <label className="vip-field">
                Till
                <input
                  className="vip-input"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </label>
            </div>
            {timeRangeInvalid && (
              <p className="vip-error" role="alert">
                Till has to be after From.
              </p>
            )}
          </div>

          <label className="vip-field">
            Notes
            <textarea
              className="vip-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Anything else worth recording"
            />
          </label>
        </>
      ) : isArchitectMeeting ? (
        <>
          {accompaniedByField}

          <label className="vip-field">
            Notes
            <textarea className="vip-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder={NOTES_PLACEHOLDER} />
          </label>

          {nextStepBlock}
        </>
      ) : (
        <>
          {selectedLead && (
            <>
              {/* Sits directly under "Against which lead?" — the meeting's
                  location is a fact about the meeting, asked before the
                  follow-up/value fields that are really about the deal.
                  .vip-choice-row, not .vip-choice-grid: two `flex: 1`
                  children split the track evenly at every width, where the
                  grid would render them quarter-width at desktop. */}
              {isClientMeeting && (
                <div className="vip-stack-s">
                  <div className="vip-field-label">Meeting location *</div>
                  <div className="vip-choice-row" role="group" aria-label="Meeting location">
                    {MEETING_LOCATION_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={meetingLocation === opt.value ? 'vip-choice vip-active' : 'vip-choice'}
                        onClick={() => setMeetingLocation(opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {/* Says out loud what the CRM is about to decide on the
                      rep's behalf. Without it the bucketing is invisible
                      until after the save, and a rep who disagrees has no
                      way to notice before it is on the record. */}
                  {resolvedMeetingType && (
                    <div className="vip-field-hint">
                      Logs as <b>{ACTIVITY_LABELS[resolvedMeetingType]}</b> — this lead is at{' '}
                      {stageLabel(selectedLead.current_stage ?? 'calling')}.
                    </div>
                  )}
                </div>
              )}
              {/* What the desk needs to check it (RFQ-DESK.md §3). Both
                  required. Segments are a multi-pick of six — more than any
                  .vip-choice-grid holds — so wrapping chips, like Follow-ups'
                  "When". */}
              {isRfqRaised && (
                <>
                  <label className="vip-field">
                    Number of windows *
                    <NumPadInput
                      variant="integer"
                      label="Number of windows"
                      type="number"
                      min="1"
                      step="1"
                      maxLength={4}
                      value={rfqWindowCount}
                      onChange={(e) => setRfqWindowCount(e.target.value)}
                    />
                  </label>
                  <ProductPicker
                    value={rfqProductIds}
                    onChange={setRfqProductIds}
                    products={productsQuery.result && !productsQuery.result.error ? productsQuery.result.data : null}
                    label="Products"
                    required
                    hint={
                      loggingOnTeamLead
                        ? `Saved on this RFQ only — ${teamLeadOwnerName} keeps the lead's own product list.`
                        : "The lead's products — change them here and the lead changes too."
                    }
                  />
                </>
              )}
              {/* Says out loud what the CRM is about to decide on the rep's
                  behalf, same reasoning as the Client Meeting hint above —
                  and, with the desk on, where the RFQ goes next. */}
              {isRfqRaised && resolvedRfqKind && (
                <div className="vip-field-hint">
                  Logs as <b>{RFQ_KIND_LABELS[resolvedRfqKind]} RFQ</b>
                  {deskLive
                    ? ` — goes to the technical check next.${deskApprovalNote(resolvedRfqKind === FRESH_RFQ, leadBeforeRfq)}`
                    : rfqWillAdvance
                      ? ' — the lead will move to RFQ Raised stage.'
                      : '.'}
                </div>
              )}
              {isRfqRaised && waitingRfqs.length > 0 && (
                <p className="vip-form-note" role="status">
                  The RFQ raised {formatDateShort(waitingRfqs[0].raised_at)} is still at the technical check. Logging this
                  one replaces it.
                </p>
              )}
              {activityType === 'booking_update' && (
                <label className="vip-field">
                  {/* The column is plain order_value; only the wording says
                      without-GST, at the owner's direction (2026-08-18) and
                      deliberately only here — Lead Detail's Sales progress
                      field and the won-stage prompt still read "Order value". */}
                  Order value without GST <span className="vip-field-hint">optional</span>
                  <NumPadInput
                    variant="decimal"
                    label="Order value without GST"
                    type="number"
                    step="0.01"
                    value={orderValue}
                    onChange={(e) => setOrderValue(e.target.value)}
                  />
                </label>
              )}
            </>
          )}

          {/* Client Meeting is the one generic-branch type that asks it —
              a fact about the meeting, so it sits with the facts above Notes. */}
          {offersAccompaniedBy && accompaniedByField}

          {/* Notes before the follow-up, for every type. The facts above are
              about the activity; this is what happened during it; the Next
              step block below is the only future-tense thing on the form. */}
          {activityType && (
            <label className="vip-field">
              Notes
              <textarea className="vip-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder={NOTES_PLACEHOLDER} />
            </label>
          )}

          {/* anchorSatisfied rather than selectedLead directly — a BDM's Call
              in architect mode has no selectedLead, but the follow-up block
              is exactly as relevant once an architect is picked instead. */}
          {anchorSatisfied && nextStepBlock}
        </>
      )}

      {activityType && (
        <>
          {submitError && <p className="vip-error" role="alert">{submitError}</p>}
          {followUpId && !followUpClosed && !followUpAnchorMatches && (
            <p className="vip-form-note">
              This won't close the reminder you came from — it was for a different{' '}
              {preselectedPartyId ? 'architect' : 'lead'}.
            </p>
          )}

          <div className="vip-sticky-footer">
            <button className="vip-btn" type="submit" disabled={!canSubmit}>
              {submitting ? 'Saving…' : 'Log it'}
            </button>
          </div>
        </>
      )}
    </form>
  )
}

export default ActivityLog
