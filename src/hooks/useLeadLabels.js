import { useEffect, useMemo, useState } from 'react'
import { cachedQuery } from '../lib/queryCache'
import { fetchLeadSiblings } from '../lib/leadSiblingQueries'
import { buildLeadLabels } from '../lib/leadLabel'
import { useProductMap } from './useProductMap'

const NONE = []

// Map(leadId → label) for the leads of the given clients that share a client
// with another lead (leadLabel.js). Empty until the read answers, and empty if
// it fails — a missing label is a missing nicety, never an error on the screen.
// Deliberately NOT a remembered (useCachedQuery) query: it follows whatever is
// on screen, a typed search included, and must not flash the header's
// "Updating…" pill on every keystroke.
export function useLeadLabels(partyIds) {
  const key = useMemo(() => [...new Set((partyIds ?? []).filter((id) => id != null))].sort((a, b) => a - b).join(','), [partyIds])
  const [state, setState] = useState({ key: '', rows: NONE })
  const productsById = useProductMap()

  useEffect(() => {
    if (!key) return undefined
    let cancelled = false
    cachedQuery(`lead-siblings:${key}`, () => fetchLeadSiblings(key.split(',').map(Number)))
      .then((res) => {
        if (!cancelled && !res.error) setState({ key, rows: res.data })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [key])

  const rows = state.rows
  return useMemo(() => buildLeadLabels(rows, productsById), [rows, productsById])
}
