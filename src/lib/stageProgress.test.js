import { describe, it, expect } from 'vitest'
import {
  FUNNEL_SEQUENCE,
  stageRank,
  isBackwardStageMove,
  isPastRfqGateMove,
  loggingStageOptions,
} from './stageProgress'
import { canSkipRfqDesk, rolesWith } from './roles'
import { readFileSync } from 'node:fs'

// The rule these pin (owner's ruling, 2026-08-13): a sales executive may move
// a lead FORWARD only. The same rule is enforced for real by the
// owner_only_stage_change trigger in Schema/migration_lead_edit_rights.sql —
// if this file is changed, that trigger has to change with it.

describe('FUNNEL_SEQUENCE', () => {
  it('is the 6 sequential stages, excluding the off-funnel three', () => {
    expect(FUNNEL_SEQUENCE).toEqual([
      'calling',
      'presentation',
      'joinery_follow_up',
      'rfq',
      'quote_submission',
      'negotiation',
    ])
  })

  it('gives on_hold / won / lost no rank', () => {
    expect(stageRank('on_hold')).toBeNull()
    expect(stageRank('won')).toBeNull()
    expect(stageRank('lost')).toBeNull()
  })

  it('gives an unrecognised legacy stage no rank', () => {
    expect(stageRank('some_imported_value')).toBeNull()
  })
})

describe('isBackwardStageMove', () => {
  it('allows moving forward, one step or several', () => {
    expect(isBackwardStageMove('calling', 'presentation')).toBe(false)
    expect(isBackwardStageMove('calling', 'negotiation')).toBe(false)
    expect(isBackwardStageMove('rfq', 'quote_submission')).toBe(false)
  })

  it('blocks moving back, one step or several', () => {
    expect(isBackwardStageMove('presentation', 'calling')).toBe(true)
    expect(isBackwardStageMove('negotiation', 'calling')).toBe(true)
    // the exact case the owner described: 3 -> 2
    expect(isBackwardStageMove('joinery_follow_up', 'presentation')).toBe(true)
  })

  it('treats a no-op as not backward', () => {
    expect(isBackwardStageMove('rfq', 'rfq')).toBe(false)
  })

  it('always allows pausing or closing, from anywhere in the funnel', () => {
    expect(isBackwardStageMove('negotiation', 'on_hold')).toBe(false)
    expect(isBackwardStageMove('calling', 'won')).toBe(false)
    expect(isBackwardStageMove('calling', 'lost')).toBe(false)
    expect(isBackwardStageMove('negotiation', 'lost')).toBe(false)
  })

  it('blocks reopening a decided deal, in any direction', () => {
    expect(isBackwardStageMove('won', 'negotiation')).toBe(true)
    expect(isBackwardStageMove('lost', 'negotiation')).toBe(true)
    expect(isBackwardStageMove('lost', 'calling')).toBe(true)
    // even "forward" out of a close is still a reopen
    expect(isBackwardStageMove('lost', 'won')).toBe(true)
  })

  it('ranks an on-hold lead at the stage it paused at, not at on_hold', () => {
    // paused after negotiation, trying to go back to calling
    expect(isBackwardStageMove('on_hold', 'calling', 'negotiation')).toBe(true)
    // resuming exactly where it paused
    expect(isBackwardStageMove('on_hold', 'negotiation', 'negotiation')).toBe(false)
    // resuming further forward than it paused
    expect(isBackwardStageMove('on_hold', 'negotiation', 'rfq')).toBe(false)
  })

  it('closes the On hold laundering route', () => {
    // The whole reason pausedAt is threaded through: without it, on_hold has
    // no rank, so negotiation -> on_hold -> calling would read as two legal
    // moves and walk the lead back to the start.
    expect(isBackwardStageMove('negotiation', 'on_hold')).toBe(false)
    expect(isBackwardStageMove('on_hold', 'calling', 'negotiation')).toBe(true)
  })

  it('falls back to permissive when the paused stage is unknown', () => {
    // A lead never explicitly moved has no stage_history row for its default
    // 'calling', so pausedAt can come back null. Nothing is guessed at.
    expect(isBackwardStageMove('on_hold', 'calling', null)).toBe(false)
  })

  it('leaves an unrecognised legacy stage alone rather than guessing', () => {
    expect(isBackwardStageMove('some_imported_value', 'calling')).toBe(false)
    expect(isBackwardStageMove('negotiation', 'some_imported_value')).toBe(false)
  })

  it('is inert on missing input', () => {
    expect(isBackwardStageMove(null, 'calling')).toBe(false)
    expect(isBackwardStageMove('calling', null)).toBe(false)
  })
})

