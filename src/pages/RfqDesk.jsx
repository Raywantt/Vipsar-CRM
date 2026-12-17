import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { usePersistedFilterState } from '../hooks/usePersistedFilterState'
import { usePeriodOffset } from '../hooks/usePeriodOffset'
import { useCachedQuery } from '../hooks/useCachedQuery'
import DateRangeSelector from '../components/DateRangeSelector'
import RfqQueueRow from '../components/RfqQueueRow'
import ShowMoreRows from '../components/ShowMoreRows'
import { DayKpiStrip } from '../components/DayReviewHeader'
import DrilldownPanel from '../components/DrilldownPanel'
import { LaIcon } from '../components/LogActivityIcons'
import { buildRfqPanel } from '../lib/rfqDeskPanels'
import { useProductMap } from '../hooks/useProductMap'
import { fetchRfqDeskLive, fetchRfqDeskPeriod } from '../lib/rfqQueries'
import {
  RFQ_LANES,
  bouncedAfterApproval,
  buildRfqLanes,
  priceRevisionSummary,
  rfqVolume,
  sendBacksByExec,
  shareLabel,
  turnaroundByStep,
  turnaroundLabel,
  waitingOnExec,
} from '../lib/rfqDeskReport'
import { RFQ_WAIT_LIMITS, revisionLabel, rfqLeadName } from '../lib/rfqDesk'
import { rangeForPreset, rangeLabelFor } from '../lib/dateRanges'
import { todayISO } from '../lib/followupDates'
import { parseTimestamp } from '../lib/dbTime'
import { errorMessage } from '../lib/errorMessage'

// The owner's RFQ Desk (/rfq-desk, RFQ-DESK.md Step 7) — owner only
// (canSeeRfqDesk); a sidebar link and a tile on the owner's Dashboard.
//
// Owner's rulings, 2026-10-06 (§3 "Step 7 rulings"): ONE page — the live lanes
// (technical check | estimation | With Lixil, side by side from 1024px,
// stacked on a phone) and "Sent back, waiting on the exec" on top, then the
// Dashboard's date range (its own memory here, Month by default) and the
// period figures. VIEW ONLY: rows open the lead; acting stays on Lead Detail's
// RFQs card and the desk's own Today. Every figure is rfqDeskReport.js's.
//
// Every figure under "Over the period" opens a breakdown popup (owner's
// ruling, 2026-10-06 — rfqDeskPanels.js): the strip tiles, each turnaround
// row, each send-back row, and the cards' "Details ›". The lanes don't — a
// lane already is its list.
//
// Brand v2 (screen 13, 2026-12; canvas "RFQ desk · phone 1 / 2" and "desktop",
// wrapper .vip-rd on top of .vip-e2's rows). A phone shows ONE lane at a time
// behind a three-way switch (the lane cards are hidden with CSS, not unmounted,
// so each keeps its own "+N more"); from 1024px all three sit side by side and
// the switch goes. The two tables are one set of <table> markup: from 1024px a
// table, below it each row is a small card (CSS only, data-label on each cell).

const STORAGE_KEY = 'vip-filters:rfq-desk'
const LANE_ROWS = 5
const MORE_STEP = 10

function firstName(embed) {
  return embed?.name?.trim().split(/\s+/)[0] ?? null
}

// "6 Oct" — the day of a send-back.
function shortDay(value) {
  const d = parseTimestamp(value)
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null
}

// What each lane's colours mean, under its title — the owner reads three
// different clocks side by side.
function laneHint(status) {
  const limits = RFQ_WAIT_LIMITS[status]
  return limits ? `Nearly late from ${limits.warn} working ${limits.warn === 1 ? 'day' : 'days'}, late from ${limits.late}` : null
}

// The phone's lane switch says "Technical", the card itself "Technical check".
const TAB_LABEL = { 'Technical check': 'Technical' }

