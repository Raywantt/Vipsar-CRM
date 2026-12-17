// "Also with Seaform / Tostem" (SEAFORM.md D5): the same client being a lead in
// the OTHER business, shown on a lead as a tag and never as something to open.
//
// The rows come from other_business_leads() (Schema/migration_other_business_leads.sql),
// which hands back only business, stage, owner name and start date. This file
// only words them; it asks the database nothing.
import { stageLabel } from './leadStageOptions'

export const BUSINESS_NAMES = { tostem: 'Tostem', seaform: 'Seaform' }

export function businessName(business) {
  return BUSINESS_NAMES[business] ?? business
}

// rows -> { title, lines } or null when there is nothing to say.
//   title  "Also with Seaform"
//   lines  [{ key, stage: 'Design review', owner: 'Gunjan' | 'not assigned yet' }]
// The other business is whatever the rows say (the database only returns the
// business the lead is NOT in, so they all agree).
export function describeOtherBusinessLeads(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return null
  return {
    title: `Also with ${businessName(rows[0].business)}`,
    lines: rows.map((r, i) => ({
      key: `${r.business}-${r.created_at ?? ''}-${i}`,
      stage: stageLabel(r.stage),
      owner: r.owner_name || 'not assigned yet',
    })),
  }
}
