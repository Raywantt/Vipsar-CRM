import { useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { useCachedQuery } from '../hooks/useCachedQuery'
import TodayGreetingHeader from '../components/TodayGreetingHeader'
import TechnicalQueueCard from '../components/TechnicalQueueCard'
import { DayKpiStrip } from '../components/DayReviewHeader'
import DrilldownPanel from '../components/DrilldownPanel'
import { buildRfqPanel } from '../lib/rfqDeskPanels'
import { useProductMap } from '../hooks/useProductMap'
import { fetchMyTechnicalDecisions } from '../lib/rfqQueries'
import { monthStart, technicalMonthStats } from '../lib/rfqDesk'

// The Production Executive's Today (RFQ-DESK.md Step 4) — Harjot's whole
// working screen. Top to bottom:
//   * the greeting bar, which carries "An RFQ you approved was sent back"
//     (RfqUpdatesCard's rfq_bounced alerts, mounted inside the header like
//     every Today line);
//   * a slim "this month" strip of their own figures (owner's ruling,
//     2026-10-06 — Q8: a strip on Today, the full figures stay on the owner's
//     RFQ Desk, Step 7);
//   * the review queue.
// Brand v2 (screen 5, 2026-12; replaces the old one-column ruling): the
// owner asked for the full width. Desktop: the queue on the left, the month
// card on the right with its four tiles stacked. Phone: the queue first, the
// month card last. Rows and buttons are estimation's (section 37, .vip-e2);
// .vip-p2 only adds this page's two-column frame.
function ProductionToday() {
  useBrandV2Page()
  const { employee } = useAuth()
  return (
    <div className="vip-wide vip-pad-fab-overhang vip-t2 vip-e2 vip-p2">
      <TodayGreetingHeader employee={employee} />
      <div className="vip-p2-cols">
        <TechnicalQueueCard viewer={employee} />
        <TechnicalMonthStrip employee={employee} />
      </div>
    </div>
  )
}

// Four numbers, the Day Review's KPI tiles (2-up on a phone, one column in
// the side card from 1024px). Counted from the RFQs themselves (technicalMonthStats), so an
// approval made this morning is in it as soon as the queue drops the row. Each
// tile opens its popup (owner's ruling, 2026-10-06 — rfqDeskPanels.js); the
// "Typical check" tile reads the popup's own figure, working time with Sundays
// out, so the two can't disagree.
function TechnicalMonthStrip({ employee }) {
  const [panel, setPanel] = useState(null)
  const productMap = useProductMap()
  const now = new Date()
  const sinceISO = monthStart(now).toISOString()
  // The key carries the month, so the strip starts a new month on its own.
  const query = useCachedQuery(
    ['desk', 'my-technical-month', employee?.id, sinceISO],
    () => fetchMyTechnicalDecisions(employee.id, sinceISO),
    { enabled: Boolean(employee?.id) }
  )
  const result = query.result
  const rows = useMemo(() => (result && !result.error ? result.data ?? [] : null), [result])
  const stats = useMemo(
    () => (rows ? technicalMonthStats(rows, employee?.id, new Date(sinceISO)) : null),
    [rows, employee?.id, sinceISO]
  )

  // An additive strip: if it can't load, it isn't there — the queue is the
  // part that matters, and the header pill already says "Not updated".
  if (!stats) return null

  const month = now.toLocaleDateString('en-IN', { month: 'long' })
  const ctx = { range: { start: new Date(sinceISO), end: now }, rangeLabel: `in ${month}`, employeeId: employee?.id, productMap }
  const open = (focus) => () => setPanel(buildRfqPanel({ focus, rows, ctx, eyebrow: `${month} · your checks` }))
  const check = buildRfqPanel({ focus: 'myCheck', rows, ctx, eyebrow: '' })
  const tiles = [
    { key: 'approved', label: 'Approved', value: stats.approved, sub: 'RFQs', onClick: open('myApproved') },
    { key: 'sentBack', label: 'Sent back', value: stats.sentBack, sub: 'to the exec', onClick: open('mySentBack') },
    {
      key: 'bounced',
      label: 'Sent back later',
      value: stats.bounced,
      sub: 'by estimation, after you approved',
      // A bounce is the miss the owner wants visible (RFQ-DESK.md §3). Rust
      // when above 0, the same colour as a late RFQ (owner's pick, 2026-12;
      // was amber).
      color: stats.bounced > 0 ? 'var(--vip-v2-pace)' : undefined,
      onClick: open('myBounced'),
    },
    {
      key: 'check',
      label: 'Typical check',
      value: check.value,
      sub: check.value === '—' ? 'nothing checked yet' : 'raised → your decision',
      onClick: open('myCheck'),
    },
  ]

  return (
    <>
      <DrilldownPanel panel={panel} onClose={() => setPanel(null)} />
      <section className="vip-t2-card vip-t2-hero vip-e2-month vip-p2-month" aria-label={`${month} so far`}>
        <div className="vip-t2-hero-done-label">{month} so far</div>
        <DayKpiStrip kpis={tiles} />
      </section>
    </>
  )
}

export default ProductionToday
