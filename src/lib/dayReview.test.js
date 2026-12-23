import { describe, it, expect } from 'vitest'
import { buildDayRows, buildDayTotals, buildDayKpis, withSingleFollowUpNumber, buildDayTilePanel, buildDaySheetPanel, buildSignificantEntries, priorStageMap, buildBdmDayRows, BDM_DAY_SUM_KEYS } from './dayReview'
import { todayISO } from './followupDates'
import { shapeAccompaniedRow } from './accompaniedQueries'
import { dayBounds, nextDayISO, prevDayISO } from './dayReviewQueries'
import { parseTimestamp, formatClockTime } from './dbTime'

const RAJAN = { id: 1, name: 'Rajan Sharma', role: 'sales_executive', office_location: 'Ludhiana' }
const PREETI = { id: 2, name: 'Preeti Bhalla', role: 'sales_executive' }
const EMPLOYEES = [RAJAN, PREETI]

// Zone-less strings, exactly as PostgREST returns a `timestamp without time
// zone` column — these are UTC wall clock (see dbTime.js).
const lead = (id, name) => ({ id, parties: { name }, sites: null })

function emptyData(over = {}) {
  return {
    activities: [],
    changes: [],
    stageChanges: [],
    priorStages: [],
    newLeads: [],
    followUps: [],
    tomorrowFollowUps: [],
    quotesSent: [],
    ...over,
  }
}

describe('parseTimestamp', () => {
  it('reads a zone-less Postgres timestamp as UTC, not local', () => {
    // The whole point: without the appended Z this is parsed as local time and
    // every timestamp in the app renders 5.5h early in IST.
    expect(parseTimestamp('2026-08-10T11:30:00').toISOString()).toBe('2026-08-10T11:30:00.000Z')
  })

  it('leaves a string that already carries a zone alone', () => {
    expect(parseTimestamp('2026-08-10T11:30:00Z').toISOString()).toBe('2026-08-10T11:30:00.000Z')
    expect(parseTimestamp('2026-08-10T17:00:00+05:30').toISOString()).toBe('2026-08-10T11:30:00.000Z')
  })

  it('handles the space-separated form and passes Dates through', () => {
    expect(parseTimestamp('2026-08-10 11:30:00').toISOString()).toBe('2026-08-10T11:30:00.000Z')
    const d = new Date('2026-08-10T11:30:00Z')
    expect(parseTimestamp(d)).toBe(d)
  })

  it('returns null for empty input rather than an Invalid Date', () => {
    expect(parseTimestamp(null)).toBeNull()
    expect(formatClockTime(null)).toBeNull()
  })
})

describe('dayBounds', () => {
  it('spans local midnight to local end-of-day', () => {
    const { start, end } = dayBounds('2026-08-10')
    expect(start.getFullYear()).toBe(2026)
    expect(start.getMonth()).toBe(7)
    expect(start.getDate()).toBe(10)
    expect(start.getHours()).toBe(0)
    expect(start.getMinutes()).toBe(0)
    expect(end.getDate()).toBe(10)
    expect(end.getHours()).toBe(23)
    expect(end.getMinutes()).toBe(59)
  })

  it('steps across month and year boundaries', () => {
    expect(nextDayISO('2026-08-31')).toBe('2026-09-01')
    expect(prevDayISO('2026-01-01')).toBe('2025-12-31')
    expect(nextDayISO('2026-12-31')).toBe('2027-01-01')
  })
})

