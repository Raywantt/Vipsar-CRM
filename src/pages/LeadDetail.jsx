import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { useHeaderOverride } from '../contexts/HeaderContext'
import SiteDetailsSection from '../components/SiteDetailsSection'
import ClientDetailsSection from '../components/ClientDetailsSection'
import AdditionalContactsSection from '../components/AdditionalContactsSection'
import SalesProgressSection from '../components/SalesProgressSection'
import QuoteValueCard from '../components/QuoteValueCard'
import LeadQuickActions from '../components/LeadQuickActions'
import LeadActivityTimeline from '../components/LeadActivityTimeline'
import { FeedIcon } from '../components/LeadFeedRow'
import LeadRemarks from '../components/LeadRemarks'
import OrderValueEdit from '../components/OrderValueEdit'
import { fetchActiveSalesExecs } from '../lib/employeeQueries'
import { fetchActiveBdms } from '../lib/bdmQueries'
import { fetchAreas, fetchProducts } from '../lib/lookupQueries'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { fetchLeadAfterRfqMove, fetchLeadDetail, fetchOtherBusinessLeads } from '../lib/leadDetailQueries'
import { describeOtherBusinessLeads } from '../lib/otherBusiness'
import { useLeadLabels } from '../hooks/useLeadLabels'
import { fetchRfqsForLead } from '../lib/rfqQueries'
import LeadFollowUpsCard from '../components/LeadFollowUpsCard'
import LeadRfqCard from '../components/LeadRfqCard'
import LeadOrderCard from '../components/LeadOrderCard'
import { fetchOrdersBoard, fetchSiteEngineers } from '../lib/orderQueries'
import { BOARD_STALE_MS, boardOrder } from '../lib/ordersBoard'
import { latestDeskQuote, revisionLabel } from '../lib/rfqDesk'
import { whatsappHref } from '../lib/whatsapp'
import { useLeadRemarks } from '../hooks/useLeadRemarks'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { quoteControl } from '../lib/quoteValue'
import { leadProductIds, productShares, productsById, productsOf } from '../lib/productShares'
import BdmChip from '../components/BdmChip'
import { isWonImportLead } from '../lib/wonImport'
import { fetchFollowUpsForLead, FOLLOW_UP_OPEN, compareFollowUps } from '../lib/followUpQueries'
import { errorMessage } from '../lib/errorMessage'
import { materializePartyDraft } from '../lib/partyQueries'
import { leadAddress, leadDisplayName, leadSiteLabel } from '../lib/leadName'
import { LEAD_STAGE_OPTIONS, stageLabel } from '../lib/leadStageOptions'
import { stageFg, TONE_GOOD, TONE_WARN, TONE_BAD, TONE_GOOD_SOFT, TONE_WARN_SOFT, TONE_BAD_SOFT, TONE_NEUTRAL, TONE_NEUTRAL_SOFT } from '../lib/statusColors'
import { getInitials } from '../lib/initials'
import { STALE_DAYS, ATTENTION_DAYS, staleGateDays } from '../lib/attention'
import { formatCurrencyCompact } from '../lib/format'
import { todayISO } from '../lib/followupDates'
import { SOURCE_TYPE_LABELS as SOURCE_LABELS } from '../lib/sourceTypeOptions'
import { linkPartiesAsSiteContacts } from '../lib/partyQueries'
import { summariseRfqHistory } from '../lib/rfqKind'
import { withSelfAssignTestOption } from '../lib/selfAssignTest'
import { isPoolLead, sourcingArchitect } from '../lib/poolLeads'
import {
  canHandleOrders,
  canLogActivity,
  canOpenArchitectProfiles,
  canOpenEmployeeProfiles,
  canReassignToBdm,
  isBdm,
  isRfqDeskRole,
  seesManagerActivityOnLeads,
} from '../lib/roles'
import { lossReasonLabel } from '../lib/lossReasonOptions'
import { CONFIG, DEFAULT_STAGE } from '../lib/businessConfig'

// Was a fourth hand-rolled copy of the source labels, which had already
// drifted ('Other referral' vs the shared list's own wording). One list now —
// src/lib/sourceTypeOptions.js — so splitting or renaming a source can't leave
// this page saying something different from the dashboard.

// Probability is whatever the exec actually typed into Sales progress, or
// nothing at all. There used to be a STAGE_PROBABILITY_DEFAULTS map here
// (DATA_CONTRACT.md §4) filling an unset closure_probability in from the
// lead's stage — removed at the owner's direction: a guessed number renders
// identically to a real one, so a lead nobody has assessed read as "70%
// likely" purely for sitting at negotiation. An unset probability now shows
// —, the same way an unquoted lead shows — rather than ₹0 (see
// pipelineValue.js's dealValueOrNull for the same rule on deal value).

// The stepper's fixed backbone — the 8 real funnel stages, always shown in
// this order. 'won'/'lost' are deliberately not part of this fixed list:
// the stepper only ever shows *one* trailing outcome cell (whichever one
// actually happened), not two permanent slots — see the stageSteps build
// below. 'on_hold' isn't part of it either — it's an independent pause
// reachable from any stage (same reasoning drilldownBuilders.js's pipeline
// "progression" chain already applies to 'lost'), so it's spliced in at
// whatever position the lead actually paused at, not a fixed slot.
const FUNNEL_STAGES = LEAD_STAGE_OPTIONS.filter((s) => s !== 'on_hold' && s !== 'won' && s !== 'lost')

// Stable "nothing yet" for the lookup lists, so props don't change identity
// every render before they load. Never mutated.
const NO_ROWS = []

function shortDate(value) {
  if (!value) return null
  return new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}

// Real bug found and fixed: with no guard here, a null `a` (e.g. a lead
// whose created_at is itself null, and which has no activity/stage history
// to fall back to either — confirmed live on lead #402/"VINAY", the source
// of the "20687d ago" figure this fix addresses) fed straight into
// `new Date(null)`, which JS parses as epoch (1970-01-01) — every caller
// below then computed a "days since" figure of ~20687 and rendered it as if
// it meant something. Same null-in-null-out shape attention.js's daysSince
// already uses; every caller here now has to handle a null result instead
// of silently getting a huge fake number.
function daysBetween(a, b) {
  if (!a) return null
  return Math.floor((new Date(b).getTime() - new Date(a).getTime()) / 86400000)
}

// The phone action row's icons (stroke icons in the brand's line style,
// sized by CSS: .vip-l2-actrow svg).
const iconProps = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
function PhoneIcon() {
  return (
    <svg {...iconProps}>
      <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
    </svg>
  )
}
function ChatIcon() {
  return (
    <svg {...iconProps}>
      <path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z" />
    </svg>
  )
}
function LogIcon() {
  return (
    <svg {...iconProps}>
      <path d="M5 7h14M5 12h14M5 17h9" />
    </svg>
  )
}
function MoreIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="6" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="18" cy="12" r="1" />
    </svg>
  )
}