// The RFQ desk gate (owner's ruling, 2026-10-31): while the desk is live, a
// lead before RFQ Raised reaches RFQ Raised or later only through an approved
// RFQ — not by a stage chip. The enforcement copy is
// enforce_owner_only_stage_change() in migration_rfq_desk_stage_gate.sql.
describe('isPastRfqGateMove', () => {
  it('blocks a pre-RFQ lead from RFQ Raised and everything after it', () => {
    for (const from of ['calling', 'presentation', 'joinery_follow_up']) {
      for (const to of ['rfq', 'quote_submission', 'negotiation']) {
        expect(isPastRfqGateMove(from, to)).toBe(true)
      }
    }
  })

  it('leaves moves within the pre-RFQ stages alone', () => {
    expect(isPastRfqGateMove('calling', 'presentation')).toBe(false)
    expect(isPastRfqGateMove('presentation', 'joinery_follow_up')).toBe(false)
    expect(isPastRfqGateMove('joinery_follow_up', 'calling')).toBe(false)
  })

  it('never stops pausing or closing a lead', () => {
    for (const to of ['on_hold', 'won', 'lost']) expect(isPastRfqGateMove('calling', to)).toBe(false)
  })

  it('leaves a lead already at RFQ Raised or later alone', () => {
    expect(isPastRfqGateMove('rfq', 'quote_submission')).toBe(false)
    expect(isPastRfqGateMove('quote_submission', 'negotiation')).toBe(false)
    expect(isPastRfqGateMove('negotiation', 'rfq')).toBe(false)
  })

  it('gates an on-hold lead by where it paused, calling when unknown', () => {
    expect(isPastRfqGateMove('on_hold', 'negotiation', 'joinery_follow_up')).toBe(true)
    expect(isPastRfqGateMove('on_hold', 'negotiation', 'quote_submission')).toBe(false)
    expect(isPastRfqGateMove('on_hold', 'rfq', null)).toBe(true)
    expect(isPastRfqGateMove('on_hold', 'presentation', null)).toBe(false)
  })

  it('reads a missing stage as calling and leaves legacy stages alone', () => {
    expect(isPastRfqGateMove(null, 'rfq')).toBe(true)
    expect(isPastRfqGateMove(undefined, 'negotiation')).toBe(true)
    expect(isPastRfqGateMove('some_imported_value', 'rfq')).toBe(false)
    expect(isPastRfqGateMove('won', 'negotiation')).toBe(false)
  })

  it('applies to everyone but the owner', () => {
    expect(rolesWith(canSkipRfqDesk)).toEqual(['owner'])
  })

  it('matches the SQL copy: same gate stage, owner-only, desk-live only', () => {
    const sql = readFileSync(new URL('../../Schema/migration_rfq_desk_stage_gate.sql', import.meta.url), 'utf8')
    // gate_rank is 'rfq''s 1-based position in the SQL funnel array
    expect(sql).toContain(`gate_rank CONSTANT int := ${stageRank('rfq') + 1};`)
    expect(sql).toContain("caller_role <> 'owner'")
    expect(sql).toContain('rfq_desk_is_live()')
    expect(sql).toContain("COALESCE(paused_at, 'calling')")
  })
})

describe('loggingStageOptions', () => {
  it('offers only later funnel stages to someone who moves forward only', () => {
    expect(loggingStageOptions({ current: 'rfq' })).toEqual(['quote_submission', 'negotiation'])
    expect(loggingStageOptions({ current: 'negotiation' })).toEqual([])
  })

  it('offers every other funnel stage to someone who can move back', () => {
    expect(loggingStageOptions({ current: 'rfq', canMoveBackward: true })).toEqual(
      FUNNEL_SEQUENCE.filter((s) => s !== 'rfq'),
    )
  })

  it('stops short of RFQ Raised while the desk gate applies', () => {
    expect(loggingStageOptions({ current: 'calling', rfqGate: true })).toEqual(['presentation', 'joinery_follow_up'])
  })

  it('ranks an on-hold lead by where it paused', () => {
    expect(loggingStageOptions({ current: 'on_hold', pausedAt: 'quote_submission' })).toEqual([
      'quote_submission',
      'negotiation',
    ])
  })

  it('never offers anything on a won or lost lead', () => {
    expect(loggingStageOptions({ current: 'won', canMoveBackward: true })).toEqual([])
    expect(loggingStageOptions({ current: 'lost', canMoveBackward: true })).toEqual([])
  })
})