describe('buildDayRows', () => {
  it('attributes each column to the acting employee', () => {
    const data = emptyData({
      activities: [
        { id: 1, employee_id: 1, activity_type: 'call', lead_id: 10, created_at: '2026-08-10T05:00:00', leads: lead(10, 'Kalsi') },
        { id: 2, employee_id: 1, activity_type: 'site_visit', lead_id: 11, created_at: '2026-08-10T06:00:00', leads: lead(11, 'Anand') },
        { id: 3, employee_id: 2, activity_type: 'call', lead_id: 12, created_at: '2026-08-10T07:00:00', leads: lead(12, 'Verma') },
      ],
      quotesSent: [{ id: 11, owner_employee_id: 1, quote_value: 840000 }],
    })

    const [rajan, preeti] = buildDayRows(EMPLOYEES, data, false)
    expect(rajan.total).toBe(2)
    expect(rajan.calls).toBe(1)
    expect(rajan.visits).toBe(1)
    expect(rajan.quotes).toBe(1)
    expect(preeti.total).toBe(1)
    expect(preeti.calls).toBe(1)
    expect(preeti.quotes).toBe(0)
  })

  it('counts meetings (old + new + legacy), architect meetings and RFQs in their own columns', () => {
    const act = (id, type) => ({ id, employee_id: 1, activity_type: type, lead_id: 10, created_at: `2026-08-10T0${id}:00:00`, leads: lead(10, 'Kalsi') })
    const data = emptyData({
      activities: [
        act(1, 'client_meeting_old'),
        act(2, 'client_meeting_new'),
        act(3, 'client_meeting'),
        act(4, 'architect_meeting'),
        act(5, 'rfq_raised'),
        act(6, 'rfq_raised'),
        act(7, 'office_day'),
      ],
    })
    const [rajan] = buildDayRows(EMPLOYEES, data, false)
    expect(rajan.meetings).toBe(3)
    expect(rajan.architectMeetings).toBe(1)
    expect(rajan.rfqs).toBe(2)
    expect(rajan.total).toBe(7)
    const totals = buildDayTotals(buildDayRows(EMPLOYEES, data, false))
    expect(totals.meetings).toBe(3)
    expect(totals.rfqs).toBe(2)
  })

  it("shows an Office Day's hours and 'what they did' on the day sheet, not just its notes", () => {
    const data = emptyData({
      activities: [
        { id: 9, employee_id: 1, activity_type: 'office_day', lead_id: null, parties: null, leads: null, notes: 'Met Raghav Sir', work_summary: '  Prepared 4 quotes  ', start_time: '10:00:00', end_time: '18:30:00', created_at: '2026-08-10T12:00:00' },
      ],
    })
    const sheet = buildDaySheetPanel({ employee: RAJAN, data, dateISO: '2026-08-10', isPast: false })
    expect(sheet.activities[0]).toMatchObject({ party: null, hours: '10:00 am – 6:30 pm', whatTheyDid: 'Prepared 4 quotes', notes: 'Met Raghav Sir' })
  })

  it('credits a new lead to its creator, not its current owner', () => {
    // The reassignment case the created_by_employee_id column exists for: this
    // lead was made by Rajan and now belongs to Preeti.
    const data = emptyData({
      newLeads: [{ id: 20, created_by_employee_id: 1, owner_employee_id: 2, quote_value: null }],
    })
    const [rajan, preeti] = buildDayRows(EMPLOYEES, data, false)
    expect(rajan.newLeads).toBe(1)
    expect(preeti.newLeads).toBe(0)
  })

  it('counts stage moves as changes but never counts creations', () => {
    const data = emptyData({
      changes: [
        { id: 1, changed_by: 1, lead_id: 10, field: 'created', changed_at: '2026-08-10T05:00:00Z', leads: lead(10, 'Kalsi') },
        { id: 2, changed_by: 1, lead_id: 10, field: 'quote_value', old_value: '610000', new_value: '840000', changed_at: '2026-08-10T06:00:00Z', leads: lead(10, 'Kalsi') },
      ],
      stageChanges: [
        { id: 5, changed_by: 1, lead_id: 11, stage: 'rfq', changed_at: '2026-08-10T07:00:00', leads: { id: 11, owner_employee_id: 1, parties: { name: 'Anand' } } },
      ],
    })
    const [rajan] = buildDayRows(EMPLOYEES, data, false)
    expect(rajan.changes).toBe(2) // quote_value + the stage move, not `created`
  })

  it('drops a stage row whose lead embed came back null under RLS', () => {
    const data = emptyData({
      stageChanges: [{ id: 5, changed_by: 1, lead_id: 99, stage: 'rfq', changed_at: '2026-08-10T07:00:00', leads: null }],
    })
    expect(buildDayRows(EMPLOYEES, data, false)[0].changes).toBe(0)
  })

  it('counts each touched lead once however many ways it was touched', () => {
    const data = emptyData({
      activities: [{ id: 1, employee_id: 1, activity_type: 'call', lead_id: 10, created_at: '2026-08-10T05:00:00', leads: lead(10, 'Kalsi') }],
      changes: [{ id: 2, changed_by: 1, lead_id: 10, field: 'quote_value', changed_at: '2026-08-10T06:00:00Z', leads: lead(10, 'Kalsi') }],
      stageChanges: [{ id: 5, changed_by: 1, lead_id: 10, stage: 'rfq', changed_at: '2026-08-10T07:00:00', leads: { id: 10, owner_employee_id: 1 } }],
      newLeads: [{ id: 10, created_by_employee_id: 1 }],
    })
    expect(buildDayRows(EMPLOYEES, data, false)[0].touched).toBe(1)
  })

  describe('the pending vs missed rule', () => {
    const data = emptyData({
      followUps: [
        { id: 1, assigned_to: 1, status: 'done', done_at: '2026-08-10T04:34:00', title: 'a' },
        { id: 2, assigned_to: 1, status: 'open', title: 'b' },
        { id: 3, assigned_to: 1, status: 'open', title: 'c' },
      ],
    })

    it('leaves an open follow-up PENDING while the day is still running', () => {
      const [rajan] = buildDayRows(EMPLOYEES, data, false)
      expect(rajan.done).toBe(1)
      expect(rajan.pending).toBe(2)
      expect(rajan.missed).toBe(0)
    })

    it('rolls pending into MISSED once the day has passed', () => {
      const [rajan] = buildDayRows(EMPLOYEES, data, true)
      expect(rajan.done).toBe(1)
      expect(rajan.pending).toBe(0)
      expect(rajan.missed).toBe(2)
    })
  })

  it('gives a zero-activity exec real zeros rather than dropping the row', () => {
    const [, preeti] = buildDayRows(EMPLOYEES, emptyData(), true)
    expect(preeti.total).toBe(0)
    expect(preeti.name).toBe('Preeti Bhalla')
  })
})