function LeadDetail() {
  const { id } = useParams()
  const { employee } = useAuth()
  const { setOverride } = useHeaderOverride()
  // Brand v2 (screen 6, 2026-12): see section 38 of vipsar-theme.css.
  useBrandV2Page()
  // Shared by the desktop Remarks card and the phone's Activity feed. Not
  // read for the RFQ desk, whose RLS can't reach remarks.
  const { remarks, addRemark } = useLeadRemarks(isRfqDeskRole(employee?.role) ? null : id, employee?.id)

  const [lead, setLead] = useState(null)
  // A desk viewer's decision on this page that took the lead out of their
  // process (an approval, a send-back): { leadId, status }. Their RLS stops
  // reading the lead at that moment (migration_rfq_desk_in_process.sql), so
  // the page says what happened and leads back to Today rather than sitting
  // on a copy they can no longer refresh.
  const [leftQueue, setLeftQueue] = useState(null)
  const [party, setParty] = useState(null)
  // The "other" party and the referrer are read during load, to link them as
  // site contacts (see the loader below). The one thing kept from them is
  // which of the two is an architect, for a BDM lead's "Sourced by … via
  // Architect …" line (BDM.md §7).
  const [sourcingArchitectParty, setSourcingArchitectParty] = useState(null)
  const [site, setSite] = useState(null)
  const [siteContacts, setSiteContacts] = useState([])
  const [stageHistory, setStageHistory] = useState([])
  const [activities, setActivities] = useState([])
  const [ownerHistory, setOwnerHistory] = useState([])
  const [leadFollowUps, setLeadFollowUps] = useState([])
  // The lead's desk RFQs (RFQ-DESK.md). Seeded with the rest of the page and
  // updated in place by the RFQ card's own actions (withdraw).
  const [rfqs, setRfqs] = useState([])
  // Bumped when something outside Sales progress changes a field it holds
  // (the RFQ card's "Mark quote sent to client"), so that form remounts from
  // the new lead instead of keeping its old checkbox and writing it back on
  // the next Save.
  const [salesFormBump, setSalesFormBump] = useState(0)
  // The same for Site details, when a recorded visit changes the site stage
  // (post-sales, P20).
  const [siteFormBump, setSiteFormBump] = useState(0)
  const [lastActivityAt, setLastActivityAt] = useState(null)
  // Mobile-only: which collapsed section (if any) is pushed open as a
  // full-screen editor, and whether the sticky action bar's ⇄ button has
  // opened LeadQuickActions as a sheet. Both unused at ≥1024px, where the
  // desktop rail/inline quick actions render unconditionally instead.
  const [openSection, setOpenSection] = useState(null)
  const [addingSite, setAddingSite] = useState(false)
  const [addSiteError, setAddSiteError] = useState(null)
  const [quickActionsSheetOpen, setQuickActionsSheetOpen] = useState(false)
  // Phone only: which tab was tapped (After the win / Overview / Quote /
  // Activity / Details); null until one is. Every section carries data-l2tab and
  // CSS hides the others below 1024px; at desktop width everything shows and the
  // tab bar is hidden.
  const [tabPicked, setTab] = useState(null)
  // A quick-actions panel opened from a card (Follow-ups' "+ Set follow-up",
  // People's "Reassign") rather than the row's own button — desktop only.
  const [quickRequest, setQuickRequest] = useState(null)
  const requestQuick = (panel) => setQuickRequest((prev) => ({ panel, seq: (prev?.seq ?? 0) + 1 }))
  const clearQuickRequest = () => setQuickRequest((prev) => (prev?.panel ? { panel: null, seq: prev.seq } : prev))
  // Why a lost lead was lost — shown to whoever may read it (owner's ruling,
  // BDM.md Step 4). loss_reasons SELECT decides who that is: the owner, a
  // manager for their team, the BDM for their own leads. For everyone else the
  // query simply returns nothing and nothing renders.
  const [lossReason, setLossReason] = useState(null)

  // INSTANT OPEN (owner's choice, 2026-09-21: "instant, edits wait"). The
  // page paints the copy of this lead the device remembered, and every control
  // that writes stays disabled (`editsLocked`, below) until the fresh copy
  // arrives — usually 1–2 s. A save made from the remembered copy could quietly
  // undo something a colleague changed in the meantime. When the fresh copy
  // lands, the page re-seeds from it ONCE and the edit forms remount (their
  // inputs are useState seeds), so they start from fresh values too.
  //
  // After that the page behaves exactly as it always has: its own saves merge
  // into local state, and later background refreshes (coming back to the app,
  // the refetch every save triggers) are deliberately NOT re-applied —
  // re-seeding would wipe a half-typed form. They still update the remembered
  // copy, so the next open starts from the latest.
  //
  // The lookups are their own remembered queries (shared with other screens),
  // so opening fifty leads doesn't store fifty copies of the areas list.
  // When THIS lead was opened: a copy fetched after it is fresh, one fetched
  // before it is remembered. Reset when the route moves to another lead
  // without remounting (React's "adjust state while rendering" pattern).
  const [opened, setOpened] = useState(() => ({ id, at: Date.now() }))
  if (opened.id !== id) {
    setOpened({ id, at: Date.now() })
    setTab(null)
  }
  const openedAt = opened.id === id ? opened.at : Date.now()
  // The lead's exec and their coordinator also read what the exec's MANAGER
  // logged on it (RLS hides those rows from both) — one extra read, asked only
  // by the two roles it can return anything for. Constant per signed-in user,
  // and the cache is already keyed per user, so it needs no place in the key.
  // A plain boolean argument, not an options object: cachedQueryShape.test.js
  // accepts a fetch that only calls a stamped function with arguments.
  const withManagerActivity = seesManagerActivityOnLeads(employee?.role)
  const detailQuery = useCachedQuery(['lead', id], () => fetchLeadDetail(id, withManagerActivity))
  // The same client in the OTHER business — a tag, never a way in (D5). Its own
  // small query so a failure or a missing migration costs the tag, not the page.
  const alsoWithQuery = useCachedQuery(['lead', id, 'also-with'], () => fetchOtherBusinessLeads(id))
  const alsoWith = describeOtherBusinessLeads(alsoWithQuery.result?.data)
  // This lead's automatic label when its client has other leads (leadLabel.js).
  const leadLabels = useLeadLabels(lead?.party_id != null ? [lead.party_id] : NO_ROWS)
  const execsQuery = useCachedQuery(['dash', 'active-execs'], fetchActiveSalesExecs)
  const areasQuery = useCachedQuery(['lookup', 'areas'], fetchAreas)
  const productsQuery = useCachedQuery(['lookup', 'products'], fetchProducts)
  const activeSalesExecs = execsQuery.result?.data ?? NO_ROWS
  // The BDMs Reassign owner also offers — read only for the role that may hand
  // a lead to one (the shared remembered roster, so it costs nothing if the
  // owner has already opened Architect Network or All Leads).
  const offersBdmOwners = canReassignToBdm(employee?.role)
  const bdmsQuery = useCachedQuery(['bdm', 'active-bdms'], fetchActiveBdms, { enabled: offersBdmOwners })
  const activeBdms = offersBdmOwners ? bdmsQuery.result?.data ?? NO_ROWS : NO_ROWS
  const areas = areasQuery.result?.data ?? NO_ROWS
  const products = productsQuery.result?.data ?? NO_ROWS

  // Which copy the page's own state was seeded from. `version` keys the edit
  // forms, so each seed remounts them.
  const [seed, setSeed] = useState({ id: null, fresh: false, version: 0 })
  // The lead on screen right now, for async work that finishes after the
  // viewer has moved on to another lead.
  const currentIdRef = useRef(id)
  useEffect(() => {
    currentIdRef.current = id
  }, [id])

  const detailResult = detailQuery.result
  const detailUpdatedAt = detailQuery.updatedAt
  // A layout effect, so a remembered copy is on screen in the very first
  // paint — a plain effect showed "Loading…" for one frame first.
  useLayoutEffect(() => {
    if (!detailResult || detailResult.error) return
    const fresh = detailUpdatedAt != null && detailUpdatedAt >= openedAt
    // Seed from the first copy this lead gets, then once more from the first
    // FRESH one — never again (see above).
    if (seed.id === id && (seed.fresh || !fresh)) return

    const d = detailResult.data
    setLead(d.lead)
    setParty(d.party)
    setSourcingArchitectParty(sourcingArchitect(d.referrerParty, d.otherParty))
    setSite(d.site)
    setSiteContacts(d.siteContacts)
    setStageHistory(d.stageHistory)
    setActivities(d.activities)
    setOwnerHistory(d.ownerHistory)
    setLeadFollowUps(d.followUps)
    setRfqs(d.rfqs ?? [])
    const mostRecent = [...d.stageHistory.map((h) => h.changed_at), ...d.activities.map((a) => a.created_at)].sort().pop()
    setLastActivityAt(mostRecent ?? d.lead.created_at)
    setSeed({ id, fresh, version: seed.version + 1 })

    // Leads captured before intake started linking these itself (see
    // LeadQuickCapture) still have an "other" party or referrer that never
    // reached site_contacts. Heal them on sight rather than asking the rep to
    // re-classify someone they already described at intake.
    // linkPartiesAsSiteContacts skips anyone already linked, so this is a
    // no-op on every later visit. Only from a FRESH copy (never write from a
    // remembered one), and only for a viewer who may edit the lead — a rep
    // viewing a colleague's lead is a reader. A failure is left silent on
    // purpose: nothing the reader did caused it.
    if (!fresh || !d.lead.site_id || d.orderViewOnly) return
    const viewerCanEdit =
      employee?.role === 'owner' || employee?.role === 'sales_coordinator' || d.lead.owner_employee_id === employee?.id
    const unlinked = [d.otherParty, d.referrerParty].filter(
      (p) => p && !d.siteContacts.some((c) => c.party_id === p.id)
    )
    if (!viewerCanEdit || unlinked.length === 0) return
    linkPartiesAsSiteContacts({
      siteId: d.lead.site_id,
      parties: unlinked,
      alreadyLinkedPartyIds: new Set(d.siteContacts.map((c) => c.party_id)),
    }).then(({ data: healed }) => {
      if (currentIdRef.current !== id || !healed?.length) return
      setSiteContacts((prev) => [...prev, ...healed.filter((h) => !prev.some((c) => c.id === h.id))])
    })
    // `seed` is read to decide whether to re-seed and is itself set here; the
    // early return above is what stops that from looping.
  }, [detailResult, detailUpdatedAt, id, openedAt, seed, employee?.id, employee?.role])

  // A won lead's order (post-sales, POST-SALES.md) — its own small query, so
  // there's none until the deal is won, and a failure costs the "After the win"
  // section, not the page. On a phone that section is its own tab, opened first
  // (P26).
  const wantsOrder = CONFIG.postSales === true && seed.id === id && lead?.current_stage === 'won'
  // Read from the SAME row the Orders screen draws (orders_board(), P30): the
  // section on both is one component over one read, so they cannot disagree.
  const orderQuery = useCachedQuery(['orders', 'board'], fetchOrdersBoard, {
    enabled: wantsOrder,
    staleTime: BOARD_STALE_MS,
  })
  const order = useMemo(() => {
    if (!wantsOrder || !orderQuery.result || orderQuery.result.error) return null
    return boardOrder((orderQuery.result.data ?? []).find((r) => String(r.lead_id) === String(id)))
  }, [wantsOrder, orderQuery.result, id])
  const tab = tabPicked ?? (order ? 'after' : 'overview')
  // The fixed engineer list, for the visit forms. Asked here rather than inside
  // the section, which mounts late (once the order arrives).
  const engineersQuery = useCachedQuery(['orders', 'site-engineers'], fetchSiteEngineers, {
    enabled: Boolean(order) && canHandleOrders(employee?.role),
  })
  const siteEngineers =
    engineersQuery.result && !engineersQuery.result.error ? engineersQuery.result.data ?? NO_ROWS : NO_ROWS
  // The named coordinator for BDM deals opens such a lead through
  // bdm_order_lead() (P27): to read it and work its order, nothing else.
  const orderViewOnly = Boolean(detailResult?.data?.orderViewOnly)

  // Edits wait while the page shows a remembered copy that is being refreshed,
  // or whose refresh failed (the header then reads "Not updated" and the next
  // return to the app tries again) — and until the lookup lists have
  // something, so a dropdown never renders without its options.
  const seededFromFresh = seed.id === id && seed.fresh
  const editsLocked =
    (!seededFromFresh && (detailQuery.isFetching || Boolean(detailQuery.lastError))) ||
    !execsQuery.result ||
    !areasQuery.result ||
    !productsQuery.result
  // The database now says this lead doesn't exist for this viewer (deleted,
  // or reassigned out of their reach) — never keep showing a remembered copy.
  const goneNow = detailQuery.lastError?.code === 'PGRST116'

  // One naming rule for the whole app (src/lib/leadName.js): the lead's party,
  // then the site's address, then its nickname. This page holds party/site as
  // separate state rather than as embeds, so the shape is assembled here — and
  // because it is DERIVED, adding a client name below re-titles the page (and
  // the header override) on the spot, with no reload and nothing stored.
  const namedLead = lead ? { id: lead.id, parties: party, sites: site } : null
  const leadTitle = namedLead ? leadDisplayName(namedLead) : ''

  useEffect(() => {
    if (!lead) return
    setOverride({ sub: leadTitle })
    return () => setOverride(null)
  }, [lead, leadTitle, setOverride])

  // Keyed on the stage too, so marking the lead lost on this page shows the
  // reason it was just given without a reload. loss_reasons is append-only, so
  // the newest row is the current reason.
  const leadIdForLoss = lead?.id
  const leadIsLost = lead?.current_stage === 'lost'
  useEffect(() => {
    if (!leadIdForLoss || !leadIsLost) {
      setLossReason(null)
      return
    }
    let active = true
    supabase
      .from('loss_reasons')
      .select('reason, competitor_name, lost_at')
      .eq('lead_id', leadIdForLoss)
      .order('lost_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (active) setLossReason(data?.[0] ?? null)
      })
    return () => {
      active = false
    }
  }, [leadIdForLoss, leadIsLost])

  // The desk reads only the leads in their own process (owner's ruling,
  // 2026-10-06), so for them "not found" almost always means "not in your
  // queue any more" — say that, and give them the way back.
  const deskNotHere = isRfqDeskRole(employee?.role)
  if (leftQueue && leftQueue.leadId === Number(id)) {
    return (
      <div className="vip-narrow vip-stack">
        <p className="vip-success" role="status">
          {leftQueue.status === 'sent_back'
            ? 'Sent back to the exec.'
            : leftQueue.status === 'with_estimation'
              ? 'Approved — it is with estimation now.'
              : 'Done.'}{' '}
          This lead has left your queue.
        </p>
        <Link to="/" className="vip-btn">
          Back to Today
        </Link>
      </div>
    )
  }
  const notFound = deskNotHere ? (
    <div className="vip-narrow vip-stack">
      <p className="vip-state-msg">This lead isn't in your queue.</p>
      <Link to="/" className="vip-btn">
        Back to Today
      </Link>
    </div>
  ) : (
    <p className="vip-state-msg">Lead not found.</p>
  )
  if (goneNow) return notFound
  if (seed.id !== id) {
    if (detailResult?.error) return <p className="vip-state-msg-error">{errorMessage(detailResult.error)}</p>
    return <p className="vip-state-msg">Loading…</p>
  }
  if (!lead) return notFound

  // Exactly three people may change a lead (owner's ruling, 2026-08-13): its
  // own sales executive, that exec's sales coordinator, and the owner. Another
  // rep gets nothing — RLS already refuses their UPDATE, and this is the
  // UI-level mirror of that, so they see a clear read-only notice instead of
  // edit forms that would fail on save.
  //
  // The coordinator test is just the role, with no team check alongside it,
  // and that is not a shortcut: `leads` SELECT only ever returns a row to a
  // coordinator through coordinator_team_select, i.e. is_my_team_member(
  // owner_employee_id). If a coordinator can load this lead at all, it is by
  // definition one of their team's. Re-deriving the team here would need the
  // owner's coordinator_id, which this page doesn't fetch, to restate a fact
  // the database has already decided.
  const isOwner = employee?.role === 'owner'
  const isCoordinator = employee?.role === 'sales_coordinator'
  const isManager = employee?.role === 'sales_manager'
  const isMyLead = lead.owner_employee_id === employee?.id
  // A manager viewing one of THEIR OWN leads is simply a rep here and takes
  // the ordinary isMyLead branch below — every limit in this block applies
  // only to a team member's lead.
  const isTeamLeadForManager = isManager && !isMyLead
  // A business development manager (BDM.md Step 4) edits a lead they brought
  // in only while it waits in the pool; once the owner assigns it, it is view
  // only for them — the same line bdm_pool_update draws in RLS (an UPDATE on a
  // handed-off lead matches 0 rows). A lead they work themselves is simply
  // isMyLead. RLS only ever shows a BDM leads tagged to them or owned by them,
  // so "tagged to me" needs no further check here.
  const isBdmViewer = isBdm(employee?.role)
  const isMyPoolLead = isBdmViewer && isPoolLead(lead) && lead.bdm_employee_id === employee?.id
  const isMyHandedOffLead = isBdmViewer && !isMyLead && !isPoolLead(lead) && lead.bdm_employee_id === employee?.id
  const canEdit = !orderViewOnly && (isOwner || isCoordinator || isMyLead || isMyPoolLead)
  // Remarks reach one step further than editing: a BDM keeps adding them on a
  // lead they brought in after it is handed off (owner, 2026-12-23;
  // Schema/migration_bdm_remarks.sql). One flag for the card and the feed.
  const canAddRemark = canEdit || isMyHandedOffLead
  // The RFQ desk (RFQ-DESK.md Step 2): the Production / Estimation Executive
  // read a lead that has a desk RFQ and change nothing on it — no quick
  // actions, no Log activity, and no Call client (owner's ruling, 2026-10-06:
  // the desk deals with the exec, not the client). Their RLS reaches the lead,
  // its parties, site, contacts and stage history, but NOT activities,
  // remarks, follow-ups or ownership history — so anything on this page that
  // is computed from those (the touch health, Last touch, the timeline's
  // "no activity") would read wrong to them, and is switched off below.
  const isDeskViewer = isRfqDeskRole(employee?.role)
  const showCallClient = !isDeskViewer
  // Neither the desk nor a view-only coordinator reads this lead's activities or
  // remarks, so neither is shown a picture built from them.
  const limitedViewer = isDeskViewer || orderViewOnly

  // A sales manager supervises without overwriting: on a team member's lead
  // they get the quick actions (stage, follow-up, reassign) but NOT the
  // detail sections, so `canEdit` above deliberately stays false for them.
  // The database draws the same line one level down — enforce_manager_lock()
  // (Schema/migration_sales_manager.sql STEP 7) permits exactly
  // current_stage / next_followup_date / order_value / owner_employee_id — plus
  // quote_value / quote_lines since 2026-10-09 (migration_manager_quote_value.sql)
  // — on a team lead and refuses every other column — so this is the UI mirror
  // of a real boundary, not the boundary itself. The quote value is the one
  // detail they set without Sales progress: QuoteValueCard, below.
  //
  // `isManager` with no team check beside it is the same shortcut the
  // coordinator test above documents, and it is sound for the same reason:
  // `leads` SELECT only ever reaches a manager through manager_team_select,
  // i.e. is_my_managed_member(owner_employee_id). A team lead they can load
  // is by definition one of their own team's.
  const canQuickAct = canEdit || isManager

  // Reassigning moves a lead between people — an oversight action. The
  // database bounds each supervisor's half: coordinator_team_update's and
  // manager_team_update's WITH CHECK both keep the new owner inside that
  // supervisor's own team. The manager's differs in one respect by design —
  // they MAY take a team lead onto their own name, because unlike a
  // coordinator they carry a quota and work deals themselves.
  const canReassign = !orderViewOnly && (isOwner || isCoordinator || isManager)

  // A sales executive may only move a lead FORWARD; walking it back is a
  // coordinator/owner action. Enforced by the owner_only_stage_change trigger
  // (Schema/migration_lead_edit_rights.sql) — this flag just lets the picker
  // grey the chip out with a reason instead of collecting a database error.
  // A manager is deliberately NOT in this list: the owner's ruling is that
  // they are held to the same one-way funnel as their reps, on their own
  // leads as well as their team's.
  // A BDM may correct a pool lead's stage either way until it's assigned — the
  // stage trigger allows exactly that (migration_bdm_role.sql STEP 7). On a
  // lead they work themselves they're held forward-only, like a rep.
  const canMoveStageBackward = isOwner || isCoordinator || isMyPoolLead

  // Log activity is "record work I personally did". A manager may record
  // theirs against a TEAM member's lead too (owner's ruling, 2026-10-07 — they
  // step in on a visit or meeting when a rep needs help). It is still the
  // manager's own activity, credited to them, never to the rep; Log Activity
  // tags the lead with its owner and stands down the fields that would write
  // onto a lead they can't edit (see loggingOnTeamLead there). It used to be
  // withheld here, back when the picker's owner scoping was the only thing
  // stopping a manager crediting themselves with someone else's deal — that
  // scoping is now the point, not a hole. One flag, read by the desktop row
  // and the mobile action bar alike.
  // A coordinator keeps it: entry-on-behalf is their job, and that screen
  // asks them whose it is.
  //
  // A BDM gets it only on a lead they OWN. Not on a pool lead either: an
  // activity logged there would sit on the exec's lead after assignment,
  // credited to the BDM — and their architect meetings anchor on the
  // architect, not a lead, anyway.
  //
  // canLogActivity first: the role must reach /activity at all. Without it the
  // RFQ-desk roles got the link (none of the exclusions below names them) and
  // it bounced them to Today.
  const canLogActivityHere =
    canLogActivity(employee?.role) && !isOwner && !orderViewOnly && (!isBdmViewer || isMyLead)

  const stage = lead.current_stage ?? 'calling'
  const isWon = stage === 'won'
  const isOnHold = stage === 'on_hold'

  // FOLLOWUPS.md Rule 8.1 — the "hold review" is the reminder that holds this
  // lead paused, and the one that drives the "resumes …" line above. A lead
  // can carry several open reminders now (Rule 3.1), so it has to be picked
  // out rather than assumed to be the only one.
  //
  // Identified as: the earliest-due OPEN follow-up created by the On Hold
  // flow. That flow is the only writer that pairs activity_type 'other' with
  // a title starting "On hold", so both are checked — the title alone would
  // match a reminder a rep happened to name that way, and activity_type
  // 'other' alone also covers Architect Meeting reminders.
  const holdReview = isOnHold
    ? leadFollowUps.find((f) => f.status === FOLLOW_UP_OPEN && f.activity_type === 'other' && f.title?.startsWith('On hold')) ?? null
    : null

  // Rule 8.4 — the reason belongs to the lead, not to a reminder. Reading the
  // column first means completing the hold reminder no longer erases the
  // record of why the lead was paused. The reminder's notes stay as a
  // fallback for leads paused before migration_followups_rebuild.sql ran.
  const holdReason = lead?.on_hold_reason ?? holdReview?.notes ?? null
  const isOpen = !['won', 'lost'].includes(stage)
  const isLost = stage === 'lost'
  const touchDays = daysBetween(lastActivityAt, Date.now())
  // hasTouch: whether there's any real "last touched" fact to report at all
  // (real bug fixed here — see daysBetween's own comment). A lead with
  // neither activity nor a created_at can't honestly be called stale OR
  // active; it renders as unknown (TONE_NEUTRAL), not as either extreme.
  const hasTouch = touchDays != null
  // Who made the last touch. It was always the lead's owner, because only the
  // owner (or their coordinator, logging in the owner's name) could log on a
  // lead. A manager's activity on a team lead breaks that: the newest activity
  // can be someone else's, and "by {owner}" would credit the rep with the
  // manager's visit. So name the logger — but only when that activity IS the
  // latest touch (a later stage change still reads as the owner's, as before).
  const newestActivity = activities.reduce((best, a) => (!best || a.created_at > best.created_at ? a : best), null)
  const lastTouchByOther =
    newestActivity != null &&
    newestActivity.employee_id !== lead.owner_employee_id &&
    lastActivityAt != null &&
    newestActivity.created_at >= lastActivityAt
  const lastTouchBy = (lastTouchByOther ? newestActivity.employees?.name : lead.employees?.name) ?? 'unassigned'
  // Staleness is only a meaningful question for a lead that's both open and
  // not paused. A decided deal (won/lost) isn't something to chase, and a
  // held lead was deliberately taken off the clock by On Hold's own flow —
  // showing either one a red "Needs attention · 180d no touch" pill (or the
  // "Last touch" deal stat colored the same way) reads as exactly the
  // neglect warning it isn't. staleGateDays already excludes on_hold from
  // ever gating "stale" (see attention.js), but the health pill/deal-stat
  // color and copy below still need this guard directly, since they render
  // even when the gate comes back "not stale".
  // Never for the RFQ desk: their RLS hides the lead's activities, so "last
  // touch" would be the last stage change and call an active lead neglected.
  const showTouchHealth = isOpen && !isOnHold && !limitedViewer
  // Every threshold below tests touchGate (floored at HISTORY_STARTS_AT) while
  // every label still prints the real touchDays. A legacy lead therefore reads
  // "Active" until its floored age crosses the line, then reports its true age
  // when it does. See attention.js.
  const touchGate = staleGateDays(lastActivityAt, lead?.created_at ?? null, lead) ?? touchDays
  // Thresholds come from attention.js so this page can't drift from the
  // Needs Attention queue. They were hardcoded 14/7 here, and the labels
  // disagreed with the rest of the app: 7 days read as "Cooling" here but was
  // what the queue itself called stale. Settled 2026-08-10 — 7 days is stale,
  // 14 is when it needs attention.
  const touchColor = !showTouchHealth || !hasTouch
    ? TONE_NEUTRAL
    : touchGate >= ATTENTION_DAYS
      ? TONE_BAD
      : touchGate >= STALE_DAYS
        ? TONE_WARN
        : TONE_GOOD
  const isAtRisk = showTouchHealth && hasTouch && touchGate >= ATTENTION_DAYS

  const statusLabel = isWon ? 'Customer' : isLost ? 'Lost' : isOnHold ? 'On hold' : isAtRisk ? 'At risk' : 'Open lead'
  const statusStyle = isWon
    ? { bg: TONE_GOOD_SOFT, fg: TONE_GOOD }
    : isLost
      ? { bg: TONE_BAD_SOFT, fg: TONE_BAD }
      : isOnHold
      ? { bg: TONE_NEUTRAL_SOFT, fg: TONE_NEUTRAL }
      : isAtRisk
        ? { bg: TONE_BAD_SOFT, fg: TONE_BAD }
        : { bg: 'var(--vip-canvas-2)', fg: 'var(--vip-body)' }
  const healthLabel = !showTouchHealth
    ? null
    : !hasTouch
    ? 'No activity on record'
    : touchGate >= ATTENTION_DAYS
      ? `Needs attention · ${touchDays}d no touch`
      : touchGate >= STALE_DAYS
        ? `Stale · ${touchDays}d`
        : `Active · ${touchDays}d ago`
  const healthStyle = !hasTouch
    ? { bg: TONE_NEUTRAL_SOFT, fg: TONE_NEUTRAL }
    : touchGate >= ATTENTION_DAYS
      ? { bg: TONE_BAD_SOFT, fg: TONE_BAD }
      : touchGate >= STALE_DAYS
        ? { bg: TONE_WARN_SOFT, fg: TONE_WARN }
        : { bg: TONE_GOOD_SOFT, fg: TONE_GOOD }

  const leadSubtitle = [
    party?.party_type,
    // Whatever site descriptor the TITLE didn't take — otherwise a lead named
    // after its address prints that address twice, once above the other.
    leadSiteLabel(namedLead),
    SOURCE_LABELS[lead.source_type] ?? lead.source_type,
    // Real bug fixed here: shortDate(null) returns null, and interpolating
    // that straight into the template literal below produced the literal
    // text "created null" (confirmed live on lead #402/"VINAY", whose
    // created_at is genuinely null in the DB). Guard first so a missing
    // created_at just drops this segment instead of printing it.
    lead.created_at ? `created ${shortDate(lead.created_at)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  // Stage stepper — built off FUNNEL_STAGES (the 8 fixed funnel stages)
  // plus one more fixed slot at the very end, 'outcome': the real next step
  // after Negotiation is always either Won or Lost, so that slot is always
  // shown, not conditionally added once decided. It stays a neutral grey,
  // unlabeled column (same as any other stage still to come) until the
  // lead actually reaches one of the two — then it (and only it) takes on
  // the real color and label for whichever one happened. There are still
  // never two separate Won/Lost columns, just the one that fills in.
  // - on_hold: not a fixed slot — spliced in right after whichever funnel
  //   stage the lead actually paused at (e.g. paused after Quote
  //   submission inserts On hold between Quote submission and
  //   Negotiation), found via the most recent non-on-hold stage_history
  //   row. 'calling' has no explicit stage_history row when a lead has
  //   never been touched (DB default, not a logged "change" — same gap
  //   SalesFunnelCard already works around), so that lookup falls back to
  //   created_at/'calling'. 'outcome' still comes after it — a hold is a
  //   pause, not a replacement of the eventual won/lost step.
  const isDecidedWon = stage === 'won'
  const isDecidedLost = stage === 'lost'
  const effectiveStage = isOnHold
    ? [...stageHistory].reverse().find((h) => h.stage !== 'on_hold')?.stage ?? DEFAULT_STAGE
    : stage
  const displayStages = isOnHold
    ? (() => {
        const idx = FUNNEL_STAGES.indexOf(effectiveStage)
        const insertAt = idx === -1 ? FUNNEL_STAGES.length : idx + 1
        return [...FUNNEL_STAGES.slice(0, insertAt), 'on_hold', ...FUNNEL_STAGES.slice(insertAt), 'outcome']
      })()
    : [...FUNNEL_STAGES, 'outcome']
  const currentIdx = displayStages.indexOf(isOnHold ? 'on_hold' : isDecidedWon || isDecidedLost ? 'outcome' : stage)
  const stageEnteredAt = (s) => {
    const row = stageHistory.find((h) => h.stage === s)
    if (row) return row.changed_at
    return s === DEFAULT_STAGE ? lead.created_at : null
  }
  const stageSteps = displayStages.map((s, i) => {
    if (s === 'outcome') {
      const bar = isDecidedWon ? stageFg('won') : isDecidedLost ? stageFg('lost') : 'var(--vip-line-soft)'
      const label = isDecidedWon ? stageLabel('won') : isDecidedLost ? stageLabel('lost') : 'Won / Lost'
      const meta = isDecidedWon
        ? shortDate(stageEnteredAt('won')) ?? 'not yet'
        : isDecidedLost
          ? shortDate(stageEnteredAt('lost')) ?? 'not yet'
          : 'not yet'
      return { stage: s, label, bar, isCurrent: i === currentIdx, meta }
    }
    return {
      stage: s,
      label: stageLabel(s),
      // Reached (and current) stages show their real stage color; a stage
      // still to come stays neutral grey rather than previewing a hue it
      // hasn't earned yet.
      bar: i <= currentIdx ? stageFg(s) : 'var(--vip-line-soft)',
      isCurrent: i === currentIdx,
      meta: i <= currentIdx ? shortDate(stageEnteredAt(s)) ?? 'not yet' : 'not yet',
    }
  })
  const currentStep = stageSteps.find((st) => st.isCurrent) ?? null
  const daysInPipeline = daysBetween(lead.created_at, Date.now())

  const dealValue = Math.max(Number(lead.order_value ?? 0), Number(lead.quote_value ?? 0))
  const probability = lead.closure_probability
  const hasProbability = probability != null
  const probColor = !hasProbability
    ? TONE_NEUTRAL
    : probability >= 60
      ? TONE_GOOD
      : probability >= 35
        ? TONE_WARN
        : TONE_BAD
  // Calendar comparison on a DATE column — see attention.js's note. A close
  // date of TODAY is not yet slipped; the old instant comparison said it was,
  // from 05:30 IST onwards.
  const closeSlipped = lead.estimated_close_date && isOpen && lead.estimated_close_date < todayISO()
  const dealStats = [
    { label: 'Probability', value: hasProbability ? `${probability}%` : '—', sub: hasProbability ? 'set by owner' : 'not set', color: probColor },
    { label: 'Close date', value: closeSlipped ? 'slipped' : shortDate(lead.estimated_close_date) ?? '—', sub: 'target date', color: closeSlipped ? TONE_BAD : 'var(--vip-ink)' },
    {
      label: 'Last touch',
      // Real bug fixed here: this used to read `${touchDays}d` unguarded —
      // on a lead with no activity and no created_at, touchDays was a fake
      // ~20687 (days since the Unix epoch, from new Date(null)). See
      // daysBetween's own comment.
      //
      // Also unguarded against isOpen/isOnHold: a decided (won/lost) or
      // paused lead isn't something to chase, so this tile no longer shows a
      // staleness-colored day count for either — same reasoning as the
      // health pill above.
      value: showTouchHealth && hasTouch ? `${touchDays}d` : '—',
      sub: showTouchHealth
        ? hasTouch
          ? `ago · by ${lastTouchBy.split(' ')[0]}`
          : 'no activity on record'
        : isDeskViewer
          ? 'not visible to the desk'
          : isOnHold
            ? 'on hold'
            : 'closed',
      color: touchColor,
    },
  ]

  // When the lead was won — the stage_history 'won' row, the same proxy
  // computeOrderValueActuals relies on. The header's "won" date reads it.
  // (It used to date the Quotes & orders card's
  // Order row; that card is gone — its two facts live on the RFQ card, sent
  // date, and in the header, order value once won.)
  const wonAt = stageHistory.find((h) => h.stage === 'won')?.changed_at

  // The lead's products, in the owner's order, each with its share of the deal
  // value by the latest quote's split (productShares.js — the rule every
  // by-product report reads).
  const productMap = productsById(products)
  const leadProducts = productsOf(leadProductIds(lead), productMap)
  const { shares: productShareList, unsplit: productUnsplit } = productShares(lead, dealValue)
  const shareOf = (id) => productShareList.find((x) => Number(x.productId) === Number(id))?.value ?? 0

  // Read by Products in scope, Sales progress below and by the manager's card on a team lead —
  // one answer for both.
  const deskQuote = latestDeskQuote(rfqs)
  const quoteCtl = quoteControl(employee?.role, deskQuote)

  // Products in scope. A won lead shows it on a computer as a small box at the
  // top of the right column (owner, 2026-12-21). An open or lost lead, a phone,
  // and a page with no right column keep the list in the main column.
  const productsInRail = isWon && (isMyHandedOffLead || orderViewOnly || isDeskViewer || canEdit)
  // Which quote the money split comes from (productShares.js reads the lead's
  // latest quote lines; the desk's latest quote is the one that sets them).
  const productNote = deskQuote && productShareList.length > 0 && (
    <span className="vip-card-note">split of the {revisionLabel(deskQuote)} quote</span>
  )
  const productUnsplitHint = productUnsplit > 0 && (
    <p className="vip-field-hint">
      {formatCurrencyCompact(productUnsplit)} not split by product yet — the RFQ desk's next quote splits it.
    </p>
  )
  // Name and value (owner's call, 2026-12-05 — the app keeps no per-product
  // count; the RFQ's window count is on its card). `rows` is the list, `tiles`
  // the small box.
  const productsCard = (look) => (
    <div className="vip-card">
      <div className="vip-card-head">
        <h2 className="vip-card-title">Products in scope</h2>
        {productNote}
      </div>
      {leadProducts.length === 0 ? (
        <p className="vip-empty">No product specified yet.</p>
      ) : (
        <>
          <div className={look === 'tiles' ? 'vip-l2-tiles' : 'vip-l2-prods'}>
            {leadProducts.map((p) => {
              const share = shareOf(p.id)
              return (
                <div key={p.id} className={look === 'tiles' ? 'vip-l2-tile' : 'vip-l2-prod'}>
                  <span className="vip-l2-prod-name">{p.name}</span>
                  <span className="vip-l2-prod-val">{share > 0 ? formatCurrencyCompact(share) : '—'}</span>
                </div>
              )
            })}
          </div>
          {productUnsplitHint}
        </>
      )}
    </div>
  )

  // Mobile's collapsed-sections card (see the return below) — one summary
  // line per section, derived from data already loaded above, not a new
  // fetch. Desktop keeps the four full sections inline instead of this card.
  // One title, read by the mobile summary row and the full-screen panel's
  // header below, so they can't disagree about whether this lead has a client.
  const clientCardTitle = party?.party_type === 'client' ? 'Client details' : 'Client'
  const detailSections = [
    {
      key: 'sales',
      title: 'Sales progress',
      summary: lead.quote_sent ? `quote sent ${shortDate(lead.quote_sent_at)}` : isWon ? 'order booked' : 'not started yet',
    },
    {
      // Deliberately NOT gated on `site` — a lead with no site row is exactly
      // the case that needs reaching, to add one (see handleAddSite below).
      key: 'site',
      title: 'Site details',
      summary: site
        ? [site.locality || site.nickname, site.site_stage].filter(Boolean).join(' · ') || 'no details yet'
        : 'not linked yet',
    },
    {
      // Never gated on `party` either — hiding this row hid the only way to add
      // a client on a phone, on exactly the leads that needed it.
      key: 'client',
      title: clientCardTitle,
      summary:
        party?.party_type === 'client'
          ? party.mobile || 'no mobile on file'
          : party
            ? `no client yet · ${party.name}`
            : 'no client yet',
    },
    site && {
      key: 'contacts',
      title: 'Contacts',
      summary: siteContacts.length > 0 ? `${siteContacts.length} on site` : 'none added yet',
    },
  ].filter(Boolean)
  const SECTION_TITLES = { sales: 'Sales progress', site: 'Site details', client: clientCardTitle, contacts: 'Contacts' }

  // When the current owner got the lead — the header's Owner fact and the
  // People card both say "since".
  const ownerSince = ownerHistory.reduce((t, h) => (!t || h.changed_at > t ? h.changed_at : t), null) ?? lead.created_at

  // People's "Reassign" opens the same reassign panel as the quick actions:
  // inline on desktop, in the More sheet on a phone.
  function openReassign() {
    requestQuick('owner')
    if (!window.matchMedia?.('(min-width: 1024px)').matches) setQuickActionsSheetOpen(true)
  }

  // The rail is one People card (brand v2, the owner's 0A drawing): a row each
  // for the deal owner (Reassign beside them), the client (a call button
  // beside them), who is on site and the site, each with a round icon; then
  // the lead's source and created date.
  // The People card's Reassign replaces the desktop row's "Reassign owner"
  // wherever the rail shows (canEdit's branch); a manager's team lead has no
  // rail, so the row keeps it there (.vip-l2-actions-noreassign).
  const ownerName = lead.employees?.name ?? 'Unassigned'
  const ownerSub = [lead.employees?.office_location, ownerSince ? `since ${shortDate(ownerSince)}` : null]
    .filter(Boolean)
    .join(' · ')
  // The same client in the other business (D5): one row, built once, drawn in
  // the People card wherever there is a rail and as a card of its own on the
  // read-only page that has none — so every role that can open the lead sees it.
  const alsoWithRow = alsoWith && (
    <div className="vip-l2-prow vip-l2-alsowith">
      <span className="vip-l2-pic">
        <FeedIcon name="people" size={16} />
      </span>
      <div className="vip-l2-pmain">
        <span className="vip-l2-k">{alsoWith.title}</span>
        {alsoWith.lines.map((l) => (
          <span key={l.key} className="vip-l2-pline">
            <b>{l.stage}</b>
            <span className="vip-l2-psub"> · {l.owner}</span>
          </span>
        ))}
      </div>
    </div>
  )
  const rail = (
    <div className="vip-stack">
      {productsInRail && <div className="vip-only-desktop">{productsCard('tiles')}</div>}
      <div className="vip-card vip-l2-people">
        <h2 className="vip-card-title">People</h2>

        <div className="vip-l2-prow">
          <span className="vip-l2-pic vip-l2-pic-av">{lead.owner_employee_id ? getInitials(ownerName) : '?'}</span>
          <div className="vip-l2-pmain">
            <span className="vip-l2-k">Deal owner</span>
            {lead.owner_employee_id ? (
              // A plain name, not a link, for a viewer who can't open a Sales
              // Exec Profile (a BDM) — a link that bounces them to Today is
              // worse than no link.
              canOpenEmployeeProfiles(employee?.role) ? (
                <Link to={`/employees/${lead.owner_employee_id}`} className="vip-l2-pname vip-l2-pname-link">
                  {ownerName}
                </Link>
              ) : (
                <span className="vip-l2-pname">{ownerName}</span>
              )
            ) : (
              <span className="vip-l2-pname">
                {isPoolLead(lead) ? 'Not assigned yet' : 'Unassigned'}
              </span>
            )}
            <span className="vip-l2-psub">
              {lead.owner_employee_id ? ownerSub : isPoolLead(lead) ? 'waiting for the owner' : ''}
            </span>
          </div>
          {canReassign && canQuickAct && (
            <button type="button" className="vip-btn-link vip-l2-pact" onClick={openReassign} disabled={editsLocked}>
              Reassign
            </button>
          )}
        </div>
        {/* Every role sees who brought a BDM lead in (BDM.md §7). The BDM's
            name is plain text (a BDM has no Sales Exec Profile); the
            architect's name opens their profile, which every role may see. */}
        {lead.bdm_employee_id != null && (
          <p className="vip-form-note vip-sourced-by">
            Sourced by {lead.bdm_employee_id === employee?.id ? 'you' : lead.bdm?.name ?? 'a business development manager'}
            {sourcingArchitectParty && (
              <>
                {' via Architect '}
                {canOpenArchitectProfiles(employee?.role) ? (
                  <Link to={`/architects/${sourcingArchitectParty.id}`}>{sourcingArchitectParty.name}</Link>
                ) : (
                  sourcingArchitectParty.name
                )}
              </>
            )}
          </p>
        )}
        {lead.created_by?.role === 'sales_coordinator' && lead.created_by_employee_id !== lead.owner_employee_id && (
          <p className="vip-form-note">Added by sales coordinator {lead.created_by.name}</p>
        )}

        <div className="vip-l2-prow">
          <span className="vip-l2-pic">
            <FeedIcon name="people" size={16} />
          </span>
          <div className="vip-l2-pmain">
            <span className="vip-l2-k">{party?.party_type === 'client' ? 'Client' : 'Lead contact'}</span>
            <span className="vip-l2-pname">
              {party?.name ?? 'No client yet'}
              {party && party.party_type !== 'client' && <span className="vip-l2-k"> · {party.party_type}</span>}
            </span>
            {/* The number is shown to everyone; only a viewer offered Call
                client gets the call button. */}
            {party?.mobile && <span className="vip-l2-psub vip-mono">{party.mobile}</span>}
          </div>
          {party?.mobile && showCallClient && (
            <a href={`tel:${party.mobile}`} className="vip-l2-pcall" aria-label={`Call ${party.name ?? 'the client'}`}>
              <PhoneIcon />
            </a>
          )}
        </div>

        {alsoWithRow}

        {siteContacts.length > 0 && (
          <div className="vip-l2-prow">
            <span className="vip-l2-pic">
              <FeedIcon name="people" size={16} />
            </span>
            <div className="vip-l2-pmain">
              <span className="vip-l2-k">On site</span>
              {siteContacts.map((c) => (
                <span key={c.id} className="vip-l2-pline">
                  {/* An architect has a profile page every sales role can
                      open; for the RFQ desk the name is plain text (owner's
                      ruling, 2026-10-06 — a link would bounce them to Today). */}
                  {c.parties?.party_type === 'architect' && canOpenArchitectProfiles(employee?.role) ? (
                    <Link to={`/architects/${c.party_id}`}>{c.parties?.name}</Link>
                  ) : (
                    <b>{c.parties?.name}</b>
                  )}
                  {c.role ? <span className="vip-l2-psub"> · {c.role}</span> : null}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="vip-l2-prow">
          <span className="vip-l2-pic">
            <FeedIcon name="pin" size={16} />
          </span>
          <div className="vip-l2-pmain">
            <span className="vip-l2-k">Site</span>
            {/* Both descriptors, deduped: a scanned lead's nickname is very
                often the address typed again verbatim (lead #447), and
                printing it twice reads as a rendering bug. */}
            <span className="vip-l2-pname">
              {[...new Set([leadAddress(site), site?.nickname].filter(Boolean))].join(' · ') || '—'}
            </span>
            <span className="vip-l2-psub">
              {[
                site?.site_stage,
                SOURCE_LABELS[lead.source_type] ?? lead.source_type,
                lead.created_at ? `created ${shortDate(lead.created_at)}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        </div>
      </div>
    </div>
  )

  // Shared by both LeadQuickActions mounts (desktop inline + mobile sheet's
  // quickActionsProps below) so they can't drift apart. Refreshes the
  // on-hold reason line immediately after a stage change lands on or off
  // 'on_hold', instead of waiting for a reload.
  function handleStageChanged(updatedLead, historyRow) {
    setLead((prev) => ({ ...prev, ...updatedLead }))
    if (historyRow) setStageHistory((prev) => [...prev, historyRow])
    fetchFollowUpsForLead(updatedLead.id).then(({ data }) => setLeadFollowUps(data ?? []))
  }

  // A desk decision on the RFQ card (RFQ-DESK.md Steps 4–5). The database did
  // more than the RFQ row it returns: an approval stamps rfq_raised and may
  // move the lead to RFQ Raised with a stage_history row, and a recorded quote
  // sets the lead's quote_value (rfqs_after_write). Re-read just those, so the
  // stepper, timeline and Sales progress say what happened. A failed re-read
  // leaves the page as it was — the RFQ row itself is right.
  function handleRfqDecided(updated) {
    setRfqs((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
    const leadId = updated.lead_id
    fetchLeadAfterRfqMove(leadId).then(({ data }) => {
      if (currentIdRef.current !== String(leadId)) return
      if (!data) {
        if (isRfqDeskRole(employee?.role)) setLeftQueue({ leadId: Number(leadId), status: updated.status })
        return
      }
      setLead((prev) => ({ ...prev, ...data.lead }))
      if (data.stageHistory) setStageHistory(data.stageHistory)
      // A recorded quote is the lead's new quote value. Sales progress holds
      // Quote value as a form seed — remount it from the new figure (and its
      // new lock) rather than keep the old one to write back on the next Save.
      if (updated.status === 'quoted') setSalesFormBump((n) => n + 1)
    })
  }

  // A recorded visit's site stage is now the site's (P20): show it, and remount
  // Site details so a later Save there can't write the old stage back.
  function handleSiteStage(siteStage) {
    setSite((prev) => (prev ? { ...prev, site_stage: siteStage } : prev))
    setSiteFormBump((n) => n + 1)
  }

  // Set follow-up creates a real follow_ups row (FollowUpForm, the same flow
  // Home's "Add reminder" uses), so this receives the follow-up, not a lead.
  //
  // The lead's own next_followup_date is DERIVED by a database trigger now
  // (FOLLOWUPS.md Rule 1.2) — the earliest due date among its open follow-ups.
  // This mirrors that rule locally rather than assuming the new reminder is
  // the soonest one: a lead can carry several at once (Rule 3.1), so blindly
  // taking the newly-saved date would make this screen disagree with the
  // database whenever an earlier reminder already existed.
  //
  // Also receives every write from the Follow-ups card (done, cancel,
  // reschedule, reopen), so it upserts rather than appends.
  function handleFollowUpSaved(followUp) {
    const next = (
      leadFollowUps.some((f) => f.id === followUp.id)
        ? leadFollowUps.map((f) => (f.id === followUp.id ? followUp : f))
        : [...leadFollowUps, followUp]
    ).sort(compareFollowUps)
    setLeadFollowUps(next)
    const earliest = next.filter((f) => f.status === FOLLOW_UP_OPEN).map((f) => f.due_date).sort()[0] ?? null
    setLead((prev) => ({ ...prev, next_followup_date: earliest }))
  }

  // ONE props object, spread into BOTH LeadQuickActions mounts (the desktop
  // inline one in mainContent below, and the mobile sheet at the end of the
  // return). They used to be built separately, which is the same shape of bug
  // that left a coordinator with no New Lead button on desktop: two renderings
  // of one control, each computing its own inputs, free to drift apart. It has
  // to be declared above mainContent — that's a const, so referencing it from
  // an earlier line would hit the temporal dead zone.
  const quickActionsProps = {
    lead,
    leadTitle,
    canReassign,
    canMoveStageBackward,
    // Permanent delete — owner only, matching the `owner_only_delete` RLS
    // policy and delete_lead_totally()'s own internal role check.
    canDeleteLead: isOwner,
    // Where an on-hold lead actually paused, so the picker ranks it there
    // rather than at the rankless 'on_hold' — otherwise a rep could walk a
    // lead backwards via a detour through On hold. Same derivation the Deal
    // progress stepper uses above.
    pausedAtStage: isOnHold ? effectiveStage : null,
    // ⚠️ TEMPORARY (2026-09-12): adds the logged-in OWNER to the reassign
    // dropdown as "<name> (me — TEST)", so the assignment push notification
    // can be tested end to end on their own phone. Returns the roster
    // untouched for every other role, and for the owner too once the flag in
    // src/lib/selfAssignTest.js is turned off — which is the entire removal.
    activeSalesExecs: withSelfAssignTestOption(activeSalesExecs, employee),
    activeBdms,
    onStageChanged: handleStageChanged,
    onFollowUpSaved: handleFollowUpSaved,
    onOwnerReassigned: (updatedLead, historyRow) => {
      setLead((prev) => ({ ...prev, ...updatedLead }))
      if (historyRow) setOwnerHistory((prev) => [...prev, historyRow])
    },
  }

  // The latest Lixil quote the RFQ desk recorded, and what THIS viewer may do to
  // the quote value because of it (src/lib/quoteValue.js — owners and managers
  // may type one; once a desk quote is on file only the owner may replace it).
  // ---- Page head (brand v2, screen 6): who, stage, value, owner, then the
  // actions. Spans both columns at desktop width; on a phone it is the top of
  // every tab. ----
  const headValue = isWon && lead.order_value ? Number(lead.order_value) : dealValue
  const headValueLabel = isWon && lead.order_value ? 'Order value' : 'Deal value'
  const headValueSub = (
    isWon
      ? [wonAt ? `won ${shortDate(wonAt)}` : 'won', lead.order_value && lead.quote_value ? `quoted ${formatCurrencyCompact(lead.quote_value)}` : null]
      : [
          lead.quote_sent ? 'quoted' : lead.quote_value ? 'quote not sent' : null,
          closeSlipped ? 'close date passed' : lead.estimated_close_date ? `close ${shortDate(lead.estimated_close_date)}` : null,
        ]
  )
    .filter(Boolean)
    .join(' · ')
  const headStageLabel = stageLabel(isOnHold ? 'on_hold' : stage)
  const headStageSub = isWon || isLost ? shortDate(stageEnteredAt(stage)) ?? '' : isOnHold ? 'paused' : `${currentIdx + 1} of ${displayStages.length}`
  // Status is only worth a tag when it isn't the ordinary "open" state.
  const showStatusPill = statusLabel !== 'Open lead'
  const waHref = whatsappHref(party?.mobile)
  // Which phone tabs exist. Details holds the rail (people) and the detail
  // sections — a viewer who gets neither (a read-only colleague) has no tab.
  const hasDetailsTab = canEdit || isMyHandedOffLead || limitedViewer
  const tabs = [
    ...(order ? [['after', 'After the win']] : []),
    ['overview', 'Overview'],
    ['quote', 'Quote'],
    ['activity', limitedViewer ? 'History' : 'Activity'],
    ...(hasDetailsTab ? [['details', 'Details']] : []),
  ]

  const valueBlock = (
    <div className="vip-l2-value">
      <span className="vip-l2-k">{headValueLabel}</span>
      <span className="vip-l2-value-n">{headValue > 0 ? formatCurrencyCompact(headValue) : '—'}</span>
      {headValueSub && <span className="vip-l2-k">{headValueSub}</span>}
    </div>
  )
  const leadLabel = leadLabels.get(lead.id) ?? null
  const tags = (
    <>
      {leadLabel && <span className="vip-l2-tag" title="Tells this lead apart from this client's other leads">{leadLabel}</span>}
      <BdmChip bdmEmployeeId={lead.bdm_employee_id} />
      {isWonImportLead(lead) && (
        <span className="vip-role-tag" title="Booked order keyed in from the owner's order sheet">Imported won lead</span>
      )}
      {showStatusPill && (
        <span className="vip-pill" style={{ background: statusStyle.bg, color: statusStyle.fg }}>{statusLabel}</span>
      )}
    </>
  )

  // Phone action row (replaces the old sticky bar and its ⇄ button). Each
  // button shows only for a viewer allowed to use it — the same flags the old
  // bar read: Call and WhatsApp for everyone but the RFQ desk, Log for
  // canLogActivityHere, More (the quick-actions sheet: change stage, set
  // follow-up, reassign, delete — each still filtered by role inside it) for
  // canQuickAct. The desk gets no row at all.
  const phoneActions = !isDeskViewer && (
    <div className="vip-l2-actrow vip-only-mobile">
      {party?.mobile ? (
        <a className="vip-btn vip-btn-secondary" href={`tel:${party.mobile}`}>
          <PhoneIcon />
          Call
        </a>
      ) : (
        <button type="button" className="vip-btn vip-btn-secondary" disabled>
          <PhoneIcon />
          Call
        </button>
      )}
      {waHref ? (
        <a className="vip-btn vip-btn-secondary" href={waHref} target="_blank" rel="noopener noreferrer">
          <ChatIcon />
          WhatsApp
        </a>
      ) : (
        <button type="button" className="vip-btn vip-btn-secondary" disabled>
          <ChatIcon />
          WhatsApp
        </button>
      )}
      {canLogActivityHere && (
        <Link className="vip-btn" to={`/activity?lead=${id}`}>
          <LogIcon />
          Log
        </Link>
      )}
      {canQuickAct && (
        <button
          type="button"
          className="vip-btn vip-btn-secondary"
          onClick={() => setQuickActionsSheetOpen(true)}
          disabled={editsLocked}
        >
          <MoreIcon />
          More
        </button>
      )}
    </div>
  )

  const pageHead = (
    <>
      {/* Desktop: avatar, name, tags, and the value on the right. */}
      <div className="vip-l2-band vip-only-desktop">
        <div className="vip-l2-avatar">{getInitials(leadTitle)}</div>
        <div className="vip-l2-who">
          <h2 className="vip-l2-name">{leadTitle}</h2>
          {leadSubtitle && <span className="vip-l2-sub">{leadSubtitle}</span>}
          <div className="vip-l2-tags">
            <span className="vip-l2-tag">{headStageLabel}</span>
            {tags}
            {healthLabel && (
              <span className="vip-pill" style={{ background: healthStyle.bg, color: healthStyle.fg }}>{healthLabel}</span>
            )}
          </div>
        </div>
        {valueBlock}
      </div>

      {/* Phone: name, then one strip with stage, value and owner. */}
      <div className="vip-l2-phead vip-only-mobile">
        <div className="vip-l2-phead-who">
          <div className="vip-l2-avatar">{getInitials(leadTitle)}</div>
          <div className="vip-l2-who">
            <h2 className="vip-l2-name">{leadTitle}</h2>
            {leadSubtitle && <span className="vip-l2-sub">{leadSubtitle}</span>}
          </div>
        </div>
        {(showStatusPill || leadLabel || lead.bdm_employee_id != null || isWonImportLead(lead)) && <div className="vip-l2-tags">{tags}</div>}
        <div className="vip-l2-facts">
          <div className="vip-l2-fact">
            <span className="vip-l2-k">Stage</span>
            <span className="vip-l2-fact-v">{headStageLabel}</span>
            {headStageSub && <span className="vip-l2-k">{headStageSub}</span>}
          </div>
          <div className="vip-l2-fact">
            <span className="vip-l2-k">{headValueLabel === 'Order value' ? 'Order' : 'Value'}</span>
            <span className="vip-l2-fact-v">{headValue > 0 ? formatCurrencyCompact(headValue) : '—'}</span>
            {headValueSub && <span className="vip-l2-k">{headValueSub.split(' · ').pop()}</span>}
          </div>
          <div className="vip-l2-fact">
            <span className="vip-l2-k">Owner</span>
            <span className="vip-l2-fact-v">{lead.employees?.name?.split(' ')[0] ?? (isPoolLead(lead) ? 'Not assigned' : '—')}</span>
            {lead.owner_employee_id && ownerSince && <span className="vip-l2-k">since {shortDate(ownerSince)}</span>}
          </div>
        </div>
      </div>

      {/* The owner corrects a won lead's order value here — it used to sit
          on the Deal value tile, which now lives in this header. */}
      {isOwner && isWon && (
        <div className="vip-l2-ordervalue">
          <OrderValueEdit lead={lead} disabled={editsLocked} onSaved={(row) => handleStageChanged(row, null)} />
        </div>
      )}

      {/* Desktop: Log activity and Call client, then the quick actions
          (change stage, set follow-up, reassign, delete) in the same row; an
          opened quick action's panel drops below. No WhatsApp here (owner's
          ruling, 2026-12-05 — phone only). */}
      {(canLogActivityHere || showCallClient || canQuickAct) && (
        <fieldset
          className={canEdit ? 'vip-lock vip-l2-actions vip-l2-actions-noreassign vip-only-desktop' : 'vip-lock vip-l2-actions vip-only-desktop'}
          disabled={editsLocked}
        >
          {canLogActivityHere && (
            <Link className="vip-btn vip-btn-sm" to={`/activity?lead=${id}`}>
              <LogIcon />
              Log activity
            </Link>
          )}
          {showCallClient &&
            (party?.mobile ? (
              <a className="vip-btn vip-btn-secondary vip-btn-sm" href={`tel:${party.mobile}`}>
                <PhoneIcon />
                Call client
              </a>
            ) : (
              <button type="button" className="vip-btn vip-btn-secondary vip-btn-sm" disabled>
                <PhoneIcon />
                Call client
              </button>
            ))}
          {canQuickAct && <LeadQuickActions key={seed.version} {...quickActionsProps} openRequest={quickRequest} onOpenRequestHandled={clearQuickRequest} />}
        </fieldset>
      )}

      {phoneActions}

      {/* Phone tabs, pinned under the app header while the page scrolls. */}
      <div
        className={order ? 'vip-l2-tabs vip-l2-tabs-after vip-only-mobile' : 'vip-l2-tabs vip-only-mobile'}
        role="tablist"
        aria-label="Lead sections"
      >
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'vip-l2-tabbtn vip-l2-tabbtn-on' : 'vip-l2-tabbtn'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  )

  const mainContent = (
    <div className="vip-stack">
      {/* Post-sales (P25, P26): a won lead's journey sits first. Nothing
          renders for a lead with no order (won before the switch, Seaform). */}
      {order && (
        <fieldset className="vip-lock" disabled={editsLocked || orderQuery.isFetching} data-l2tab="after">
          <LeadOrderCard
            key={order.id}
            order={order}
            viewer={employee}
            ownerName={lead.employees?.name}
            engineers={siteEngineers}
            onSiteStage={handleSiteStage}
          />
        </fieldset>
      )}

      {/* A won lead has no Deal progress: the stage bar, probability, close date
          and last touch are about winning it. The header says when it was won
          (owner, 2026-12-21). */}
      {!isWon && (
      <div className="vip-card" data-l2tab="overview">
        <div className="vip-card-head">
          <h2 className="vip-card-title">Deal progress</h2>
          <span className="vip-card-note">
            {isOnHold
                ? `on hold · resumes ${shortDate(holdReview?.due_date) ?? 'no date set'}`
                : `stage ${currentIdx + 1} of ${displayStages.length}${daysInPipeline != null ? ` · ${daysInPipeline}d in pipeline` : ''}`}
          </span>
        </div>
        {isOnHold && holdReason && (
          <p className="vip-empty vip-flush">
            On hold — {holdReason}
          </p>
        )}
        {isLost && lossReason && (
          <p className="vip-empty vip-flush">
            Lost — {lossReasonLabel(lossReason.reason)}
            {lossReason.competitor_name ? ` (to ${lossReason.competitor_name})` : ''}
          </p>
        )}
        {/* Every stage named under its segment on desktop (0A); a phone names
            only the current one, on one line under the track (P1). */}
        <div className="vip-stepper vip-l2-stepper">
          {stageSteps.map((s) => (
            <div
              key={s.stage}
              className={s.isCurrent ? 'vip-stepper-col vip-stepper-col-current' : 'vip-stepper-col'}
              title={`${s.label} — ${s.meta}`}
            >
              <div className="vip-stepper-bar" style={{ background: s.bar }} />
              <span className="vip-stepper-label vip-only-desktop">{s.label}</span>
            </div>
          ))}
        </div>
        {currentStep && (
          <p className="vip-l2-stepnow vip-only-mobile">
            <b>{currentStep.label}</b>
            {currentStep.meta && currentStep.meta !== 'not yet' ? ` · since ${currentStep.meta}` : ''}
          </p>
        )}
        <div className="vip-dd-stats vip-l2-stats">
          {dealStats.map((d) => (
            <div key={d.label} className="vip-dd-stat">
              <span className="vip-dd-stat-label">{d.label}</span>
              <span className="vip-dd-stat-value" style={{ color: d.color }}>{d.value}</span>
              <span className="vip-dd-stat-sub">{d.sub}</span>
            </div>
          ))}
        </div>
      </div>
      )}

      {/* RFQ-DESK.md Step 3 — the owner's placement: main column, under Deal
          progress. Renders nothing (and the :empty fieldset with it) on a
          lead with no desk RFQ. Its actions — withdraw, mark sent, and (Step
          4) the technical check's approve / send back for canReviewRfqs —
          wait with every other write while a remembered copy refreshes
          (editsLocked). "Mark quote sent"
          is for whoever may edit the lead's quote details (canEdit — never
          the desk, never a manager on a team lead, whom
          enforce_manager_lock() would refuse anyway). */}
      <fieldset className="vip-lock" disabled={editsLocked} data-l2tab="quote">
        <LeadRfqCard
          rfqs={rfqs}
          lead={lead}
          viewer={employee}
          canMarkQuoteSent={canEdit}
          onRfqUpdated={(updated) => setRfqs((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))}
          onLeadUpdated={(updated) => {
            setLead((prev) => ({ ...prev, ...updated }))
            setSalesFormBump((n) => n + 1)
          }}
          onRfqDecided={handleRfqDecided}
          onRfqRenumbered={(updated) => {
            setRfqs((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
            // The RFQ Raised entry takes the same kind in the database; match it
            // here so the history and Sales progress's RFQ dates agree at once.
            if (updated.kind === 'price_revision') return
            setActivities((prev) => prev.map((a) => (a.id === updated.activity_id ? { ...a, rfq_kind: updated.kind } : a)))
          }}
          onRfqCreated={(created) => setRfqs((prev) => [created, ...prev])}
          onRfqsStale={() =>
            fetchRfqsForLead(lead.id).then(({ data, error }) => {
              if (!error && currentIdRef.current === String(lead.id)) setRfqs(data ?? [])
            })
          }
        />
      </fieldset>

      <div className={productsInRail ? 'vip-only-mobile' : undefined} data-l2tab="quote">
        {productsCard('rows')}
      </div>

      <fieldset className="vip-lock" disabled={editsLocked} data-l2tab="overview">
        <LeadFollowUpsCard
          followUps={leadFollowUps}
          viewer={employee}
          canLogHere={canLogActivityHere}
          onChanged={handleFollowUpSaved}
          onAdd={canQuickAct ? () => requestQuick('followup') : null}
        />
      </fieldset>

      {/* Desktop: Remarks (with its box) and the Timeline as two cards, as in
          the owner's 0A drawing. Not Remarks for the RFQ desk: their RLS
          can't read remarks, so the card would say "No remarks yet." about
          remarks that exist. */}
      {!limitedViewer && (
        <fieldset className="vip-lock vip-only-desktop" disabled={editsLocked}>
          <LeadRemarks remarks={remarks} canAdd={canAddRemark} onAdd={addRemark} />
        </fieldset>
      )}
      <div className="vip-only-desktop">
        <LeadActivityTimeline
          leadId={id}
          activities={activities}
          stageHistory={stageHistory}
          ownerHistory={ownerHistory}
          stageOnly={limitedViewer}
        />
      </div>

      {/* Phone Overview: the newest two entries, and a link to the Activity
          tab, which holds remarks and the timeline as one feed (P1). */}
      <div className="vip-only-mobile" data-l2tab="overview">
        <LeadActivityTimeline
          leadId={id}
          activities={activities}
          stageHistory={stageHistory}
          ownerHistory={ownerHistory}
          remarks={remarks}
          stageOnly={limitedViewer}
          variant="latest"
          onShowAll={() => setTab('activity')}
        />
      </div>
      <fieldset className="vip-lock vip-only-mobile" disabled={editsLocked} data-l2tab="activity">
        <LeadActivityTimeline
          leadId={id}
          activities={activities}
          stageHistory={stageHistory}
          ownerHistory={ownerHistory}
          remarks={remarks}
          stageOnly={limitedViewer}
          variant="feed"
          canAddRemark={canAddRemark}
          onAddRemark={addRemark}
        />
      </fieldset>
    </div>
  )

  // The quick-actions sheet the phone's More button opens — every branch that
  // can show More renders it (a manager on a team lead used to get the ⇄
  // button with no sheet behind it: it only rendered in the editor branch).
  const quickSheet = canQuickAct && quickActionsSheetOpen && (
    <>
      <div className="vip-sheet-backdrop" onClick={() => setQuickActionsSheetOpen(false)} />
      <div className="vip-sheet" role="dialog" aria-modal="true" aria-label="More actions">
        <div className="vip-sheet-handle" />
        <p className="vip-l2-sheet-title">More for {leadTitle}</p>
        <fieldset className="vip-lock" disabled={editsLocked}>
          <LeadQuickActions key={seed.version} {...quickActionsProps} openRequest={quickRequest} onOpenRequestHandled={clearQuickRequest} />
        </fieldset>
      </div>
    </>
  )

  // A BDM's lead after the owner assigned it (owner's ruling, BDM.md Step 4):
  // view only, but WITH the rail — who has it now, "Sourced by you via
  // Architect …", the handover date — which the generic read-only page below
  // leaves out. No quick actions (canQuickAct is false) and no Log activity.
  if (isMyHandedOffLead) {
    return (
      <div className="vip-l2 vip-wide" data-tab={tab}>
        <p className="vip-handoff-note">
          You brought this lead in — it's now with {lead.employees?.name ?? 'a sales executive'}. You can follow it
          here and add remarks, but not change it.
        </p>
        {pageHead}
        <div className="vip-cols vip-l2-cols">
          {mainContent}
          <div className="vip-stack" data-l2tab="details">
            {rail}
          </div>
        </div>
      </div>
    )
  }

  // A BDM's won deal opened by the coordinator who handles its order (P27):
  // the full read-only page, with "After the win" as the one thing to work.
  if (orderViewOnly) {
    return (
      <div className="vip-l2 vip-wide" data-tab={tab}>
        <p className="vip-handoff-note">
          This is {lead.employees?.name ? `${lead.employees.name}'s` : 'a business development manager\'s'} deal. You
          handle its order under “After the win”; the lead itself you can only view.
        </p>
        {pageHead}
        <div className="vip-cols vip-l2-cols">
          {mainContent}
          <div className="vip-stack" data-l2tab="details">
            {rail}
          </div>
        </div>
      </div>
    )
  }

  // The RFQ desk (RFQ-DESK.md Step 2, owner's ruling 2026-10-06): the full
  // read-only page — main column plus the rail (who owns it, client, contact,
  // site), the same shape as a BDM's handed-off lead above. No mobile action
  // bar at all: with no Log activity, no Call client and no quick actions it
  // would be an empty sticky footer, so no sticky-footer padding either.
  // Step 4 adds the RFQ history panel.
  if (isDeskViewer) {
    return (
      <div className="vip-l2 vip-wide" data-tab={tab}>
        <p className="vip-handoff-note">
          This lead belongs to {lead.employees?.name ?? 'a sales executive'}. You can view it here but not change it.
        </p>
        {pageHead}
        <div className="vip-cols vip-l2-cols">
          {mainContent}
          <div className="vip-stack" data-l2tab="details">
            {rail}
          </div>
        </div>
      </div>
    )
  }


  if (!canEdit) {
    return (
      <div className="vip-l2 vip-narrow" data-tab={tab}>
        {pageHead}
        <div className="vip-stack">
          {alsoWithRow && (
            <div className="vip-card vip-l2-people" data-l2tab="overview">
              {alsoWithRow}
            </div>
          )}
          {mainContent}
          {/* A manager sets the quote value on a team lead here — the Sales
              progress card where an owner types it is a rep's, and they never
              get it (see QuoteValueCard). Same lock as every other write on
              this page while a remembered copy is refreshing. */}
          {isTeamLeadForManager && quoteCtl.mode !== 'none' && (
            <fieldset className="vip-lock" disabled={editsLocked} data-l2tab="quote">
              <QuoteValueCard
                key={`quote-${seed.version}`}
                lead={lead}
                deskQuote={deskQuote}
                control={quoteCtl}
                onSaved={(updated) => setLead((prev) => ({ ...prev, ...updated }))}
              />
            </fieldset>
          )}
          {/* Two different read-only states share this branch, and telling
              them apart matters: a plain rep looking at a colleague's lead
              really can change nothing, but a MANAGER looking at one of
              their own team's leads has just been shown a full quick-actions
              panel by mainContent. Giving them the "only they or an owner can
              make changes" line would flatly contradict the controls sitting
              directly above it. */}
          {isTeamLeadForManager ? (
            <p className="vip-empty">
              This lead belongs to {lead.employees?.name ?? 'one of your sales executives'}, who reports to you — you
              can change its stage, set follow-ups, log your own activity and reassign it above
              {quoteCtl.mode === 'edit' ? ', and set its quote value above' : ''}. Its client and site details stay
              theirs to edit.
            </p>
          ) : (
            <p className="vip-empty">
              This lead belongs to {lead.employees?.name ?? 'another sales exec'} — you can view the summary above, but
              only they or an owner can make changes to it.
            </p>
          )}
        </div>
        {quickSheet}
      </div>
    )
  }

  // The lead's RFQ standing, off the same activities already fetched for the
  // timeline — no separate query. See summariseRfqHistory for the rules. The
  // desk rows (already loaded for the RFQ card) tell it which fresh RFQs the
  // technical check sent back, so the Fresh date is the corrected one's.
  const rfqSummary = summariseRfqHistory(activities, lead, rfqs)

  const salesProgressEditor = (
    <SalesProgressSection
      key={`sales-${seed.version}-${salesFormBump}`}
      lead={lead}
      products={products}
      rfq={rfqSummary}
      deskQuote={deskQuote}
      quoteControl={quoteCtl}
      onSaved={(updated) => setLead((prev) => ({ ...prev, ...updated }))}
    />
  )
  // A lead created before "every lead creates a sites row" (2026-08-17) can
  // have NO site at all, and nothing else in this app can create one after
  // intake — SiteDetailsSection/AdditionalContactsSection only ever UPDATE an
  // existing row. Without this, such a lead could never get a site stage,
  // locality, area or site contact for the rest of its life (5 leads were in
  // exactly that state when this was added; the owner hit it on lead #197).
  //
  // discovered_by is the LEAD'S OWNER, not whoever clicks: it's their site,
  // and it's also what makes the write legal for all three editing roles —
  // Postgres applies the SELECT policy to INSERT ... RETURNING, and sites'
  // team_scoped_select is wide for owner/coordinator but falls back to
  // `discovered_by = current_employee_id()` for a sales exec, who reaches
  // this only on their own lead. The row is created deliberately EMPTY —
  // nothing here guesses a stage for a site nobody has visited.
  // Point this lead at a client, which is the fix for a lead captured with no
  // client name at all (reported 2026-09-12) — before this there was no path to
  // one anywhere in the app, and there still isn't a second one.
  //
  // The client TAKES OVER leads.party_id rather than getting a column of its
  // own, because party_id already means "the most identifying person on this
  // lead": LeadQuickCapture sets it to the client if there is one, else the
  // referrer, else the other party. Promoting into it is therefore what makes
  // src/lib/leadName.js's priority resolve correctly on every screen at once,
  // with no migration and no display query embedding a second party.
  //
  // It is LOSSLESS. Whatever party_id previously fell back to was also written
  // to its own specific column at capture (other_party_id or
  // referred_by_party_id), so the outgoing party keeps its real relationship to
  // the lead. The exception is a legacy-imported lead, whose party_id was set
  // directly with no other_party_id alongside it — so an outgoing party that is
  // recorded nowhere else is parked in other_party_id, that column's documented
  // job (traceability, not reporting). Never over an occupied one: a real
  // "other" party outranks a displaced fallback.
  //
  // A displaced CLIENT is deliberately NOT parked, which is the difference
  // between the two things this one control does. Promoting a client over an
  // architect is a PROMOTION and the architect is still genuinely attached to
  // the lead; replacing one client with another is a CORRECTION, and filing the
  // wrong name away as an "other party on this lead" would leave a permanent
  // contact nobody meant to record. Caught by testing the replace path rather
  // than the add path — the add path alone looks identical either way.
  async function handleSetClient(picked) {
    // deferCreate means the picker hands back a local draft for a typed-in
    // name, so nothing was written to parties until this moment — the rep can
    // abandon the card without leaving a permanent row behind.
    const { data: client, error: createError } = await materializePartyDraft(
      picked,
      lead.owner_employee_id ?? employee?.id ?? null
    )
    if (createError) return { error: errorMessage(createError) }

    const outgoing = party
    const displaced =
      outgoing &&
      outgoing.party_type !== 'client' &&
      outgoing.id !== client.id &&
      outgoing.id !== lead.other_party_id &&
      outgoing.id !== lead.referred_by_party_id &&
      lead.other_party_id == null

    const patch = { party_id: client.id }
    if (displaced) patch.other_party_id = outgoing.id

    const { data: updated, error: linkError } = await supabase
      .from('leads')
      .update(patch)
      .eq('id', lead.id)
      .select('id, party_id, other_party_id')
      .single()

    if (linkError) return { error: errorMessage(linkError) }

    // Merge, never replace — lead.employees is not in that select and a plain
    // replace would drop it, the same rule every other save on this page follows.
    setLead((prev) => ({ ...prev, ...updated }))
    setParty(client)
    return {}
  }

  async function handleAddSite() {
    setAddingSite(true)
    setAddSiteError(null)

    const { data: newSite, error: siteError } = await supabase
      .from('sites')
      .insert({
        discovered_by: lead.owner_employee_id ?? employee?.id ?? null,
        discovered_via: lead.source_type ?? null,
      })
      .select()
      .single()

    if (siteError) {
      setAddingSite(false)
      setAddSiteError(errorMessage(siteError))
      return
    }

    // Not wrapped in a transaction, same as LeadQuickCapture's site+lead
    // inserts — so surface the orphaned site's id rather than swallowing it.
    const { error: linkError } = await supabase
      .from('leads')
      .update({ site_id: newSite.id })
      .eq('id', lead.id)
      .select()
      .single()

    setAddingSite(false)

    if (linkError) {
      setAddSiteError(
        `Site #${newSite.id} was created but couldn't be linked to this lead: ${errorMessage(linkError)}`
      )
      return
    }

    setLead((prev) => ({ ...prev, site_id: newSite.id }))
    setSite(newSite)
  }

  const siteDetailsEditor = site ? (
    <SiteDetailsSection key={`site-${seed.version}-${siteFormBump}`} site={site} areas={areas} onSaved={setSite} />
  ) : (
    <div className="vip-card">
      <h2 className="vip-card-title">Site details</h2>
      <p className="vip-empty">
        No site is linked to this lead, so there is nothing to record a site stage against yet.
      </p>
      {addSiteError && (
        <p className="vip-error" role="alert">
          {addSiteError}
        </p>
      )}
      <button
        type="button"
        className="vip-btn vip-btn-secondary vip-btn-sm"
        onClick={handleAddSite}
        disabled={addingSite}
      >
        {addingSite ? 'Adding…' : '+ Add site details'}
      </button>
    </div>
  )
  // Deliberately NOT gated on `party` — a lead with no client is exactly the
  // case that needs reaching. Keyed on the party's id so swapping the client
  // re-seeds the card's own name/mobile/city inputs, which are useState seeds.
  const clientDetailsEditor = (
    <ClientDetailsSection
      key={`client-${seed.version}-${party?.id ?? 'none'}`}
      party={party}
      canEdit={canEdit}
      onSaved={setParty}
      onSetClient={handleSetClient}
    />
  )
  const contactsEditor = site && (
    <AdditionalContactsSection
      key={`contacts-${seed.version}`}
      site={site}
      siteContacts={siteContacts}
      onContactAdded={(contact) => setSiteContacts((prev) => [...prev, contact])}
    />
  )
  // (quickActionsProps is declared once, above mainContent — both mounts
  // spread the same object. Don't rebuild it here.)

  return (
    <div className="vip-l2 vip-wide" data-tab={tab}>
      {pageHead}
      <div className="vip-cols vip-l2-cols">
        {mainContent}
        <div className="vip-stack" data-l2tab="details">
          {rail}

          {/* The four sections as summaries with Edit, at every width
              (owner's choice, 2026-12-04). Edit opens the section's form in
              the drill-down panel: a side panel at desktop width, full
              screen on a phone. */}
          <div className="vip-card vip-l2-details">
            <div className="vip-card-head">
              <h2 className="vip-card-title">Details</h2>
            </div>
            <fieldset className="vip-lock" disabled={editsLocked}>
              {detailSections.map((s) => (
                <button key={s.key} type="button" className="vip-detail-row" onClick={() => setOpenSection(s.key)}>
                  <span className="vip-l2-detail-text">
                    <span className="vip-detail-row-title">{s.title}</span>
                    <span className="vip-detail-row-summary">{s.summary}</span>
                  </span>
                  <span className="vip-l2-edit">Edit</span>
                </button>
              ))}
            </fieldset>
          </div>
        </div>
      </div>

      {openSection && (
        <>
          <div className="vip-dd-backdrop" onClick={() => setOpenSection(null)} />
          <div className="vip-dd-panel" role="dialog" aria-modal="true" aria-labelledby="vip-lead-section-title">
            <div className="vip-dd-head">
              <div className="vip-dd-head-text">
                <h2 className="vip-dd-title" id="vip-lead-section-title">{SECTION_TITLES[openSection]}</h2>
              </div>
              <button type="button" className="vip-dd-close" onClick={() => setOpenSection(null)} aria-label="Close">
                ✕
              </button>
            </div>
            <fieldset className="vip-lock" disabled={editsLocked}>
              {openSection === 'sales' && salesProgressEditor}
              {openSection === 'site' && siteDetailsEditor}
              {openSection === 'client' && clientDetailsEditor}
              {openSection === 'contacts' && contactsEditor}
            </fieldset>
          </div>
        </>
      )}

      {quickSheet}
    </div>
  )
}

export default LeadDetail
