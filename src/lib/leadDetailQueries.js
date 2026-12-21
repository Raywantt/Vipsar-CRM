// Everything Lead Detail (/leads/:id) reads about ONE lead, as a single
// answer the page can remember on the device (instant open — see
// src/lib/queryClient.js). Moved out of LeadDetail.jsx's load effect
// unchanged, minus two things that don't belong in a remembered answer:
//   * the shared lookups (active execs, areas, products) — each is its own
//     remembered query, so opening fifty leads doesn't store fifty copies;
//   * the "heal unlinked site contacts" write — the page runs that itself,
//     once, after the fresh copy arrives. A fetch must never write.
//
// Only the lead read itself can fail the answer. Every other part falls back
// to empty exactly as the page always did (a missing site reads as "no site",
// a failed history read as an empty timeline).
import { supabase } from './supabaseClient'
import { fetchAllRows } from './fetchAllRows'
import { fetchLeadOwnerHistory } from './leadOwnerHistory'
import { fetchFollowUpsForLead } from './followUpQueries'
import { attachFirms } from './partyQueries'
import { fetchRfqsForLead } from './rfqQueries'

const NONE = { data: null, error: null }

// created_by is aliased separately from the owner embed — a lead created by a
// sales_coordinator on an exec's behalf has created_by_employee_id !=
// owner_employee_id (the stamp_lead_creator trigger always stamps the real
// actor); the Deal owner card's "Added by coordinator" note reads it.
// bdm: which business development manager brought the lead in — the Deal
// owner card's "Sourced by" line.
const LEAD_SELECT =
  '*, employees!owner_employee_id(name, office_location), created_by:employees!created_by_employee_id(name, role), bdm:employees!bdm_employee_id(name)'

function fetchStageHistoryForLead(leadId) {
  return fetchAllRows(() =>
    supabase
      .from('stage_history')
      .select('id, stage, changed_at, changed_by, employees(name)', { count: 'exact' })
      .eq('lead_id', leadId)
      .order('changed_at', { ascending: true })
  )
}

// After a desk action on Lead Detail's RFQ card (RFQ-DESK.md Step 4): an
// approval may have moved the lead to RFQ Raised and written a stage_history
// row (rfqs_after_write in SQL), and neither comes back from the action
// itself. Re-reads just those, so the page's stage, stepper and timeline
// show what the approval did instead of waiting for a reload.
export async function fetchLeadAfterRfqMove(leadId) {
  const [leadRes, historyRes] = await Promise.all([
    supabase.from('leads').select('id, current_stage, rfq_raised, rfq_raised_at, quote_value').eq('id', leadId).single(),
    fetchStageHistoryForLead(leadId),
  ])
  if (leadRes.error) return { data: null, error: leadRes.error }
  return { data: { lead: leadRes.data, stageHistory: historyRes.error ? null : historyRes.data }, error: null }
}

// One manager_activity_on_team_leads() row → the shape the lead's own activity
// fetch below returns, so the timeline, the last-touch figure and the RFQ
// summary read it with no special case. `employees` is the manager who logged
// it, which is how the timeline names them. `viaManager` is the one extra
// field, there for a surface that wants to say so.
export function shapeManagerActivityRow(row) {
  return {
    id: row.id,
    activity_type: row.activity_type,
    rfq_kind: row.rfq_kind ?? null,
    notes: row.notes ?? null,
    created_at: row.created_at,
    employee_id: row.employee_id,
    employees: { name: row.employee_name ?? null },
    accompanied_by_employee: row.accompanied_by_name ? { name: row.accompanied_by_name } : null,
    logged_by_employee_id: null,
    logged_by: null,
    viaManager: true,
  }
}

// What the lead's exec (and their coordinator) can't read through RLS: the
// activities the exec's own MANAGER logged on this lead. Fails soft — the
// function may not exist yet, and a missing answer only means the timeline
// shows what it always did.
async function fetchManagerActivityOnLead(leadId) {
  const { data, error } = await supabase.rpc('manager_activity_on_team_leads', { p_lead_id: leadId })
  if (error) return []
  return (data ?? []).map(shapeManagerActivityRow)
}

// Newest first, the order the lead's own fetch returns. Merged by id so a row
// RLS already returned is never listed twice.
export function mergeManagerActivity(activities, managerRows) {
  if (!managerRows.length) return activities
  const seen = new Set(activities.map((a) => a.id))
  const extra = managerRows.filter((r) => !seen.has(r.id))
  return [...activities, ...extra].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
}