describe('buildDayTotals', () => {
  it('sums every column across execs', () => {
    const data = emptyData({
      activities: [
        { id: 1, employee_id: 1, activity_type: 'call', lead_id: 10, created_at: '2026-08-10T05:00:00', leads: lead(10, 'K') },
        { id: 2, employee_id: 2, activity_type: 'site_visit', lead_id: 11, created_at: '2026-08-10T06:00:00', leads: lead(11, 'A') },
      ],
    })
    const totals = buildDayTotals(buildDayRows(EMPLOYEES, data, false))
    expect(totals.total).toBe(2)
    expect(totals.calls).toBe(1)
    expect(totals.visits).toBe(1)
  })
})

describe('buildDayKpis', () => {
  const data = emptyData({
    activities: [
      { id: 1, employee_id: 1, activity_type: 'call', lead_id: 10, created_at: '2026-08-10T05:00:00', leads: lead(10, 'Kalsi') },
      { id: 2, employee_id: 1, activity_type: 'office_day', lead_id: null, created_at: '2026-08-10T06:00:00', leads: null },
    ],
    stageChanges: [
      { id: 5, changed_by: 1, lead_id: 12, stage: 'won', changed_at: '2026-08-10T07:00:00', leads: { id: 12, owner_employee_id: 1, order_value: 1460000, parties: { name: 'Khurana' } } },
    ],
    newLeads: [{ id: 20, created_by_employee_id: 1, quote_value: 264000 }],
  })

  it('breaks activities down by type, with everything else as "other"', () => {
    const [activities] = buildDayKpis(data, buildDayRows(EMPLOYEES, data, false), false)
    expect(activities.value).toBe('2')
    expect(activities.sub).toBe('1 calls · 0 visits · 1 other')
  })

  it('reports won deals with their value and the leads involved', () => {
    const won = buildDayKpis(data, buildDayRows(EMPLOYEES, data, false), false).find((k) => k.key === 'won')
    expect(won.value).toBe('1')
    expect(won.sub).toContain('₹14.6L')
    expect(won.sub).toContain('Khurana')
  })

  it('says "still open" today and "were due" for a past day', () => {
    const withFollowUps = emptyData({
      followUps: [
        { id: 1, assigned_to: 1, status: 'done', title: 'a' },
        { id: 2, assigned_to: 1, status: 'open', title: 'b' },
      ],
    })
    const live = buildDayKpis(withFollowUps, buildDayRows(EMPLOYEES, withFollowUps, false), false).find((k) => k.key === 'followups')
    expect(live.sub).toBe('2 due · 1 still open')
    expect(live.missedIsPending).toBe(true)

    const past = buildDayKpis(withFollowUps, buildDayRows(EMPLOYEES, withFollowUps, true), true).find((k) => k.key === 'followups')
    expect(past.sub).toBe('2 were due')
    expect(past.missed).toBe(1)
  })
})

