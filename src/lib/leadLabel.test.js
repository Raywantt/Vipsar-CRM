import { describe, it, expect } from 'vitest'
import { buildLeadLabels } from './leadLabel'

const products = new Map([
  [26, { id: 26, name: 'Kitchen', sort_order: 1 }],
  [27, { id: 27, name: 'Wardrobes', sort_order: 2 }],
  [1, { id: 1, name: 'Tostem', sort_order: 3 }],
])
const lead = (id, party, productIds, locality, created = '2026-11-23T00:00:00') => ({
  id, party_id: party, product_ids: productIds, created_at: created,
  sites: locality ? { locality, house_no: null, nickname: null } : null,
})

describe('buildLeadLabels', () => {
  it('gives a client with one lead no label', () => {
    expect(buildLeadLabels([lead(1, 10, [26], 'Jalandhar')], products).size).toBe(0)
  })

  it('tells a kitchen from wardrobes by the product', () => {
    const l = buildLeadLabels([lead(1, 10, [26], 'Jalandhar'), lead(2, 10, [27], 'Jalandhar')], products)
    expect(l.get(1)).toBe('Kitchen')
    expect(l.get(2)).toBe('Wardrobes')
  })

  it('tells two houses apart by the site', () => {
    const l = buildLeadLabels([lead(1, 10, [26], 'Model Town'), lead(2, 10, [26], 'Civil Lines')], products)
    expect(l.get(1)).toBe('Model Town')
    expect(l.get(2)).toBe('Civil Lines')
  })

  it('says both when both differ, and ignores what is the same', () => {
    const l = buildLeadLabels([lead(1, 10, [26], 'Model Town'), lead(2, 10, [27], 'Civil Lines')], products)
    expect(l.get(1)).toBe('Kitchen · Model Town')
    expect(l.get(2)).toBe('Wardrobes · Civil Lines')
  })

  it('falls back to the start date, then the lead number, so no two read alike', () => {
    const dated = buildLeadLabels(
      [lead(1, 10, [26], 'Jalandhar', '2026-11-23T00:00:00'), lead(2, 10, [26], 'Jalandhar', '2026-12-09T00:00:00')],
      products
    )
    expect(dated.get(1)).toBe('started 23 Nov')
    expect(dated.get(2)).toBe('started 9 Dec')
    const same = buildLeadLabels(
      [lead(1, 10, [26], 'Jalandhar'), lead(2, 10, [26], 'Jalandhar'), lead(3, 10, [26], 'Jalandhar')],
      products
    )
    expect(new Set([...same.values()]).size).toBe(3)
    expect(same.get(2)).toContain('#2')
  })

  it('does not mix up different clients and treats a lead with no products as blank', () => {
    const l = buildLeadLabels(
      [lead(1, 10, [26], 'A'), lead(2, 11, [27], 'B'), lead(3, 10, [], 'A', '2026-12-01T00:00:00')],
      products
    )
    expect(l.has(2)).toBe(false)
    expect(l.get(1)).toBe('Kitchen')
    expect(l.get(3)).not.toBe('')
  })
})