// The coordinator named for BDM deals may OPEN a BDM won deal's lead, read
// only (P27, Schema/migration_post_sales_step3.sql). Deliberately not a policy
// on `leads` — that would put those deals in the coordinator's lists and
// booked figures — so the page's ordinary read finds nothing and this function
// answers instead, in the same shape. Null for everyone else, and before the
// migration has run.
async function fetchBdmOrderLead(leadId) {
  const { data, error } = await supabase.rpc('bdm_order_lead', { p_lead_id: Number(leadId) })
  if (error || !data) return null
  const withFirms = await attachFirms([data.otherParty, data.referrerParty].filter(Boolean))
  const byId = new Map(withFirms.map((p) => [p.id, p]))
  return {
    ...data,
    otherParty: data.otherParty ? (byId.get(data.otherParty.id) ?? data.otherParty) : null,
    referrerParty: data.referrerParty ? (byId.get(data.referrerParty.id) ?? data.referrerParty) : null,
    activities: [],
    ownerHistory: [],
    followUps: [],
    rfqs: [],
    orderViewOnly: true,
  }
}

export async function fetchLeadDetail(id, withManagerActivity = false) {
  const { data: lead, error } = await supabase.from('leads').select(LEAD_SELECT).eq('id', id).single()
  if (error) {
    const viewOnly = error.code === 'PGRST116' ? await fetchBdmOrderLead(id) : null
    return viewOnly ? { data: viewOnly, error: null } : { data: null, error }
  }

  const [
    partyRes,
    otherPartyRes,
    referrerRes,
    siteRes,
    contactsRes,
    stageHistoryRes,
    activitiesRes,
    ownerHistoryRes,
    followUpsRes,
    rfqsRes,
    managerActivity,
  ] =
    await Promise.all([
      lead.party_id ? supabase.from('parties').select('*').eq('id', lead.party_id).single() : Promise.resolve(NONE),
      lead.other_party_id ? supabase.from('parties').select('*').eq('id', lead.other_party_id).single() : Promise.resolve(NONE),
      // The referrer (New Lead's "Referral from") is as much a party captured
      // at intake as other_party_id.
      lead.referred_by_party_id
        ? supabase.from('parties').select('*').eq('id', lead.referred_by_party_id).single()
        : Promise.resolve(NONE),
      lead.site_id ? supabase.from('sites').select('*').eq('id', lead.site_id).single() : Promise.resolve(NONE),
      lead.site_id
        ? fetchAllRows(() =>
            supabase
              .from('site_contacts')
              .select('id, role, party_id, parties(name, party_type)', { count: 'exact' })
              .eq('site_id', lead.site_id)
          )
        : Promise.resolve({ data: [], error: null }),
      fetchStageHistoryForLead(lead.id),
      fetchAllRows(() =>
        supabase
          .from('activities')
          .select(
            'id, activity_type, rfq_kind, notes, created_at, employee_id, employees!employee_id(name), accompanied_by_employee:employees!accompanied_by(name), logged_by_employee_id, logged_by:employees!logged_by_employee_id(name, role)',
            { count: 'exact' }
          )
          .eq('lead_id', lead.id)
          .order('created_at', { ascending: false })
      ),
      fetchLeadOwnerHistory(lead.id),
      // Every follow-up on this lead, any status (FOLLOWUPS.md Rule 3.1).
      fetchFollowUpsForLead(lead.id),
      // The lead's desk RFQs (RFQ-DESK.md), for the RFQ card and Sales
      // progress's quote-value lock. Empty on a lead that never had one.
      fetchRfqsForLead(lead.id),
      withManagerActivity ? fetchManagerActivityOnLead(lead.id) : Promise.resolve([]),
    ])

  // .firm is resolved separately, not embedded — see attachFirms. The
  // Contacts card reads it to pre-fill an architect's existing firm. One call
  // for both parties.
  const withFirms = await attachFirms([otherPartyRes.data, referrerRes.data].filter(Boolean))
  const byId = new Map(withFirms.map((p) => [p.id, p]))

  return {
    data: {
      lead,
      party: partyRes.data ?? null,
      otherParty: otherPartyRes.data ? (byId.get(otherPartyRes.data.id) ?? otherPartyRes.data) : null,
      referrerParty: referrerRes.data ? (byId.get(referrerRes.data.id) ?? referrerRes.data) : null,
      site: siteRes.data ?? null,
      siteContacts: contactsRes.data ?? [],
      stageHistory: stageHistoryRes.data ?? [],
      activities: mergeManagerActivity(activitiesRes.data ?? [], managerActivity),
      ownerHistory: ownerHistoryRes.data ?? [],
      followUps: followUpsRes.data ?? [],
      rfqs: rfqsRes.data ?? [],
    },
    error: null,
  }
}

// "Also with Seaform / Tostem" (SEAFORM.md D5, Schema/migration_other_business_leads.sql):
// the other-business leads of this lead's client, as business / stage / owner
// name rows. Fails SOFT to "none" — until that migration has run, or if the
// read fails, the lead page simply shows no tag; it must never turn an
// otherwise good page into an error.
export async function fetchOtherBusinessLeads(leadId) {
  const { data, error } = await supabase.rpc('other_business_leads', { p_lead_id: Number(leadId) })
  return { data: error ? [] : (data ?? []), error: null }
}