describe('the New leads created / Deals won tiles and their popup', () => {
  const stamp = (id, creator, over = {}) => ({
    id,
    created_by_employee_id: creator,
    owner_employee_id: creator,
    source_type: 'scanning',
    current_stage: 'calling',
    created_at: `2026-08-10T0${id % 10}:00:00`,
    parties: { name: `Client ${id}` },
    sites: null,
    ...over,
  })
  const win = (id, owner, value, over = {}) => ({
    id,
    lead_id: 100 + id,
    stage: 'won',
    changed_by: owner,
    changed_at: `2026-08-10T0${id % 10}:30:00`,
    leads: { id: 100 + id, owner_employee_id: owner, order_value: value, quote_value: null, parties: { name: `Deal ${id}` } },
    ...over,
  })

  const data = emptyData({
    newLeads: [
      stamp(1, 1, { quote_value: 200000 }),
      stamp(2, 1, { quote_value: 400000, source_type: 'lixil_referral' }),
      stamp(3, 1),
      // Created by someone off the roster (a coordinator entering for a rep):
      // in no exec's column, so in neither the tile's count nor its popup.
      stamp(4, 99, { quote_value: 900000, owner_employee_id: 1 }),
    ],
    stageChanges: [win(1, 1, 1460000), win(2, 2, 500000), win(3, 1, null), { ...win(4, 1, 1), stage: 'presentation' }],
  })
  const rows = buildDayRows(EMPLOYEES, data, false)
  const tile = (key) => buildDayKpis(data, rows, false).find((k) => k.key === key)
  const panel = (key, over = {}) => buildDayTilePanel(key, { data, employees: EMPLOYEES, dateISO: '2026-08-10', ...over })

  it('makes only these two tiles clickable, and only when asked to', () => {
    expect(buildDayKpis(data, rows, false).some((k) => k.onClick)).toBe(false)
    const opened = []
    const kpis = buildDayKpis(data, rows, false, (key) => opened.push(key))
    expect(kpis.filter((k) => k.onClick).map((k) => k.key)).toEqual(['new_leads', 'won'])
    kpis.find((k) => k.key === 'new_leads').onClick()
    kpis.find((k) => k.key === 'won').onClick()
    expect(opened).toEqual(['new_leads', 'won'])
  })

  it('lists exactly the leads the tile counted, and quotes exactly what its sub-line quotes', () => {
    const p = panel('new_leads')
    expect(p.list.rows).toHaveLength(Number(tile('new_leads').value))
    expect(p.value).toBe(tile('new_leads').value)
    // 2 + 4 lakh — the coordinator-entered ₹9L lead is not in the count, so not in the quote either.
    expect(tile('new_leads').sub).toBe('₹6.0L quoted')
    expect(p.figures[0].value).toBe('₹6.0L')
    expect(p.figures).toHaveLength(4)
    expect(p.figures[3]).toMatchObject({ label: 'Not quoted yet', value: '1' })
    expect(p.list.rows.map((r) => r.leadId).sort()).toEqual([1, 2, 3])
  })

  it('lists exactly the wins the tile counted, valued the way the tile values them', () => {
    const p = panel('won')
    expect(p.list.rows).toHaveLength(Number(tile('won').value))
    expect(p.value).toBe('3')
    expect(p.figures[0].value).toBe('₹19.6L')
    expect(tile('won').sub).toContain('₹19.6L')
  })

  it('credits a new lead to its creator and a won deal to the lead owner', () => {
    const leadsBy = Object.fromEntries(panel('new_leads').people.rows.map((r) => [r.name, r.count]))
    expect(leadsBy).toEqual({ 'Rajan Sharma': 3 })
    expect(panel('new_leads').people.idle).toEqual(['Preeti Bhalla'])
    const wonBy = Object.fromEntries(panel('won').people.rows.map((r) => [r.name, r.count]))
    expect(wonBy).toEqual({ 'Rajan Sharma': 2, 'Preeti Bhalla': 1 })
    expect(panel('won').people.idle).toEqual([])
  })

  it('shows a deal with no value as a dash, counted as nothing, and says so', () => {
    const p = panel('won')
    const noValue = p.list.rows.find((r) => r.name === 'Deal 3')
    expect(noValue.value).toBe('—')
    expect(noValue.hasValue).toBe(false)
    // Counted as nothing in the total, left out of the average (₹19.6L / 2).
    expect(p.figures.find((s) => s.label === 'No value on file').value).toBe('1')
    expect(p.figures.find((s) => s.label === 'Average deal').value).toBe('₹9.8L')
    expect(p.figures).toHaveLength(4)
  })

  it('files a deal whose owner is not on the roster under "Someone else"', () => {
    const away = emptyData({ stageChanges: [win(1, 77, 100000)] })
    const p = buildDayTilePanel('won', { data: away, employees: EMPLOYEES, dateISO: '2026-08-10' })
    expect(p.people.rows.map((r) => [r.name, r.id])).toEqual([['Someone else', null]])
  })

  it('is a plain message, not an empty frame, when the tile reads 0', () => {
    const none = emptyData()
    for (const key of ['new_leads', 'won']) {
      const p = buildDayTilePanel(key, { data: none, employees: EMPLOYEES, dateISO: '2026-08-10' })
      expect(p.value).toBe('0')
      expect(p.figures).toEqual([])
      expect(p.list.rows).toEqual([])
      expect(p.list.empty).toBeTruthy()
    }
  })

  it('hides the per-person breakdown for a one-person view and names that person', () => {
    const p = panel('won', { employees: [RAJAN] })
    expect(p.people.show).toBe(false)
    expect(p.eyebrow).toBe('Rajan Sharma · Mon, 10 Aug')
  })

  it('says Today on today, and returns nothing for a key it does not know', () => {
    expect(panel('won', { dateISO: todayISO() }).eyebrow).toBe('Your team · Today')
    expect(panel('activities')).toBeNull()
  })

  it('puts the latest first', () => {
    expect(panel('new_leads').list.rows.map((r) => r.leadId)).toEqual([3, 2, 1])
  })
})

