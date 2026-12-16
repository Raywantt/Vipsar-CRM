import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import PartySearchOrCreate from '../components/PartySearchOrCreate'
import EmployeeSearchSelect from '../components/EmployeeSearchSelect'
import { fetchMyTeamExecs } from '../lib/employeeQueries'
import { materializePartyDraft, setPartyFirm, linkPartiesAsSiteContacts } from '../lib/partyQueries'
import { createRemark } from '../lib/leadRemarksQueries'
import { requestAssignmentPush } from '../lib/notificationQueries'
import { TERRITORY_OPTIONS, territoryLabel } from '../lib/territoryOptions'
import { SITE_STAGE_OPTIONS } from '../lib/siteStageOptions'
import { SOURCE_TYPE_OPTIONS, SOURCE_TYPE_LABELS } from '../lib/sourceTypeOptions'
import { partyTypeLabel } from '../lib/partyTypeOptions'
import { errorMessage } from '../lib/errorMessage'
import { isBdm } from '../lib/roles'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { feedTime } from '../components/LeadFeedRow'
import { LaIcon } from '../components/LogActivityIcons'
import { CONFIG } from '../lib/businessConfig'

// Which party types the "Other's name" field offers. 'firm' (shown as
// "architect firm") is scanning-only for now, at the owner's direction — the
// referral case is theirs to look at later, so don't widen this without asking.
//
// On an architect referral 'architect' comes out of the list: the architect is
// the referrer, captured by the "Referral from" field above it, so offering the
// type here again is just a second place to record the same person — and one
// that wouldn't reach referred_by_party_id.
const OTHER_PARTY_TYPES = ['architect', 'builder', 'pmc', 'other']
const OTHER_PARTY_TYPES_SCANNING = ['architect', 'firm', 'builder', 'pmc', 'other']
const OTHER_PARTY_TYPES_ARCH_REFERRAL = ['builder', 'pmc', 'other']

// Who a general referral can come from. Deliberately excludes 'architect' —
// that's what the Architect referral source is for, and allowing it here would
// let the same thing be logged two ways, blurring the split the whole source
// exists to make. On an architect referral the picker is locked to 'architect'
// (a single-value list hides the Type dropdown entirely).
const REFERRER_TYPES = ['client', 'builder', 'pmc', 'other']
const REFERRER_TYPES_ARCHITECT = ['architect']

// Which sources a rep can pick at capture. Currently that's all of them:
// showroom_walkin used to be excluded here (it existed in older data but
// nothing wrote it) and came back as "Walk-in" at the owner's request. The
// filter is kept rather than reading SOURCE_TYPE_OPTIONS directly, because it
// stays the one seam a future capture-only exclusion goes through — the
// canonical list has to serve the dashboard, which needs every value.
const CAPTURE_SOURCES = CONFIG.sources
const SOURCE_OPTIONS = SOURCE_TYPE_OPTIONS.filter((o) => CAPTURE_SOURCES.includes(o.value))

