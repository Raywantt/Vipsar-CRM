// Telling a client's leads apart (owner's ruling, 2026-12-17). A client can
// have two leads — a kitchen and wardrobes, two houses — and both read just
// "Ritika". This adds a short label to each such lead, worked out from what
// ACTUALLY differs between them, so nobody has to type anything and nothing
// about the client is renamed.
//
//   what differs      → what is said
//   the products      → "Kitchen"            ("Wardrobes")
//   the site          → "Atam Valabh Janpath, Ludhiana"
//   still identical   → "started 23 Nov"     (the lead's own date)
//   still identical   → "#2037"              (never two the same)
//
// A client with ONE lead gets no label at all (the map has no entry), so the
// screens only change for the people this is for. Pure: no network, no React.
// The rows come from fetchLeadSiblings() (leadSiblingQueries.js).
import { leadAddress } from './leadName'
import { leadProductIds, productNames } from './productShares'
import { formatDateShort } from './format'

function siteText(row) {
  const site = row.sites
  return leadAddress(site) ?? (site?.nickname?.trim?.() || null)
}

function sameEverywhere(values) {
  return new Set(values).size <= 1
}

// rows: [{ id, party_id, product_ids, created_at, sites }]
// productsById: Map(id → product), from useProductMap()
// → Map(leadId → label) for every lead whose client has two or more leads.
export function buildLeadLabels(rows, productsById) {
  const byClient = new Map()
  for (const row of rows ?? []) {
    if (row?.party_id == null) continue
    if (!byClient.has(row.party_id)) byClient.set(row.party_id, [])
    byClient.get(row.party_id).push(row)
  }

  const labels = new Map()
  for (const group of byClient.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || a.id - b.id)

    const products = group.map((r) => productNames(leadProductIds(r), productsById) ?? '')
    const sites = group.map((r) => siteText(r) ?? '')
    const productsDiffer = !sameEverywhere(products)
    const sitesDiffer = !sameEverywhere(sites)

    let parts = group.map((_, i) => [
      productsDiffer ? products[i] : null,
      sitesDiffer ? sites[i] : null,
    ].filter(Boolean))

    // A lead with nothing of its own to say, or one that reads exactly like a
    // sibling, falls back to when it began; then to its number. Each step is
    // only taken for the leads that still need it.
    const text = (i) => parts[i].join(' · ')
    const needsMore = (i) => text(i) === '' || parts.some((_, j) => j !== i && text(j) === text(i))
    group.forEach((row, i) => {
      if (needsMore(i)) {
        const when = formatDateShort(row.created_at)
        if (when) parts[i] = [...parts[i], `started ${when.replace(/ \d{4}$/, '')}`]
      }
    })
    group.forEach((row, i) => {
      if (needsMore(i)) parts[i] = [...parts[i], `#${row.id}`]
    })

    group.forEach((row, i) => labels.set(row.id, text(i)))
  }
  return labels
}