describe('buildDaySheetPanel', () => {
  const base = {
    employee: RAJAN,
    dateISO: '2026-08-10',
    isPast: true,
    changesUnavailable: false,
    changeLogStart: null,
    onReschedule: () => {},
  }

  it('merges log and stage changes into one time-ordered list', () => {
    const data = emptyData({
      changes: [
        { id: 2, changed_by: 1, lead_id: 11, field: 'quote_value', old_value: '610000', new_value: '840000', changed_at: '2026-08-10T09:36:00Z', leads: lead(11, 'Anand Builders') },
      ],
      stageChanges: [
        { id: 5, changed_by: 1, lead_id: 10, stage: 'rfq', changed_at: '2026-08-10T06:22:00', leads: { id: 10, owner_employee_id: 1, parties: { name: 'Kalsi Traders' } } },
      ],
      priorStages: [{ lead_id: 10, stage: 'calling', changed_at: '2026-08-01T06:00:00' }],
    })

    const panel = buildDaySheetPanel({ ...base, data })
    expect(panel.changeRows.map((r) => r.party)).toEqual(['Kalsi Traders', 'Anand Builders'])
    expect(panel.changeRows[0].oldStage.label).toBe('Calling')
    expect(panel.changeRows[1].oldText).toBe('₹6.1L')
    expect(panel.changeRows[1].newText).toBe('₹8.4L')
    expect(panel.changeCount).toBe(2)
  })

  it('uses the most recent prior stage when a lead has several', () => {
    // The query returns newest-first; the first one seen per lead wins.
    const map = priorStageMap([
      { lead_id: 10, stage: 'measurements', changed_at: '2026-08-09T00:00:00' },
      { lead_id: 10, stage: 'calling', changed_at: '2026-08-01T00:00:00' },
    ])
    expect(map.get(10)).toBe('measurements')
  })

  it('drops the worked-span clause entirely when nothing was logged', () => {
    const panel = buildDaySheetPanel({ ...base, data: emptyData() })
    expect(panel.note).not.toContain('logged')
    expect(panel.note).toContain('Sales Executive')
  })

  it('shows the logged span from first to last activity', () => {
    const data = emptyData({
      activities: [
        { id: 1, employee_id: 1, activity_type: 'call', lead_id: 10, created_at: '2026-08-10T11:10:00Z', leads: lead(10, 'K') },
        { id: 2, employee_id: 1, activity_type: 'call', lead_id: 11, created_at: '2026-08-10T03:42:00Z', leads: lead(11, 'A') },
      ],
    })
    // 03:42Z and 11:10Z — the earlier one must lead, regardless of fetch order.
    expect(buildDaySheetPanel({ ...base, data }).note).toMatch(/logged .+ – .+/)
    expect(buildDaySheetPanel({ ...base, data }).activities[0].party).toBe('A')
  })

  it('splits missed from completed only for a past day', () => {
    const data = emptyData({
      followUps: [
        { id: 1, assigned_to: 1, status: 'done', done_at: '2026-08-10T04:34:00', title: 'a', leads: lead(10, 'Gill Infra') },
        { id: 2, assigned_to: 1, status: 'open', title: 'b', leads: lead(11, 'Sandhu Steels') },
      ],
    })
    const past = buildDaySheetPanel({ ...base, data })
    expect(past.followUps.missedRows.map((r) => r.party)).toEqual(['Sandhu Steels'])
    expect(past.followUps.completedRows.map((r) => r.party)).toEqual(['Gill Infra'])

    const live = buildDaySheetPanel({ ...base, isPast: false, data })
    expect(live.followUps.missedRows).toEqual([])
    expect(live.followUps.pendingRows.map((r) => r.party)).toEqual(['Sandhu Steels'])
  })

  it('keeps only the first line of a note, with the rest available', () => {
    const data = emptyData({
      activities: [
        { id: 1, employee_id: 1, activity_type: 'site_visit', lead_id: 10, notes: 'Met Mr. Kalsi at the yard.\nSlab work starts next month.', created_at: '2026-08-10T06:00:00', leads: lead(10, 'Kalsi') },
      ],
    })
    const [row] = buildDaySheetPanel({ ...base, data }).activities
    expect(row.notes).toBe('Met Mr. Kalsi at the yard.')
    expect(row.more).toBe('Slab work starts next month.')
  })

  it('counts tomorrow\'s booked follow-ups and site visits', () => {
    const data = emptyData({
      tomorrowFollowUps: [
        { id: 1, assigned_to: 1, activity_type: 'site_visit', title: 'a' },
        { id: 2, assigned_to: 1, activity_type: 'call', title: 'b' },
        { id: 3, assigned_to: 2, activity_type: 'site_visit', title: 'not mine' },
      ],
    })
    const panel = buildDaySheetPanel({ ...base, data })
    expect(panel.tomorrow).toEqual({ followUps: 2, siteVisits: 1 })
  })
})

