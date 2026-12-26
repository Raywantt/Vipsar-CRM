import { describe, expect, it } from 'vitest'
import { defaultFollowUpTitle } from './followUpTitle'
import { LOGGABLE_ACTIVITY_TYPES } from './activityTypes'

const lead = { id: 7, parties: { name: 'Sharma' } }

describe('defaultFollowUpTitle', () => {
  it('names the lead and what to do', () => {
    expect(defaultFollowUpTitle(lead, 'call')).toBe('Call Sharma')
    expect(defaultFollowUpTitle(lead, '')).toBe('Follow up with Sharma')
    expect(defaultFollowUpTitle(lead, 'other')).toBe('Follow up with Sharma')
  })

  it('works with no lead', () => {
    expect(defaultFollowUpTitle(null, 'site_visit')).toBe('Site visit')
    expect(defaultFollowUpTitle(null, '')).toBe('Follow up')
  })

  it('has its own wording for every type the form offers', () => {
    for (const { value } of LOGGABLE_ACTIVITY_TYPES) {
      expect(defaultFollowUpTitle(lead, value)).not.toBe('Follow up with Sharma')
      expect(defaultFollowUpTitle(null, value)).not.toBe('Follow up')
    }
  })
})
