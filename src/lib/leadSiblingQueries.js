// Every lead of each given client (the viewer's own business and rows only —
// RLS and the business scope decide), as the few columns the automatic lead
// label needs. See leadLabel.js. One read per chunk of clients, however many
// leads they have.
import { supabase } from './supabaseClient'
import { fetchAllRows } from './fetchAllRows'

const CHUNK = 150

export async function fetchLeadSiblings(partyIds) {
  const ids = [...new Set((partyIds ?? []).filter((id) => id != null))].sort((a, b) => a - b)
  const rows = []
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK)
    const { data, error } = await fetchAllRows(() =>
      supabase
        .from('leads')
        .select('id, party_id, product_ids, created_at, sites(nickname, locality, house_no)', { count: 'exact' })
        .in('party_id', part)
    )
    if (error) return { data: null, error }
    rows.push(...data)
  }
  return { data: rows, error: null }
}