// A meeting someone went ALONG to on a colleague's lead. The owner's ruling
// (2026-12-23): it counts for them as well as for whoever logged it, shows with
// an "Accompanied" tag, and is named without a link. These pin all three.
describe('accompanied activities', () => {
  // Rajan (1) owns lead 10 and logged the meeting; Preeti (2) went along.
  // `logged` is Rajan's own row; `acc` is the same meeting as Preeti sees it
  // through accompanied_activities() (shaped by shapeAccompaniedRow).
  const logged = {
    id: 7, employee_id: 1, activity_type: 'client_meeting_old', lead_id: 10,
    notes: 'Negotiation', created_at: '2026-08-10T06:00:00', leads: lead(10, 'Kalsi'),
  }
  const acc = shapeAccompaniedRow({
    id: 7, activity_type: 'client_meeting_old', created_at: '2026-08-10T06:00:00',
    accompanied_by: 2, employee_id: 1, employee_name: 'Rajan Sharma',
    lead_id: 10, party_id: null, party_name: null,
    lead_party_name: 'Kalsi', site_nickname: null, site_locality: null, site_house_no: null,
  })
  const data = emptyData({ activities: [logged], accompanied: [acc] })
  const base = {
    data, dateISO: '2026-08-10', isPast: true, changesUnavailable: false, changeLogStart: null, onReschedule: () => {},
  }

  it('counts for both, and twice in the team total', () => {
    const [rajan, preeti] = buildDayRows(EMPLOYEES, data, true)
    expect(rajan.total).toBe(1)
    expect(preeti.total).toBe(1)
    expect(preeti.meetings).toBe(1)
    expect(preeti.touched).toBe(1)
    expect(preeti.firstActivityAt).not.toBeNull()
    expect(buildDayTotals([rajan, preeti]).total).toBe(2)
  })

  it('lists it on the colleague\'s day sheet, tagged, unlinked and counted', () => {
    const panel = buildDaySheetPanel({ ...base, employee: PREETI })
    expect(panel.activities).toHaveLength(1)
    const [row] = panel.activities
    expect(row.party).toBe('Kalsi')
    expect(row.leadId).toBeNull()
    expect(row.accompaniedWith).toBe('with Rajan Sharma')
    expect(row.notes).toBeNull()
    expect(panel.loggedCount).toBe(1)
    expect(panel.accompaniedCount).toBe(1)
    expect(panel.stats[0].value).toBe('1')
  })

  it('leaves the lead owner\'s own day sheet exactly as it was', () => {
    const panel = buildDaySheetPanel({ ...base, employee: RAJAN })
    expect(panel.activities).toHaveLength(1)
    expect(panel.activities[0].leadId).toBe(10)
    expect(panel.activities[0].accompaniedWith).toBeUndefined()
    expect(panel.accompaniedCount).toBe(0)
  })

  it('names an architect meeting by the architect when there is no lead', () => {
    const arch = shapeAccompaniedRow({
      id: 8, activity_type: 'architect_meeting', created_at: '2026-08-10T07:00:00',
      accompanied_by: 2, employee_id: 1, employee_name: 'Rajan Sharma',
      lead_id: null, party_id: 50, party_name: 'Ar. Mehta',
      lead_party_name: null, site_nickname: null, site_locality: null, site_house_no: null,
    })
    const panel = buildDaySheetPanel({ ...base, data: emptyData({ accompanied: [arch] }), employee: PREETI })
    expect(panel.activities[0].party).toBe('Ar. Mehta')
  })

  it('falls through leadName.js\'s chain for a lead with no party', () => {
    const bySite = shapeAccompaniedRow({
      id: 9, activity_type: 'site_visit', created_at: '2026-08-10T08:00:00',
      accompanied_by: 2, employee_id: 1, employee_name: 'Rajan Sharma',
      lead_id: 11, party_id: null, party_name: null,
      lead_party_name: null, site_nickname: 'Big plot', site_locality: 'Dugri', site_house_no: '450-D',
    })
    const panel = buildDaySheetPanel({ ...base, data: emptyData({ accompanied: [bySite] }), employee: PREETI })
    expect(panel.activities[0].party).toBe('Dugri, 450-D')
  })

  it('shows in the colleague\'s Today recap without a link', () => {
    const [entry] = buildSignificantEntries(PREETI, data)
    expect(entry.accompanied).toBe(true)
    expect(entry.leadId).toBeNull()
    expect(entry.text).toBe('Kalsi — old meeting')
    expect(entry.withText).toBe('with Rajan Sharma')
  })

  it('is harmless when the RPC is missing and `accompanied` never arrived', () => {
    const noField = emptyData({ activities: [logged] })
    delete noField.accompanied
    expect(buildDaySheetPanel({ ...base, data: noField, employee: PREETI }).activities).toHaveLength(0)
    expect(buildSignificantEntries(PREETI, noField)).toHaveLength(0)
  })
})