function LeadQuickCapture({ embedded = false }) {
  useBrandV2Page()
  const { employee } = useAuth()
  const isCoordinator = employee?.role === 'sales_coordinator'
  // A business development manager's lead (BDM.md §3 Leads) is this same
  // form — every source, every field — plus three things: Joinery received?
  // (required yes/no), a capture remark, and a choice of who works it, made by
  // which of two save buttons they press. The database does the rest: it
  // tags the lead to the BDM and starts a joinery lead at Joinery follow-up
  // (Schema/migration_bdm_role.sql STEP 5).
  const isBdmUser = isBdm(employee?.role)
  // null = not answered yet. Required, and deliberately not defaulted to No
  // (owner's ruling): joineries received is one of the BDM's targets, so a
  // forgotten "Yes" would silently cost them credit.
  const [joineryReceived, setJoineryReceived] = useState(null)
  const [bdmRemark, setBdmRemark] = useState('')

  const [sourceType, setSourceType] = useState(null)
  const [officeTerritory, setOfficeTerritory] = useState(null)
  const [clientParty, setClientParty] = useState(null)
  // What a rep sees in front of them at Scanning/Walk-in is the SITE's
  // address, not the client's mailing address — it lands on the site being
  // created below (sites.locality), not on the party. This used to write
  // parties.address as a separate field from Site Details' own
  // locality/house_no, which meant the same real-world fact was captured
  // twice and never stayed in sync. There's one field now.
  const [siteAddress, setSiteAddress] = useState('')
  const [siteNickname, setSiteNickname] = useState('')
  const [siteStage, setSiteStage] = useState('')
  const [referralFrom, setReferralFrom] = useState(null)
  // Which TYPE of referrer "Referral from" is currently asking for — one of
  // REFERRER_TYPES ('client'/'builder'/'pmc'/'other') or the synthetic
  // 'employee' value. Asked FIRST, via a plain <select> right under the
  // field's own label, before any name is typed — general referral only;
  // architect referral has no employee case (its referrer is by definition
  // an outside architect) and no real choice to make (always 'architect'),
  // so this state is simply never read there. Two earlier designs were
  // built and reverted the same day before landing on this one — see
  // CLAUDE.md's Referral-from history if this shape ever looks worth
  // "simplifying" again.
  const [referrerType, setReferrerType] = useState(REFERRER_TYPES[0])
  // A real 'firm' party, not a typed name — see setPartyFirm/the firm link
  // migration. Serves both architect paths on this screen: the referrer on an
  // architect referral, and the "Other's name" party when it's an architect.
  const [firmParty, setFirmParty] = useState(null)
  const [otherParty, setOtherParty] = useState(null)
  // A coordinator owns no leads of their own — this picks who the lead is
  // actually for, and that exec's id is what gets written to
  // owner_employee_id (never the coordinator's). Deliberately not reset by
  // resetForm/"Capture another lead": a coordinator entering several leads
  // in a row is almost always doing it for the same exec who just called in.
  const [teamExecs, setTeamExecs] = useState([])
  const [teamExecsLoaded, setTeamExecsLoaded] = useState(!isCoordinator)
  const [forExec, setForExec] = useState(null)
  // Coordinator + Lixil only — see the field below. Written as this lead's
  // first lead_remarks row on save, not a leads column: remarks are a
  // general, ongoing feature (src/components/LeadRemarks.jsx), and this is
  // just the first entry in it.
  const [callNotes, setCallNotes] = useState('')

  const [submitting, setSubmitting] = useState(false)
  // Which save button is in flight — only a BDM has two ('self' / 'pool').
  const [submitMode, setSubmitMode] = useState(null)
  const [submitError, setSubmitError] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [createdLead, setCreatedLead] = useState(null)
  // When the lead was saved — the success card says "today, 4:30 pm".
  const [createdAt, setCreatedAt] = useState(null)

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

  // Whose RECORDS the site and any new parties are — sites.discovered_by and
  // parties.created_by, which decide who may edit them later ("creator or
  // owner" RLS). The picked exec for a coordinator (entry on behalf); the
  // person filling the form in for everyone else.
  //
  // Kept apart from the lead's OWNER, which it used to share one variable
  // with: a BDM's "Send to owner" lead has no owner at all, and writing that
  // NULL into discovered_by/created_by would leave the BDM unable to read back
  // the very rows they just inserted (INSERT … RETURNING obeys SELECT RLS).
  // When the owner assigns the lead, the database hands the client and site
  // to the exec (migration_bdm_role.sql STEP 8).
  const creatorEmployeeId = isCoordinator ? forExec?.id ?? null : employee?.id ?? null

  // The architect-firm options, the site address box, the site nickname and
  // the site stage dropdown are all scanning-only. Site nickname earns its
  // place there and nowhere else: a rep who just walked past a site can
  // describe it ("in front of the Verka factory"), while a Lixil or referral
  // lead arrives as a person on the phone with no site seen yet.
  const isScanning = sourceType === 'scanning'
  // Gates the "Call notes" field below and whether a remark + notification
  // get written on save. Coordinator-only because only the coordinator's
  // "Who is this for?" flow produces an owner who wasn't the one on the
  // call — an exec logging their own Lixil lead has no handoff to make.
  const isLixilHandoff = isCoordinator && sourceType === CONFIG.handoffSource
  const isArchReferral = sourceType === 'referral_architect'
  const isReferral = isArchReferral || sourceType === 'referral_other'
  // A walk-in is the narrowest source on this form: someone standing in the
  // showroom, so there is no site to describe, nobody who referred them and no
  // third party involved. It asks for the client and their address, and every
  // other field is hidden — hence the required client name below (with no
  // site nickname, referrer or other party offered, it's the only thing that
  // can satisfy the lead_needs_an_anchor CHECK).
  const isWalkIn = sourceType === 'showroom_walkin'
  // Offered on every source, every role (the owner's ruling 2026-09-16,
  // reversing the earlier scanning/walk-in-only restriction — a rep or BDM
  // taking a Lixil or referral call may already know the address even
  // without having seen the site). It's the site's address, not the
  // client's, which is why it's written straight into the sites.insert()
  // below rather than onto the party — every lead gets a site row
  // regardless of source, so there's always somewhere for it to land.
  const asksAddress = true

  // Resolved here rather than at submit time so the same value gates the Save
  // button and gets written — a required field whose emptiness is computed
  // twice is a field that eventually disagrees with its own button. Gated on
  // the source so a value picked and then abandoned by switching source can't
  // be written by a lead that never showed the field.
  //
  // There is deliberately NO "Other…" branch here (removed 2026-09-09, the
  // owner's ruling: it "only brings ambiguity"). This screen can now only
  // ever write one of SITE_STAGE_OPTIONS or null. Site details and Site Visit
  // still carry their own Other… hatches, so `sites.site_stage` is not closed
  // app-wide — see the site-stage sources note in CLAUDE.md before assuming
  // an off-list value is impossible.
  const resolvedSiteStage = !isScanning ? null : siteStage || null

  const resolvedReferralFrom = isReferral ? referralFrom : null

  // Whichever party on this form is an individual architect — the referrer on
  // an architect referral, or "Other's name" anywhere else. At most one can be
  // at a time: the two fields never both offer the 'architect' type (an
  // architect referral drops it from Other's name, and no other source offers
  // it on the referrer), so one firm field serves both paths. A 'firm' party
  // is excluded on purpose — it already IS the firm.
  const architectParty = [resolvedReferralFrom, otherParty].find((p) => p?.party_type === 'architect') ?? null

  const canSubmit =
    Boolean(sourceType) &&
    (!CONFIG.offices || Boolean(officeTerritory)) &&
    Boolean(clientParty || (isScanning && siteNickname.trim()) || resolvedReferralFrom || otherParty) &&
    (!isScanning || Boolean(resolvedSiteStage)) &&
    (!isReferral || Boolean(resolvedReferralFrom)) &&
    (!isWalkIn || Boolean(clientParty)) &&
    (!isCoordinator || Boolean(forExec)) &&
    (!isBdmUser || !CONFIG.joinery || joineryReceived !== null) &&
    !submitting

  // Changing the source clears the referrer rather than leaving it resolved-
  // away in state. Switching Referral → Architect referral swaps the picker's
  // typeOptions underneath a party that's already chosen, and the picked party
  // isn't re-validated against the new list the way PartySearchOrCreate's own
  // create-form type is — so a 'client' referrer could otherwise survive onto
  // an architect referral. The `key` on that picker remounts it to match.
  function selectSource(value) {
    setSourceType(value)
    setReferralFrom(null)
    setReferrerType(REFERRER_TYPES[0])
    setFirmParty(null)
    // "Other's name" is hidden entirely on a walk-in, so unlike every other
    // field on this form its input can unmount with a party still held here.
    // PartySearchOrCreate is uncontrolled (initialSelected is a seed, not a
    // value), so it would come back blank on remount while this state still
    // carried the old party — a lead writing an other_party_id the rep can't
    // see. Clearing on any source change is the cheap fix; the cost is that
    // switching between two sources that both show the field re-asks for it.
    setOtherParty(null)
  }

  // Switching the Type dropdown discards whatever was already picked, same
  // reasoning selectSource clears the referrer on a source change: an
  // already-selected party or employee isn't valid under a different type,
  // so leaving it behind would either mismatch the visible dropdown or,
  // worse, submit silently against the wrong kind.
  function selectReferrerType(value) {
    setReferrerType(value)
    setReferralFrom(null)
  }

  // The firm belongs to the architect, not the lead — so it follows whoever is
  // selected, pre-filled from their stored link. This is the "type a known
  // architect and their firm comes up on its own" behaviour. Keyed on the id
  // so re-picking the same architect doesn't wipe an edit in progress.
  useEffect(() => {
    setFirmParty(architectParty?.firm ?? null)
  }, [architectParty?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  function resetForm() {
    setSourceType(null)
    setOfficeTerritory(null)
    setClientParty(null)
    setSiteAddress('')
    setSiteNickname('')
    setSiteStage('')
    setReferralFrom(null)
    setReferrerType(REFERRER_TYPES[0])
    setFirmParty(null)
    setOtherParty(null)
    setCallNotes('')
    setJoineryReceived(null)
    setBdmRemark('')
    setSubmitError(null)
    setWarnings([])
    setCreatedLead(null)
    setCreatedAt(null)
  }

  // Enter in a text field submits the form. For everyone but a BDM that's the
  // one Save button. A BDM has two, and "whichever the browser picks as the
  // default" is not an answer to "who works this lead?" — so for them Enter
  // does nothing and only an explicit button press saves.
  function handleSubmit(event) {
    event.preventDefault()
    if (isBdmUser) return
    saveLead('self')
  }

  // mode: 'self' — the person saving owns the lead (a coordinator: the picked
  // exec). 'pool' — BDM only: no owner; it waits for the owner to assign it.
  async function saveLead(mode) {
    if (!canSubmit) return
    setSubmitError(null)
    setWarnings([])
    setSubmitMode(mode)
    setSubmitting(true)

    const toPool = isBdmUser && mode === 'pool'
    const ownerEmployeeId = toPool ? null : creatorEmployeeId

    // EVERY lead gets a site row, even when nothing about the site was asked.
    // This is load-bearing, not tidiness: SiteDetailsSection and
    // AdditionalContactsSection only ever UPDATE an existing row and are
    // rendered as `site && …`, and ActivityLog's Site Visit stage picker is
    // gated on `selectedLead.sites?.id` — nothing anywhere in the app can
    // create a site after capture. A lead saved without one could therefore
    // never get a stage, locality, area or site contact for the rest of its
    // life. Since site nickname is now scanning-only, that would be every
    // Lixil and referral lead.
    //
    // site_stage lives on sites and there is deliberately no leads.site_stage
    // to fall back on: Dashboard's "Leads by site stage" card, Site Visit's
    // stage update and Lead Detail's Site details all read and write this one
    // column, so a second copy on leads would fork one fact into two that
    // disagree. Both columns are nullable — an unnamed, unstaged site is an
    // honest empty record the rep fills in from Lead Detail after the first
    // visit, not a guess made at capture about a site nobody has seen.
    const { data: siteRow, error: siteError } = await supabase
      .from('sites')
      .insert({
        nickname: isScanning ? siteNickname.trim() || null : null,
        locality: asksAddress ? siteAddress.trim() || null : null,
        site_stage: resolvedSiteStage,
        discovered_via: sourceType,
        discovered_by: creatorEmployeeId,
      })
      .select('id')
      .single()

    if (siteError) {
      setSubmitError(`Couldn't save the site: ${errorMessage(siteError)}`)
      setSubmitting(false)
      return
    }
    const siteId = siteRow.id

    // Any party picked via search-or-create above may still be an unsaved
    // draft (PartySearchOrCreate's deferCreate mode) — materialized here,
    // right before it's actually needed, so a rep who fills this in and then
    // navigates away without hitting Save lead never leaves a real, permanent
    // party behind.
    const clientResult = await materializePartyDraft(clientParty, creatorEmployeeId)
    if (clientResult.error) {
      setSubmitError(`Couldn't save the client: ${errorMessage(clientResult.error)}`)
      setSubmitting(false)
      return
    }
    const resolvedClientParty = clientResult.data

    const referralResult = await materializePartyDraft(resolvedReferralFrom, creatorEmployeeId)
    if (referralResult.error) {
      setSubmitError(`Couldn't save the referrer: ${errorMessage(referralResult.error)}`)
      setSubmitting(false)
      return
    }
    const resolvedReferralParty = referralResult.data

    const otherResult = await materializePartyDraft(otherParty, creatorEmployeeId)
    if (otherResult.error) {
      setSubmitError(`Couldn't save the other party: ${errorMessage(otherResult.error)}`)
      setSubmitting(false)
      return
    }
    const resolvedOtherParty = otherResult.data

    // Re-derived off the now-materialized parties (see architectParty above)
    // so the firm link below, if any, points at a real id.
    const resolvedArchitectParty =
      [resolvedReferralParty, resolvedOtherParty].find((p) => p?.party_type === 'architect') ?? null

    const firmResult = await materializePartyDraft(firmParty, creatorEmployeeId)
    if (firmResult.error) {
      setSubmitError(`Couldn't save the firm: ${errorMessage(firmResult.error)}`)
      setSubmitting(false)
      return
    }
    const resolvedFirmParty = firmResult.data

    // A referrer picked as "Employee" (see PartySearchOrCreate's
    // employeeOption) isn't a party at all — it comes back _isEmployee-
    // shaped, never materialized (materializePartyDraft passes it through
    // untouched since it has no _isNewPartyDraft flag), and credits
    // referred_by_employee_id instead of referred_by_party_id. The two are
    // mutually exclusive on one lead, and an employee referrer must never
    // be treated as a party.id for the lead's own party_id either.
    const isEmployeeReferrer = resolvedReferralParty?._isEmployee === true

    const partyId =
      resolvedClientParty?.id ??
      (!isEmployeeReferrer ? resolvedReferralParty?.id : null) ??
      resolvedOtherParty?.id ??
      null
    // The referrer is the referrer on both referral sources, whether or not a
    // client is on the lead yet. This replaces the older rule that only linked
    // one when an architect-referral lead had BOTH a client and an "other"
    // party — that was a workaround for there being no field meaning "who
    // referred this", which is now exactly what this field means.
    const referredByPartyId = !isEmployeeReferrer ? (resolvedReferralParty?.id ?? null) : null
    const referredByEmployeeId = isEmployeeReferrer ? resolvedReferralParty.id : null

    const { data: lead, error: leadError } = await supabase
      .from('leads')
      .insert({
        site_id: siteId,
        party_id: partyId,
        owner_employee_id: ownerEmployeeId,
        source_type: sourceType,
        office_territory: officeTerritory,
        referred_by_party_id: referredByPartyId,
        referred_by_employee_id: referredByEmployeeId,
        other_party_id: resolvedOtherParty?.id ?? null,
        // BDM only. The stage is NOT sent: the database derives Joinery
        // follow-up from this flag, so the two can't disagree.
        ...(isBdmUser && CONFIG.joinery ? { joinery_received: joineryReceived } : {}),
      })
      .select(
        'id, source_type, office_territory, site_id, party_id, referred_by_party_id, referred_by_employee_id, other_party_id, owner_employee_id, current_stage'
      )
      .single()

    if (leadError) {
      setSubmitting(false)
      // The site always exists by this point, so it's always orphaned when the
      // lead fails — surfacing its id is the only trace of it the rep gets;
      // nothing auto-cleans it up (no transaction wraps the two inserts).
      setSubmitError(`Site was saved (id ${siteId}), but the lead failed: ${errorMessage(leadError)}`)
      return
    }

    // The address is already saved — it went onto the site row in the first
    // insert above, not as a separate write here. (It used to be a follow-up
    // UPDATE onto the client party, which needed its own RLS-aware .select()
    // dance; writing it into the site's own INSERT sidesteps that entirely,
    // since nothing else can own a brand-new row out from under this write.)
    const nextWarnings = []

    // Fire-and-forget, exactly like LeadQuickActions does right after a
    // reassignment — the lead has already been created by this point, the
    // scheduled cron drain is the guarantee, and this is only the speed-up
    // so the exec's phone buzzes in about a second instead of waiting out
    // the interval. Never awaited, never allowed to affect the save.
    // A pool lead's owners were notified by the database inside the insert
    // ('bdm_pool_lead', one row per active owner) — same fire-and-forget
    // speed-up.
    if (isLixilHandoff || toPool) requestAssignmentPush()

    // The BDM's context from the architect meeting — the lead's first remark,
    // readable by the owner now and the exec after assignment. Capture only
    // (owner's ruling): once assigned, a BDM reads remarks but can't add them.
    if (isBdmUser && bdmRemark.trim()) {
      const { error: remarkError } = await createRemark({
        leadId: lead.id,
        employeeId: employee?.id,
        body: bdmRemark.trim(),
      })
      if (remarkError) {
        nextWarnings.push(`The lead saved, but your remark wasn't saved: ${errorMessage(remarkError)}`)
      }
    }

    // The call context becomes this lead's first remark (LeadRemarks), not a
    // leads column — see the field below. Optional: a coordinator with
    // nothing to add just leaves it blank, and the exec still gets the
    // notification with no remark to show under it.
    if (isLixilHandoff && callNotes.trim()) {
      const { error: remarkError } = await createRemark({
        leadId: lead.id,
        employeeId: employee?.id,
        body: callNotes.trim(),
      })
      if (remarkError) {
        nextWarnings.push(`The lead saved, but the call notes weren't saved: ${errorMessage(remarkError)}`)
      }
    }

    // The firm is a property of the architect, not of this lead, so the link
    // is written onto their party row. setPartyFirm owns the no-op and
    // silent-RLS-rejection handling — see src/lib/partyQueries.js.
    if (resolvedArchitectParty) {
      const firmWarning = await setPartyFirm({
        partyId: resolvedArchitectParty.id,
        partyName: resolvedArchitectParty.name,
        firmId: resolvedFirmParty?.id ?? null,
        currentFirmId: resolvedArchitectParty.firm?.id ?? null,
      })
      if (firmWarning) nextWarnings.push(`The lead saved, but ${firmWarning}`)
    }

    // Anyone the rep named beyond the client is a contact on this lead, so
    // they're linked now rather than surfaced later as a "want to add them?"
    // prompt on Lead Detail — see linkPartiesAsSiteContacts. The client is
    // deliberately not included: they're leads.party_id with their own card,
    // not an additional contact, and listing them twice is the duplication
    // this whole change is removing.
    const { error: contactsError } = await linkPartiesAsSiteContacts({
      siteId,
      parties: [resolvedOtherParty, resolvedReferralParty],
    })
    if (contactsError) {
      nextWarnings.push(`The lead saved, but the contacts weren't linked: ${errorMessage(contactsError)}`)
    }

    setWarnings(nextWarnings)
    setSubmitting(false)
    setCreatedAt(new Date().toISOString())
    setCreatedLead(lead)
  }

  // The title the two states share. A BDM's "+ New" draws its own ("New" and
  // the Lead / Architect switch, BdmNew.jsx), so this form skips it there.
  const titleBlock = !embedded && (
    <div className="vip-nl-titleblock">
      <h1 className="vip-nl-title">New lead</h1>
      {!createdLead && <div className="vip-nl-sub">Required fields are marked *</div>}
    </div>
  )

  if (createdLead) {
    const anchorName =
      clientParty?.name ??
      (isScanning && siteNickname.trim() ? siteNickname.trim() : null) ??
      resolvedReferralFrom?.name ??
      otherParty?.name ??
      null
    const doneSub = [anchorName, createdAt ? `today, ${feedTime(createdAt)}` : null].filter(Boolean).join(' · ')
    const facts = [
      ['Lead ID', <Link key="id" to={`/leads/${createdLead.id}`}>{createdLead.id}</Link>],
      ['Source', SOURCE_TYPE_LABELS[createdLead.source_type]],
      createdLead.office_territory && ['Territory', territoryLabel(createdLead.office_territory)],
      clientParty && ['Client', clientParty.name],
      resolvedReferralFrom &&
        ['Referral from', `${resolvedReferralFrom.name}${resolvedReferralFrom._isEmployee ? ' (employee)' : ''}`],
      architectParty && firmParty && ['Firm', firmParty.name],
      otherParty && ['Other', otherParty.name],
      isScanning && siteNickname && ['Site', siteNickname],
      resolvedSiteStage && ['Site stage', resolvedSiteStage],
      isLixilHandoff &&
        callNotes.trim() && ['Call notes', `Saved — ${forExec?.name ?? 'the exec'} will see this and be notified.`],
      isBdmUser && CONFIG.joinery && [
        'Joinery received',
        createdLead.current_stage === 'joinery_follow_up' ? 'Yes — started at Joinery follow-up' : 'No',
      ],
      isBdmUser && bdmRemark.trim() && ['Remark', bdmRemark.trim()],
    ].filter(Boolean)
    return (
      <div className="vip-nl">
        {titleBlock}
        <div className="vip-card vip-nl-done">
          <div className="vip-nl-done-top" role="status" aria-live="polite">
            <span className="vip-nl-done-ic">
              <LaIcon name="check" size={26} strokeWidth={2.4} />
            </span>
            <div className="vip-nl-done-t">
              {!isBdmUser
                ? 'Lead captured'
                : createdLead.owner_employee_id == null
                  ? 'Lead sent to the owner'
                  : 'Lead captured — it’s yours to work'}
            </div>
            {doneSub && <div className="vip-nl-done-s">{doneSub}</div>}
          </div>
          {isBdmUser && createdLead.owner_employee_id == null && (
            <p className="vip-nl-done-note">
              The owner has been notified and will assign it to a sales executive. You&apos;ll see it under Handed over
              on your Dashboard once they do.
            </p>
          )}
          <div>
            {facts.map(([k, v]) => (
              <div key={k} className="vip-nl-fact">
                <span className="vip-nl-fact-k">{k}</span>
                <span className="vip-nl-fact-v">{v}</span>
              </div>
            ))}
          </div>
          {warnings.map((w) => (
            <p key={w} className="vip-error" role="alert">
              {w}
            </p>
          ))}
          <div className="vip-nl-done-btns">
            <Link className="vip-btn vip-nl-btn-tint" to={`/leads/${createdLead.id}`}>
              <LaIcon name="chev" size={15} />
              Open the lead
            </Link>
            <button type="button" className="vip-btn vip-nl-btn-quiet" onClick={resetForm}>
              <LaIcon name="plus" size={15} />
              Add another
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Rendered under whichever field produced the architect — see its two call
  // sites below. key'd on the architect's id so the picker re-seeds when a
  // different architect is chosen (initialSelected is a seed, not a controlled
  // value); that re-seed is what makes a known architect's firm appear on its
  // own.
  const firmField = architectParty && (
    <PartySearchOrCreate
      key={architectParty.id ?? architectParty.name}
      label="Firm"
      hint={`optional · saved against ${architectParty.name}`}
      defaultPartyType="firm"
      typeOptions={['firm']}
      deferCreate
      initialSelected={architectParty.firm ?? null}
      onSelect={setFirmParty}
      createdByEmployeeId={creatorEmployeeId}
    />
  )

  const dupNote = 'Duplicate check runs on the name and mobile you type. Pick the existing record if it shows up.'

  // Choice buttons: plain text, a wrapping row, the picked one in tint
  // (screen 8's boards). aria-pressed rather than a radio group so the existing
  // tap behaviour is untouched.
  const choice = (opt, picked, onPick) => (
    <button
      key={opt.value}
      type="button"
      className={picked ? 'vip-nl-opt vip-nl-opt-on' : 'vip-nl-opt'}
      aria-pressed={picked}
      onClick={onPick}
    >
      {opt.label}
    </button>
  )

  return (
    <form className="vip-nl vip-pad-sticky-footer" onSubmit={handleSubmit}>
      {titleBlock}

      {isCoordinator && (
        <div className="vip-card vip-nl-card">
          <label className="vip-field">
            Who is this for? *
            {teamExecsLoaded && teamExecs.length === 0 ? (
              <p className="vip-form-note">You have no sales executives assigned to you yet.</p>
            ) : (
              <select
                className="vip-select"
                value={forExec?.id ?? ''}
                onChange={(e) => setForExec(teamExecs.find((ex) => String(ex.id) === e.target.value) ?? null)}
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
        </div>
      )}

      {/* The two choices that decide the rest of the form sit together in the
          first card — source first (the only field every lead needs), then the
          office. Territory is asked for every source, not just scanning: a lead
          has both a source and an office, and they're independent facts. */}
      <div className="vip-card vip-nl-card">
        <div className="vip-nl-grp">
          <div className="vip-field-label">Where from *</div>
          <div className="vip-nl-opts" role="group" aria-label="Where from">
            {SOURCE_OPTIONS.map((opt) => choice(opt, sourceType === opt.value, () => selectSource(opt.value)))}
          </div>
        </div>
        {CONFIG.offices && (
          <div className="vip-nl-grp">
            <div className="vip-field-label">Office territory *</div>
            <div className="vip-nl-opts" role="group" aria-label="Office territory">
              {TERRITORY_OPTIONS.map((opt) =>
                choice(opt, officeTerritory === opt.value, () => setOfficeTerritory(opt.value))
              )}
            </div>
          </div>
        )}
      </div>

      <div className="vip-card vip-nl-card">
        {/* Coordinator + Lixil only: the call already happened on the
            external Excel CRM before this lead is ever created here, so this
            is capturing what was said, not planning what to say. Optional —
            a coordinator with nothing worth passing on just leaves it blank.
            Becomes this lead's first LeadRemarks row on save, and is what the
            exec sees alongside the "new Lixil lead" notification. */}
        {isLixilHandoff && (
          <label className="vip-field">
            Call notes <span className="vip-field-hint">optional · what came up on the call, for {forExec?.name ?? 'the exec'}</span>
            <textarea
              className="vip-textarea"
              rows={3}
              value={callNotes}
              onChange={(e) => setCallNotes(e.target.value)}
              placeholder="e.g. Spoke to Mr. Sharma, interested in casement windows for a new build, budget ~4L, prefers evening calls"
            />
          </label>
        )}

        {/* Required only on a walk-in, where it's the lead's one anchor. The
            marker is a marker: canSubmit above does the enforcing. */}
        <PartySearchOrCreate
          label="Client name"
          srOnlyLabel="Client"
          required={isWalkIn}
          labelWhenSelected
          defaultPartyType="client"
          typeOptions={['client']}
          deferCreate
          onSelect={setClientParty}
          createdByEmployeeId={creatorEmployeeId}
        />

        {asksAddress && (
          <label className="vip-field">
            Address <span className="vip-field-hint">optional · saved as this site&apos;s address</span>
            <input
              className="vip-input"
              value={siteAddress}
              onChange={(e) => setSiteAddress(e.target.value)}
              placeholder="e.g. H.No 42, Sarabha Nagar"
            />
          </label>
        )}

        {/* Both referral sources ask who sent the lead. On an architect
            referral there's no real choice to make — the referrer is always
            an outside architect — so it renders PartySearchOrCreate directly.

            A general referral asks the TYPE first: a plain <select> right
            under the field's own label, offering the same client/builder/
            pmc/other REFERRER_TYPES as before plus one more value, Employee
            — before any name is typed, not after. Whatever's chosen decides
            which picker renders below it: Employee swaps in
            EmployeeSearchSelect (search-only, no create, no mobile number
            asked); anything else renders PartySearchOrCreate locked to that
            one type (typeOptions has a single value, so its own internal
            Type field never shows) — the familiar name-then-mobile
            search-or-create flow, unchanged. saveLead routes an Employee
            pick to referred_by_employee_id instead of referred_by_party_id. */}
        {isReferral && isArchReferral && (
          <PartySearchOrCreate
            key={sourceType}
            label="Referral from"
            hint="an architect"
            required
            labelWhenSelected
            defaultPartyType="architect"
            typeOptions={REFERRER_TYPES_ARCHITECT}
            deferCreate
            onSelect={setReferralFrom}
            createdByEmployeeId={creatorEmployeeId}
          />
        )}
        {isReferral && !isArchReferral && (
          <div className="vip-stack-s">
            <label className="vip-field">
              Referral from *
              <select
                className="vip-select"
                value={referrerType}
                onChange={(e) => selectReferrerType(e.target.value)}
              >
                {REFERRER_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {partyTypeLabel(type)}
                  </option>
                ))}
                <option value="employee">Employee</option>
              </select>
            </label>
            {/* key={referrerType} remounts whichever picker is showing when
                the type changes: a party or employee already selected under
                one type isn't valid under another. selectReferrerType()
                clears the parent's own copy for the same reason. */}
            {referrerType === 'employee' ? (
              <EmployeeSearchSelect key={referrerType} onSelect={setReferralFrom} />
            ) : (
              <PartySearchOrCreate
                key={referrerType}
                label="Referrer's name"
                srOnlyLabel="Referrer name"
                labelWhenSelected
                defaultPartyType={referrerType}
                typeOptions={[referrerType]}
                deferCreate
                onSelect={setReferralFrom}
                createdByEmployeeId={creatorEmployeeId}
              />
            )}
          </div>
        )}

        {/* The firm sits directly under whichever field produced the architect
            — the referrer here, "Other's name" further down. Only one of those
            two can be an architect at a time (see architectParty), so exactly
            one of these renders. */}
        {isArchReferral && firmField}

        {/* Scanning-only: a rep who walked past a site can describe it, while a
            Lixil or referral lead arrives as a phone call about a site nobody
            has seen. The site row itself is still created for every lead (see
            saveLead) — it's just unnamed until Lead Detail fills it in.

            Site stage is scanning-only and required too: a rep standing at a
            site they just scanned can see what stage it's at. A CLOSED list
            off the one shared SITE_STAGE_OPTIONS — the "Other…" option and its
            free-text "Describe stage" box were removed 2026-09-09 (the owner's
            ruling: it "only brings ambiguity"; a rep must pick one of the
            five). Do NOT restore them here: one free-typed stage is enough to
            re-fragment Dashboard's "Leads by site stage" card and to put a
            value in the column that All Leads' Site stage filter cannot offer.
            Lead Detail's Site details and Log Activity's Site Visit still have
            their own hatches — that was left as a separate decision, not an
            oversight. The two sit side by side on desktop (.vip-nl-pair). */}
        {isScanning && (
          <div className="vip-nl-pair">
            <label className="vip-field">
              Site nickname
              <input
                className="vip-input"
                value={siteNickname}
                onChange={(e) => setSiteNickname(e.target.value)}
                placeholder="e.g. site in front of Verka factory in Sarabha Nagar"
              />
            </label>
            <label className="vip-field">
              Site stage *
              <select className="vip-select" value={siteStage} onChange={(e) => setSiteStage(e.target.value)}>
                <option value="">— Select a stage —</option>
                {SITE_STAGE_OPTIONS.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {/* On an architect referral the label drops "architect" along with the
            type — the architect is the referrer above, and a field still
            offering them here would read as a second place to put the same
            person. PartySearchOrCreate clamps defaultPartyType into whatever
            list is offered, so 'architect' falling out of range is handled. */}
        {!isWalkIn && (
          <PartySearchOrCreate
            label={
              isArchReferral
                ? "Other's name (builder / PMC / anyone else)"
                : "Other's name (architect / PMC / anyone else)"
            }
            labelWhenSelected
            defaultPartyType="architect"
            typeOptions={
              isScanning
                ? OTHER_PARTY_TYPES_SCANNING
                : isArchReferral
                  ? OTHER_PARTY_TYPES_ARCH_REFERRAL
                  : OTHER_PARTY_TYPES
            }
            deferCreate
            onSelect={setOtherParty}
            createdByEmployeeId={creatorEmployeeId}
          />
        )}

        {/* firmField is already null on a walk-in (it needs an architect, and
            neither field that can produce one renders), so this needs no gate. */}
        {!isArchReferral && firmField}

        {/* BDM only, last on the form: the two things the BDM brings from the
            architect meeting that nobody else captures. Joinery is required and
            pre-selects nothing (see joineryReceived). */}
        {isBdmUser && CONFIG.joinery && (
          <div className="vip-nl-grp">
            <div className="vip-field-label" id="vip-joinery-label">
              Joinery received? *
            </div>
            <div className="vip-nl-opts vip-nl-yn" role="group" aria-labelledby="vip-joinery-label">
              {[
                [true, 'Yes'],
                [false, 'No'],
              ].map(([value, label]) =>
                choice({ value, label }, joineryReceived === value, () => setJoineryReceived(value))
              )}
            </div>
            {joineryReceived === true && <p className="vip-nl-hint">The lead will start at Joinery follow-up.</p>}
          </div>
        )}
        {isBdmUser && (
          <label className="vip-field">
            Remark <span className="vip-field-hint">optional · what came up with the architect, for the owner and the exec</span>
            <textarea
              className="vip-textarea"
              rows={3}
              value={bdmRemark}
              onChange={(e) => setBdmRemark(e.target.value)}
              placeholder="e.g. Ar. Mehta's client, 3-storey house in Model Town, drawings shared, wants a quote this month"
            />
          </label>
        )}

        {submitError && <p className="vip-error" role="alert">{submitError}</p>}

        {/* The note sits under the card on a phone and inside it on desktop —
            as drawn — so it is rendered once for each. */}
        <div className="vip-form-note vip-only-desktop">{dupNote}</div>

        {/* A BDM's footer asks the last question itself (owner's ruling): the
            button pressed decides who works the lead, so there's no separate
            field to forget. Both are type="button" — see handleSubmit. Pinned
            above the bottom of the screen on a phone; closes the card on
            desktop. */}
        <div className="vip-sticky-footer vip-nl-foot">
          {isBdmUser ? (
            <div className="vip-btn-row">
              <button
                className="vip-btn vip-btn-secondary"
                type="button"
                disabled={!canSubmit}
                onClick={() => saveLead('self')}
              >
                {submitting && submitMode === 'self' ? 'Saving…' : 'Work it myself'}
              </button>
              <button className="vip-btn" type="button" disabled={!canSubmit} onClick={() => saveLead('pool')}>
                {submitting && submitMode === 'pool' ? 'Sending…' : 'Send to owner'}
              </button>
            </div>
          ) : (
            <button className="vip-btn" type="submit" disabled={!canSubmit}>
              {submitting ? 'Saving…' : 'Save lead'}
            </button>
          )}
        </div>
      </div>
      <div className="vip-form-note vip-nl-dup vip-only-mobile">{dupNote}</div>
    </form>
  )
}

export default LeadQuickCapture
