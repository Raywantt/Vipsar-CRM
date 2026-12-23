import { supabase } from './supabaseClient'
import { fetchAllRows } from './fetchAllRows'

// Meetings a colleague went along to on someone else's lead (or architect).
// The lead's owner logs the activity once and tags them in "Accompanied by"
// (activities.accompanied_by); this is how the colleague then sees it.
//
// THE OWNER'S RULINGS:
//   * IT COUNTS FOR BOTH (2026-12-23, replacing "shown, never counted"). The
//     colleague gets the activity in every activity figure and target, and so
//     does whoever logged it; team and company totals count it twice — they
//     are simply the sum of everyone's.
//   * NAME ONLY. The colleague sees which lead or architect it was, not a
//     link — they still can't open a lead they don't own. `leadId` is
//     deliberately absent from the shaped row for that reason.
//
// Read through the accompanied_activities() RPC, never plain `activities`
// SELECT — see Schema/migration_accompanied_activities.sql for why an RLS
// policy would have leaked these rows into every existing count.
//
// FAILS SOFT: until that migration runs the RPC doesn't exist, and every
// caller treats an error as "none", so nothing else on the screen breaks.

// One RPC row → the same shape an `activities` row with its `leads(...)` and
// `parties!party_id(name)` embeds has, so dayReview.js's leadName() and
// leadName.js's chain name it with no second definition of lead naming.
export function shapeAccompaniedRow(row) {
  return {
    id: row.id,
    activity_type: row.activity_type,
    created_at: row.created_at,
    employee_id: row.employee_id,
    accompanied_by: row.accompanied_by,
    // Who the colleague went WITH — the person who logged it and owns the lead.
    withName: row.employee_name ?? null,
    leads: row.lead_id
      ? {
          id: row.lead_id,
          parties: row.lead_party_name ? { name: row.lead_party_name } : null,
          sites: { nickname: row.site_nickname, locality: row.site_locality, house_no: row.site_house_no },
        }
      : null,
    parties: row.party_name ? { name: row.party_name } : null,
    accompanied: true,
  }
}

// Bounds are UTC instants (dayBounds()/a Date's toISOString()), same as every
// other activities query. companionId narrows to one colleague; without it,
// every row the viewer is allowed to see comes back (their own, or their
// team's for a coordinator/manager, or everyone's for an owner).
export async function fetchAccompaniedActivities({ startISO, endISO, companionId = null }) {
  const { data, error } = await supabase.rpc('accompanied_activities', {
    p_from: startISO,
    p_to: endISO,
    p_companion_id: companionId,
  })
  if (error) return { data: [], error }
  return { data: (data ?? []).map(shapeAccompaniedRow), error: null }
}

// One RPC row as a row that COUNTS for the colleague: `employee_id` is theirs,
// so every figure that groups by employee picks it up with no special case.
// The id is prefixed because a company-wide list holds the logger's row too.
export function countedAccompaniedRow(row, names = new Map(), partyTypes = new Map()) {
  const shaped = shapeAccompaniedRow(row)
  const name = names.get(row.accompanied_by)
  return {
    ...shaped,
    id: `acc${row.id}`,
    employee_id: row.accompanied_by,
    employees: name ? { name } : null,
    lead_id: row.lead_id ?? null,
    party_id: row.party_id ?? null,
    parties: row.party_id
      ? { id: row.party_id, name: row.party_name ?? null, party_type: partyTypes.get(row.party_id) ?? null }
      : null,
    rfq_kind: null,
    notes: null,
  }
}

async function lookup(table, column, ids) {
  if (!ids.length) return new Map()
  const { data } = await fetchAllRows(() =>
    supabase.from(table).select(`id, ${column}`, { count: 'exact' }).in('id', ids)
  )
  return new Map((data ?? []).map((r) => [r.id, r[column]]))
}

// The accompanied rows a figure has to add to its own `activities` read, in the
// same window. `companionIds` / `types` narrow them the way that read is
// narrowed. Fails soft to none, so a figure never breaks over this.
export async function fetchCountedAccompanied({ startISO, endISO, companionIds = null, types = null, withPartyTypes = false }) {
  const only = companionIds ? new Set(companionIds) : null
  if (only && !only.size) return []
  const { data, error } = await fetchAllRows(() =>
    supabase.rpc(
      'accompanied_activities',
      { p_from: startISO, p_to: endISO, p_companion_id: only?.size === 1 ? [...only][0] : null },
      { count: 'exact' }
    )
  )
  if (error) return []
  const rows = (data ?? []).filter(
    (r) => (!only || only.has(r.accompanied_by)) && (!types || types.includes(r.activity_type))
  )
  if (!rows.length) return []
  const unique = (values) => [...new Set(values.filter(Boolean))]
  const [names, partyTypes] = await Promise.all([
    lookup('employees', 'name', unique(rows.map((r) => r.accompanied_by))),
    withPartyTypes ? lookup('parties', 'party_type', unique(rows.map((r) => r.party_id))) : new Map(),
  ])
  return rows.map((r) => countedAccompaniedRow(r, names, partyTypes))
}

// An `activities` read plus the accompanied rows belonging with it.
export async function addAccompanied(read, options) {
  const [base, extra] = await Promise.all([read, fetchCountedAccompanied(options)])
  if (base.error || !extra.length) return base
  return { ...base, data: [...(base.data ?? []), ...extra] }
}