describe('buildBdmDayRows (Architect Network)', () => {
  const BDM = { id: 9, name: 'Neha Arora', role: 'business_development_manager' }
  const act = (id, type, over = {}) => ({ id, employee_id: 9, activity_type: type, created_at: '2026-09-24T05:00:00', lead_id: null, ...over })
  const data = emptyData({
    activities: [
      act(1, 'call'),
      act(2, 'architect_meeting', { party_id: 50 }),
      act(3, 'architect_meeting', { party_id: 50 }),
      act(4, 'client_meeting_new'),
      act(5, 'client_meeting_old'),
      act(6, 'office_day'),
      act(7, 'call', { employee_id: 1 }),
    ],
    newLeads: [
      { id: 100, created_by_employee_id: 9, joinery_received: true },
      { id: 101, created_by_employee_id: 9, joinery_received: false },
      { id: 102, created_by_employee_id: 9, joinery_received: null },
      { id: 103, created_by_employee_id: 1, joinery_received: true },
    ],
    followUps: [
      { id: 1, assigned_to: 9, status: 'done' },
      { id: 2, assigned_to: 9, status: 'open' },
      { id: 3, assigned_to: 9, status: 'cancelled' },
    ],
  })

  it('counts every meeting kind in one column and joineries as a subset of new leads', () => {
    const [row] = buildBdmDayRows([BDM], data, false)
    expect(row).toMatchObject({ total: 6, calls: 1, meetings: 4, newLeads: 3, joineries: 1, done: 1, pending: 1, missed: 0 })
  })

  it('turns an open follow-up into a miss only once the day is over', () => {
    const [row] = buildBdmDayRows([BDM], data, true)
    expect(row).toMatchObject({ done: 1, missed: 1, pending: 0 })
  })

  it('totals over its own keys', () => {
    const totals = buildDayTotals(buildBdmDayRows([BDM], data, false), BDM_DAY_SUM_KEYS)
    expect(totals).toEqual({ total: 6, calls: 1, meetings: 4, newLeads: 3, joineries: 1, done: 1, missed: 0, pending: 1 })
  })

  it('swaps the day sheet stats for BDM figures only when asked', () => {
    const args = { employee: BDM, data, dateISO: '2026-09-24', isPast: false, changesUnavailable: false, changeLogStart: null, onReschedule: () => {} }
    const bdm = buildDaySheetPanel({ ...args, bdmStats: true })
    expect(bdm.stats.map((s) => s.label)).toEqual(['Activities', 'Follow-ups', 'Meetings', 'New leads'])
    expect(bdm.stats[2].sub).toBe('1 architect met')
    expect(bdm.stats[3].sub).toBe('1 with joinery received')
    expect(buildDaySheetPanel(args).stats.map((s) => s.label)).toEqual(['Activities', 'Follow-ups', 'Leads touched', 'Sites visited'])
  })
})

describe('withSingleFollowUpNumber', () => {
  it('turns the Follow-ups split into one done number and leaves other tiles alone', () => {
    const kpis = [
      { key: 'activities', value: '9', sub: 'x' },
      { key: 'followups', value: null, done: 4, missed: 2, missedIsPending: true, sub: '6 due · 2 still open' },
    ]
    const out = withSingleFollowUpNumber(kpis)
    expect(out[0]).toBe(kpis[0])
    expect(out[1].value).toBe('4')
    expect(out[1].sub).toBe('6 due · 2 still open')
    expect(kpis[1].value).toBe(null)
  })
})