function Lane({ lane, rows, loading, active }) {
  const [shown, setShown] = useState(LANE_ROWS)
  return (
    <section
      className={`vip-t2-card vip-rd-lane${active ? '' : ' vip-rd-lane-off'}`}
      aria-labelledby={`vip-rfqdesk-lane-${lane.key}`}
    >
      <div className="vip-t2-card-head vip-rd-lane-head">
        <div className="vip-t2-card-title-wrap">
          <h2 id={`vip-rfqdesk-lane-${lane.key}`} className="vip-t2-card-title">
            {lane.title}
          </h2>
          {!loading && <span className="vip-t2-count">{rows.length}</span>}
        </div>
      </div>
      <p className="vip-rd-hint">{laneHint(lane.key)}</p>
      {loading ? (
        <p className="vip-empty vip-rd-empty">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="vip-empty vip-rd-empty">Nothing waiting.</p>
      ) : (
        <div className="vip-rfq-rows">
          {rows.slice(0, shown).map((rfq) => (
            <RfqQueueRow key={rfq.id} rfq={rfq} />
          ))}
          <ShowMoreRows shown={shown} total={rows.length} noun="RFQs" onShowMore={() => setShown((n) => n + MORE_STEP)} />
        </div>
      )}
    </section>
  )
}

function sentBackNote(rfq) {
  const by = firstName(rfq.sender)
  const step = rfq.sent_back_from === 'estimation' ? 'estimation' : 'the technical check'
  const who = by ? `Sent back by ${by} (${step})` : `Sent back by ${step}`
  return rfq.send_back_note?.trim() ? `${who}: “${rfq.send_back_note.trim()}”` : `${who} — no note`
}

// "Sent back, waiting on the exec: N ›" — a line under the lanes that opens
// in place into the RFQs themselves.
function WaitingOnExec({ rows, loading }) {
  const [open, setOpen] = useState(false)
  const count = rows.length
  return (
    <section className="vip-t2-card vip-rfqdesk-sentback">
      <button
        type="button"
        className="vip-rfqdesk-sentback-btn"
        aria-expanded={open}
        disabled={loading || count === 0}
        onClick={() => setOpen((v) => !v)}
      >
        <span>Sent back, waiting on the exec</span>
        <span className="vip-rfqdesk-sentback-count">
          {loading ? '…' : count}
          {count > 0 && <span aria-hidden="true">{open ? ' ▾' : ' ›'}</span>}
        </span>
      </button>
      {open && count > 0 && (
        <div className="vip-rfq-rows">
          {rows.map((rfq) => (
            <RfqQueueRow key={rfq.id} rfq={rfq} note={sentBackNote(rfq)} />
          ))}
        </div>
      )}
    </section>
  )
}

function TurnaroundCard({ steps, rangeLabel, onOpen }) {
  return (
    <section className="vip-t2-card" aria-labelledby="vip-rfqdesk-turn">
      <div className="vip-t2-card-head">
        <h2 id="vip-rfqdesk-turn" className="vip-t2-card-title">
          Turnaround
        </h2>
      </div>
      <p className="vip-rd-hint">
        Steps finished {rangeLabel}. Working time — Sundays don't count; under a day reads in hours.
      </p>
      <div className="vip-rfqdesk-table-wrap">
        <table className="vip-rfqdesk-table vip-rd-table vip-rd-table-turn">
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col">Typical</th>
              <th scope="col">Slowest 1 in 10</th>
              <th scope="col">RFQs</th>
              <th scope="col" className="vip-rd-go-col">
                <span className="vip-sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {steps.map((s) => (
              <tr
                key={s.key}
                className={s.key === 'endToEnd' ? 'vip-rfqdesk-total vip-rfqdesk-click' : 'vip-rfqdesk-click'}
                onClick={() => onOpen(`turnaround:${s.key}`)}
              >
                <th scope="row">
                  <button type="button" className="vip-rfqdesk-rowbtn" onClick={(e) => { e.stopPropagation(); onOpen(`turnaround:${s.key}`) }}>
                    {s.label}
                  </button>
                  <span className="vip-rfqdesk-sub">{s.span}</span>
                </th>
                <td data-label="Typical">{turnaroundLabel(s.medianMs)}</td>
                <td data-label="Slowest 1 in 10">{turnaroundLabel(s.slowMs)}</td>
                <td data-label="RFQs">{s.count}</td>
                <td className="vip-rd-go" aria-hidden="true">
                  <LaIcon name="chev" size={16} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function SendBacksCard({ rows, rangeLabel, onOpen }) {
  return (
    <section className="vip-t2-card" aria-labelledby="vip-rfqdesk-sb">
      <div className="vip-t2-card-head">
        <h2 id="vip-rfqdesk-sb" className="vip-t2-card-title">
          Send-backs by exec
        </h2>
        {rows.length > 0 && (
          <button type="button" className="vip-t2-link vip-rd-link" onClick={() => onOpen('sentBack', { step: 'sent_back' })}>
            Details ›
          </button>
        )}
      </div>
      <p className="vip-rd-hint">
        Of the RFQs each exec raised {rangeLabel}. One still with the desk may yet be sent back.
      </p>
      {rows.length === 0 ? (
        <p className="vip-empty vip-rd-empty">No RFQs raised {rangeLabel}.</p>
      ) : (
        <div className="vip-rfqdesk-table-wrap">
          <table className="vip-rfqdesk-table vip-rd-table vip-rd-table-sb">
            <thead>
              <tr>
                <th scope="col">Exec</th>
                <th scope="col">Raised</th>
                <th scope="col" title="Sent back by the technical check">
                  Technical
                </th>
                <th scope="col" title="Sent back by estimation">
                  Estimation
                </th>
                <th scope="col">Share</th>
                <th scope="col" className="vip-rd-go-col">
                  <span className="vip-sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id ?? 'unknown'}
                  className={r.sentBack === 0 ? 'vip-rfqdesk-muted vip-rfqdesk-click' : 'vip-rfqdesk-click'}
                  onClick={() => onOpen('raised', { exec: r.id != null ? String(r.id) : '' })}
                >
                  <th scope="row">
                    {r.id != null ? (
                      <Link to={`/employees/${r.id}`} onClick={(e) => e.stopPropagation()}>
                        {r.name}
                      </Link>
                    ) : (
                      r.name
                    )}
                  </th>
                  <td data-label="Raised">{r.raised}</td>
                  <td data-label="Technical">{r.technical || '—'}</td>
                  <td data-label="Estimation">{r.estimation || '—'}</td>
                  <td className="vip-rd-share">
                    <button
                      type="button"
                      className="vip-rfqdesk-rowbtn"
                      aria-label={`${r.name}'s RFQs`}
                      onClick={(e) => { e.stopPropagation(); onOpen('raised', { exec: r.id != null ? String(r.id) : '' }) }}
                    >
                      {shareLabel(r.sentBack, r.raised)}
                    </button>
                  </td>
                  <td className="vip-rd-go" aria-hidden="true">
                    <LaIcon name="chev" size={16} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

// The technical check's misses: approved, then sent back by estimation.
function BouncedCard({ bounced, rangeLabel, onOpen }) {
  const [shown, setShown] = useState(5)
  const { list, approved } = bounced
  return (
    <section className="vip-t2-card" aria-labelledby="vip-rfqdesk-bounce">
      <div className="vip-t2-card-head">
        <h2 id="vip-rfqdesk-bounce" className="vip-t2-card-title">
          Sent back after approval
        </h2>
        <span className="vip-rfqdesk-head-end">
          <span className={list.length ? 'vip-t2-count vip-rd-count-warn' : 'vip-t2-count vip-rd-count-quiet'}>{list.length}</span>
          {list.length > 0 && (
            <button type="button" className="vip-t2-link vip-rd-link" onClick={() => onOpen('bounced')}>
              Details ›
            </button>
          )}
        </span>
      </div>
      <p className="vip-rd-hint">
        Approved at the technical check, then sent back by estimation — {list.length} of {approved} approved{' '}
        {rangeLabel}.
      </p>
      {list.length === 0 ? (
        <p className="vip-empty vip-rd-empty">None {rangeLabel}.</p>
      ) : (
        <div className="vip-rfq-rows">
          {list.slice(0, shown).map((r) => (
            <div key={r.id} className="vip-rfq-row vip-rfq-qrow">
              <div className="vip-rfq-qrow-head">
                <Link to={`/leads/${r.lead_id}`} className="vip-rfq-qrow-lead">
                  {rfqLeadName(r)}
                </Link>
                <span className="vip-rfq-facts">{shortDay(r.sent_back_at)}</span>
              </div>
              <div className="vip-rfq-qrow-meta">
                <span className="vip-rfq-rev">{revisionLabel(r)}</span>
                <span className="vip-rfq-facts">
                  {[r.raised_by?.name, firstName(r.approver) && `approved by ${firstName(r.approver)}`]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <div className="vip-rfq-facts">{sentBackNote(r)}</div>
            </div>
          ))}
          <ShowMoreRows shown={shown} total={list.length} noun="RFQs" onShowMore={() => setShown((n) => n + MORE_STEP)} />
        </div>
      )}
    </section>
  )
}

function PriceRevisionsCard({ summary, rangeLabel, onOpen }) {
  const rows = [
    ['Started', summary.started],
    ['Quoted', summary.quoted],
    ['Still with the desk or Lixil', summary.open],
    ['Withdrawn', summary.withdrawn],
  ]
  return (
    <section className="vip-t2-card" aria-labelledby="vip-rfqdesk-pr">
      <div className="vip-t2-card-head">
        <h2 id="vip-rfqdesk-pr" className="vip-t2-card-title">
          Price revisions
        </h2>
        {summary.started > 0 && (
          <button type="button" className="vip-t2-link vip-rd-link" onClick={() => onOpen('priceRevisions')}>
            Details ›
          </button>
        )}
      </div>
      <p className="vip-rd-hint">Re-quotes started when Lixil changed its prices, {rangeLabel}, and where each is now.</p>
      <div className="vip-rfqdesk-kv">
        {rows.map(([label, value]) => (
          <div key={label} className="vip-rfqdesk-kv-row">
            <span>{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
    </section>
  )
}

function RfqDesk() {
  useBrandV2Page()
  const [panel, setPanel] = useState(null)
  const [laneTab, setLaneTab] = useState(RFQ_LANES[0].key) // phone only: which lane shows
  const productMap = useProductMap()

  // ---- Right now ----
  const liveQuery = useCachedQuery(['rfq-desk', 'live'], fetchRfqDeskLive)
  const live = liveQuery.result
  const liveLoading = live === undefined
  const liveError = live?.error ? errorMessage(live.error) : null
  const liveRows = useMemo(() => (live && !live.error ? live.data.rows : []), [live])
  const lanes = useMemo(() => buildRfqLanes(liveRows), [liveRows])
  const waiting = useMemo(
    () => (live && !live.error ? waitingOnExec(live.data.rows, live.data.later) : []),
    [live]
  )

  // ---- The period ----
  const [preset, setPreset] = usePersistedFilterState(STORAGE_KEY, 'preset', 'month')
  const [customStart, setCustomStart] = usePersistedFilterState(STORAGE_KEY, 'customStart', todayISO())
  const [customEnd, setCustomEnd] = usePersistedFilterState(STORAGE_KEY, 'customEnd', todayISO())
  const { offset, setOffset, onPresetChange } = usePeriodOffset(preset, setPreset, STORAGE_KEY)
  const range = rangeForPreset(preset, customStart, customEnd, offset)
  const rangeLabel = rangeLabelFor(preset, offset, range)
  const rangeKey = range ? `${range.start.toISOString()}|${range.end.toISOString()}` : null

  const periodQuery = useCachedQuery(['rfq-desk', 'period', rangeKey], () => fetchRfqDeskPeriod(range), {
    enabled: Boolean(rangeKey),
  })
  const period = periodQuery.result
  const periodError = period?.error ? errorMessage(period.error) : null
  const figures = useMemo(() => {
    if (!period || period.error || !range) return null
    const rows = period.data ?? []
    const sendBacks = sendBacksByExec(rows, range)
    return {
      volume: rfqVolume(rows, range),
      steps: turnaroundByStep(rows, range),
      sendBacks,
      sentBackTotal: sendBacks.reduce((s, r) => s + r.sentBack, 0),
      bounced: bouncedAfterApproval(rows, range),
      priceRevisions: priceRevisionSummary(rows, range),
    }
    // rangeKey stands for range — a new object every render.
  }, [period, rangeKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Opens the popup for one figure, over the same rows the figure counts.
  function openPanel(focus, initial = {}) {
    if (!figures || !period?.data) return
    setPanel(
      buildRfqPanel({
        focus,
        rows: period.data,
        ctx: { range, rangeLabel, approvedCount: figures.bounced.approved, productMap },
        initial,
        eyebrow: `RFQ Desk · ${rangeLabel}`,
      })
    )
  }

  const kpis = figures
    ? [
        {
          key: 'raised',
          label: 'RFQs raised',
          value: figures.volume.raised,
          sub: `${figures.volume.fresh} fresh · ${figures.volume.revised} ${figures.volume.revised === 1 ? 'revision' : 'revisions'}`,
          onClick: () => openPanel('raised'),
        },
        { key: 'quotes', label: 'Quotes received', value: figures.volume.quotes, sub: 'from Lixil', onClick: () => openPanel('quotes') },
        {
          key: 'sentBack',
          label: 'Sent back',
          value: figures.sentBackTotal,
          sub: figures.volume.raised ? `${shareLabel(figures.sentBackTotal, figures.volume.raised)} of RFQs raised` : 'of RFQs raised',
          onClick: () => openPanel('sentBack', { step: 'sent_back' }),
        },
        {
          key: 'price',
          label: 'Price revisions',
          value: figures.volume.priceRevisions,
          sub: 'Lixil price changes',
          onClick: () => openPanel('priceRevisions'),
        },
      ]
    : null

  return (
    <div className="vip-wide vip-t2 vip-e2 vip-rd">
      <DrilldownPanel panel={panel} onClose={() => setPanel(null)} />
      <div className="vip-report-section">Right now</div>
      {liveError && (
        <p className="vip-error" role="alert">
          Couldn't load the queues: {liveError}
        </p>
      )}
      <div className="vip-seg vip-e2-seg vip-rd-tabs" role="group" aria-label="Show lane">
        {RFQ_LANES.map((lane) => (
          <button
            key={lane.key}
            type="button"
            className={`vip-seg-btn${laneTab === lane.key ? ' vip-active' : ''}`}
            aria-pressed={laneTab === lane.key}
            onClick={() => setLaneTab(lane.key)}
          >
            {TAB_LABEL[lane.title] ?? lane.title}
            <span className="vip-t2-count">{liveLoading ? '…' : (lanes[lane.key] ?? []).length}</span>
          </button>
        ))}
      </div>
      <div className="vip-rfqdesk-lanes">
        {RFQ_LANES.map((lane) => (
          <Lane key={lane.key} lane={lane} rows={lanes[lane.key] ?? []} loading={liveLoading} active={laneTab === lane.key} />
        ))}
      </div>
      <WaitingOnExec rows={waiting} loading={liveLoading} />

      <div className="vip-report-section">Over the period</div>
      <DateRangeSelector
        preset={preset}
        onPresetChange={onPresetChange}
        customStart={customStart}
        customEnd={customEnd}
        onCustomStartChange={setCustomStart}
        onCustomEndChange={setCustomEnd}
        offset={offset}
        onOffsetChange={setOffset}
      />

      {!range ? (
        <p className="vip-empty">Pick both dates to see this range.</p>
      ) : periodError ? (
        <p className="vip-error" role="alert">
          Couldn't load the figures: {periodError}
        </p>
      ) : !figures ? (
        <p className="vip-empty">Loading…</p>
      ) : (
        <>
          <section className="vip-t2-card vip-t2-hero vip-rd-tiles" aria-label="Over the period, in numbers">
            <div className="vip-t2-hero-done">
              <DayKpiStrip kpis={kpis} />
            </div>
          </section>
          <div className="vip-report-grid vip-rd-grid">
            <TurnaroundCard steps={figures.steps} rangeLabel={rangeLabel} onOpen={openPanel} />
            <SendBacksCard rows={figures.sendBacks} rangeLabel={rangeLabel} onOpen={openPanel} />
            <BouncedCard bounced={figures.bounced} rangeLabel={rangeLabel} onOpen={openPanel} />
            <PriceRevisionsCard summary={figures.priceRevisions} rangeLabel={rangeLabel} onOpen={openPanel} />
          </div>
        </>
      )}
    </div>
  )
}

export default RfqDesk
