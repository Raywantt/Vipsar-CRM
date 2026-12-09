import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { useCanExportLeads } from '../hooks/useCanExportLeads'
import DonutChart from './DonutChart'
import LeadExportPanel from './LeadExportPanel'
import { LaIcon } from './LogActivityIcons'
import FollowUpList from './FollowUpList'
import EmployeeLink from './EmployeeLink'
import BdmChip from './BdmChip'
import { createFollowUp } from '../lib/followUpQueries'
import { errorMessage } from '../lib/errorMessage'
import { todayISO, toISODate } from '../lib/followupDates'
import ShowMoreRows from './ShowMoreRows'
import ActivityLogRow from './ActivityLogRow'
import { LEAD_STAGE_OPTIONS, stageLabel } from '../lib/leadStageOptions'
import { canOpenEmployeeProfiles } from '../lib/roles'
import { sourceColor } from '../lib/leadSources'
import { useOfficeDirectory } from '../hooks/useOfficeDirectory'
import { createOfficeScope, officeChipLabel, officeChoices, OFFICE_ALL } from '../lib/officeScope'

// Chunk size for ShowMoreRows in every drill-down body below that renders an
// otherwise-unbounded list (a Needs Attention bucket, every lead at one
// pipeline stage, every forecast-eligible lead) — these are already the
// deepest view DrilldownPanel offers, so unlike ClosureForecastCard's own
// "+N more · View all" there's nowhere further to send the rest.
const ROW_CHUNK = 40

// Slide-over drill-down reused by every clickable Dashboard metric — the KPI
// row, heatmap cells, Funnel/Pipeline, Leads by source, Why we lose, and each
// Needs Attention row. `panel` is one of the shapes built in
// src/lib/drilldownBuilders.js (or src/lib/attention.js for `ageing`) keyed
// by `panel.kind`. Presentational only — no verdict/narrative section exists
// here on purpose.
function StatsGrid({ stats }) {
  if (!stats?.length) return null
  return (
    <div className="vip-dd-stats">
      {stats.map((s) => (
        <div key={s.label} className="vip-dd-stat">
          <div className="vip-dd-stat-label">{s.label}</div>
          <div className="vip-dd-stat-value" style={{ color: s.color }}>
            {s.value}
          </div>
          <div className="vip-dd-stat-sub">{s.sub}</div>
        </div>
      ))}
    </div>
  )
}

function LogBody({ panel }) {
  return (
    <div className="vip-dd-section-stack">
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Logging rhythm · last 20 working days</div>
          <div className="vip-dd-hint">pale = nothing logged</div>
        </div>
        <div className="vip-dd-rhythm">
          {panel.rhythm.map((d, i) => (
            <span
              key={i}
              title={d.tip}
              className={d.filled ? 'vip-dd-rhythm-bar vip-dd-rhythm-filled' : 'vip-dd-rhythm-bar'}
              style={{ height: d.h }}
            />
          ))}
        </div>
        <div className="vip-dd-rhythm-range">
          <span>{panel.rhythmFrom}</span>
          <span>{panel.rhythmTo}</span>
        </div>
      </div>

      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">{panel.logTitle}</div>
        </div>
        {panel.log.length === 0 ? (
          <p className="vip-empty">Nothing logged in this window.</p>
        ) : (
          panel.log.map((l) => (
            <div key={l.id} className="vip-dd-log-row">
              <div className="vip-dd-log-when">
                <span>{l.date}</span>
                <span className="vip-dd-log-time">{l.time}</span>
              </div>
              <div className="vip-dd-log-main">
                <div className="vip-dd-log-head">
                  <span className="vip-dd-log-party">{l.party}</span>
                  {l.stage && <span className={l.chipClass}>{l.stage}</span>}
                </div>
                {l.whatTheyDid && (
                  <div className="vip-dd-log-notes vip-office-did">
                    <span className="vip-office-label">What they did:</span> {l.whatTheyDid}
                  </div>
                )}
                {l.notes && (
                  <div className="vip-dd-log-notes">
                    {l.whatTheyDid && <span className="vip-office-label">Notes: </span>}
                    {l.notes}
                  </div>
                )}
              </div>
              {l.meta && <div className="vip-dd-log-meta">{l.meta}</div>}
            </div>
          ))
        )}
      </div>
    </div>
  )
}

const SWIPE_ACTION_W = 78 // px per action button, matches .vip-dd-age-action
const SWIPE_OPEN_X = SWIPE_ACTION_W * 2
const SWIPE_OPEN_THRESHOLD = 0.4 // README: "snap-back on release under 40% travel"

function AgeRowContent({ r }) {
  return (
    <>
      <span className="vip-dd-age-bar" style={{ background: r.color ?? 'var(--vip-lost)' }} />
      <span className="vip-dd-age-main">
        <span className="vip-dd-age-head">
          <span className="vip-dd-age-party">{r.party}</span>
          <span className={r.chipClass}>{r.stage}</span>
          <BdmChip bdmEmployeeId={r.bdmEmployeeId} />
        </span>
        <span className="vip-dd-age-last">{r.last}</span>
      </span>
      <span className="vip-dd-age-side">
        <span className="vip-dd-age-days">{r.age}</span>
        <span className="vip-dd-age-value">{r.value}</span>
      </span>
      <span className="vip-dd-age-owner">
        <span className="vip-dd-avatar vip-dd-avatar-sm">{r.initials}</span>
        <EmployeeLink id={r.ownerId} name={r.owner} />
      </span>
    </>
  )
}

// Today's work-queue drill-down only (panel.queueActions, see
// buildAgeingPanel) — a row you can drag left to reveal Log call/Set date,
// or tap (without dragging) to open the lead like a plain ageing row does.
// Touch/mouse position tracked in local state rather than a library; no
// drag library is used anywhere in this app (see CLAUDE.md's Conventions).
function SwipeAgeRow({ r, onLogCall, onRequestDate, busy, message, allowLogCall = true }) {
  const [dragX, setDragX] = useState(0)
  const [open, setOpen] = useState(false)
  const [startX, setStartX] = useState(null)
  const [dragged, setDragged] = useState(false)

  function pointerX(e) {
    return e.touches ? e.touches[0].clientX : e.clientX
  }

  function handleStart(e) {
    setStartX(pointerX(e))
    setDragged(false)
  }

  function handleMove(e) {
    if (startX == null) return
    const delta = pointerX(e) - startX
    if (Math.abs(delta) > 6) setDragged(true)
    const base = open ? -SWIPE_OPEN_X : 0
    setDragX(Math.max(-SWIPE_OPEN_X, Math.min(0, base + delta)))
  }

  function handleEnd() {
    if (startX == null) return
    const shouldOpen = Math.abs(dragX) > SWIPE_OPEN_X * SWIPE_OPEN_THRESHOLD
    setOpen(shouldOpen)
    setDragX(shouldOpen ? -SWIPE_OPEN_X : 0)
    setStartX(null)
  }

  function handleRowClick(e) {
    if (dragged) {
      e.preventDefault()
      return
    }
    if (open) {
      e.preventDefault()
      setOpen(false)
      setDragX(0)
    }
  }

  return (
    <div className="vip-dd-age-swipe">
      <div className="vip-dd-age-actions">
        {/* Withheld on a supervisor's team queue: this inserts an activity
            crediting the CLICKER, which on someone else's lead would put a
            manager's name on their rep's call. "Set date" beside it is
            different in kind — it creates a follow-up assigned to the lead's
            OWNER, which is exactly what a supervisor nudging a rep means. */}
        {allowLogCall && (
          <button
            type="button"
            className="vip-dd-age-action vip-dd-age-action-call"
            disabled={busy}
            onClick={async () => {
              await onLogCall(r)
              setOpen(false)
              setDragX(0)
            }}
          >
            Log call
          </button>
        )}
        <button
          type="button"
          className="vip-dd-age-action vip-dd-age-action-date"
          onClick={() => {
            onRequestDate(r)
            setOpen(false)
            setDragX(0)
          }}
        >
          Set date
        </button>
      </div>
      <Link
        to={`/leads/${r.leadId}`}
        className="vip-dd-age-row vip-dd-age-row-swipe"
        style={{ transform: `translateX(${dragX}px)`, transition: startX == null ? 'transform .18s ease' : 'none' }}
        onMouseDown={handleStart}
        onMouseMove={(e) => e.buttons === 1 && handleMove(e)}
        onMouseUp={handleEnd}
        onMouseLeave={() => startX != null && handleEnd()}
        onTouchStart={handleStart}
        onTouchMove={handleMove}
        onTouchEnd={handleEnd}
        onClick={handleRowClick}
      >
        <AgeRowContent r={r} />
      </Link>
      {message && <div className="vip-dd-age-msg">{message}</div>}
    </div>
  )
}

// Owner dropdown + stage chips, shared by the follow-up gap popup and every
// other ageing popup (AgeingBody), the pipeline panel (PipelineBody) and the
// Activities logged popup (ActivitiesBody) so they read as one control, not
// three lookalikes. Presentational: the caller owns the state and decides what
// a key means. A facet with a single choice (a lone owner, a lone stage) is
// hidden here, once, so no caller has to remember to — and the whole block
// goes when both are. `owners` are `{ key, name, count }`, `stages`
// `{ key, label }`; an empty-string value is "All". `stageLabel` renames the
// second facet ("Type" for activities — they have no stage). `more` adds further
// chip facets under it, each `{ label, options, value, onChange }` in the same
// shape (Orders booked has Source, Deal size and Product); one with a single
// choice is hidden here, like the others.
function ChipFacet({ label, options, value, onChange, style }) {
  return (
    <div className="vip-stack-s" style={{ gap: 6, ...style }}>
      <div className="vip-fact-label">{label}</div>
      <div className="vip-chip-wrap">
        <button type="button" className="vip-chip-select" aria-pressed={value === ''} onClick={() => onChange('')}>
          All
        </button>
        {options.map((s) => (
          <button key={s.key} type="button" className="vip-chip-select" aria-pressed={value === s.key} onClick={() => onChange(s.key)}>
            {s.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function OwnerStageFilters({
  owners,
  ownerValue,
  onOwnerChange,
  allOwnersCount,
  stages,
  stageValue,
  onStageChange,
  stageLabel: facetLabel = 'Stage',
  more = [],
  // The RFQ popups call the person who raised an RFQ an "Exec".
  ownerLabel = 'Owner',
  allOwnersLabel = 'All owners',
}) {
  const showOwner = owners.length > 1
  const showStage = stages.length > 1
  const extra = more.filter((f) => f.options.length > 1)
  if (!showOwner && !showStage && !extra.length) return null
  return (
    <div className="vip-dd-section">
      {showOwner && (
        <div className="vip-stack-s" style={{ gap: 6, marginBottom: 10 }}>
          <div className="vip-fact-label">{ownerLabel}</div>
          <select className="vip-select" value={ownerValue} onChange={(e) => onOwnerChange(e.target.value)}>
            <option value="">
              {allOwnersLabel} ({allOwnersCount})
            </option>
            {owners.map((o) => (
              <option key={o.key} value={o.key}>
                {o.name} ({o.count})
              </option>
            ))}
          </select>
        </div>
      )}
      {showStage && <ChipFacet label={facetLabel} options={stages} value={stageValue} onChange={onStageChange} />}
      {extra.map((f, i) => (
        <ChipFacet
          key={f.label}
          label={f.label}
          options={f.options}
          value={f.value}
          onChange={f.onChange}
          style={showStage || i > 0 ? { marginTop: 10 } : undefined}
        />
      ))}
    </div>
  )
}

// "Download Excel" over the leads an `ageing` popup is showing — today the
// Dashboard's Stale leads tile (panel.exportable). It is its own component so
// that every OTHER ageing popup (Needs Attention, Today's queues) never even
// asks whether the viewer may download. The leads are exactly `rows`: whatever
// the popup's Owner / Stage / Office picks leave on screen, longest-silent
// first. Who may press it is roles.js's canExportLeads — the owner, and anyone
// the owner has switched Excel download on for — because the file carries
// client phone numbers.
function AgeingExport({ panel, rows, ownerFilter, stageFilter }) {
  const canExport = useCanExportLeads()
  const { employee } = useAuth()
  const [open, setOpen] = useState(false)
  const [doneCount, setDoneCount] = useState(null)

  // "Downloaded N leads" belongs to the list it was made from.
  useEffect(() => {
    setDoneCount(null)
    setOpen(false)
  }, [panel, ownerFilter, stageFilter])

  if (!canExport || rows.length === 0) return null

  const ownerName = ownerFilter ? panel.ownerRows.find((o) => String(o.id ?? 'unassigned') === ownerFilter)?.name : null
  const filterSummary = [
    { label: 'List', value: `Stale leads — ${panel.title}`, active: true, fileLabel: 'Stale leads' },
    { label: 'Scope', value: panel.eyebrow.split(' · ')[0], active: false },
    { label: 'Owner', value: ownerName ?? 'Everyone in the list', active: Boolean(ownerName), fileLabel: ownerName },
    { label: 'Lead stage', value: stageFilter || 'All stages', active: Boolean(stageFilter), fileLabel: stageFilter },
    { label: 'Office', value: panel.officeLabel ?? 'All offices', active: Boolean(panel.officeLabel), fileLabel: panel.officeLabel },
  ]

  return (
    <div className="vip-dd-export-row">
      <button type="button" className="vip-export-btn" onClick={() => setOpen(true)}>
        <LaIcon name="download" size={15} />
        Download Excel ({rows.length.toLocaleString('en-IN')})
      </button>
      {doneCount != null && (
        <span className="vip-dd-hint" role="status">
          Downloaded {doneCount.toLocaleString('en-IN')} lead{doneCount === 1 ? '' : 's'}
        </span>
      )}
      {open &&
        createPortal(
          <LeadExportPanel
            totalCount={rows.length}
            leadIds={rows.map((r) => r.leadId)}
            title="VIPSAR CRM — Stale leads export"
            alsoSelect={['last_touch']}
            filterSummary={filterSummary}
            exportedBy={employee?.name}
            onClose={() => setOpen(false)}
            onDone={(n) => {
              setOpen(false)
              setDoneCount(n ?? rows.length)
            }}
          />,
          document.body
        )}
    </div>
  )
}

function AgeingBody({ panel }) {
  const [rows, setRows] = useState(panel.ageRows)
  const [busyLeadId, setBusyLeadId] = useState(null)
  const [messages, setMessages] = useState({})
  const [dateSheet, setDateSheet] = useState(null) // leadId | 'bulk' | null
  const [dateValue, setDateValue] = useState('')
  const [visibleCount, setVisibleCount] = useState(ROW_CHUNK)
  // Owner dropdown + stage chips — opt-in via panel.showListFilters (see
  // buildFollowupGapPanel in drilldownBuilders.js). Every OTHER `ageing`
  // caller (Needs Attention's five buckets, Today's work queue, the KPI
  // row's Stale leads tile) leaves this unset, so these two filters and
  // the state below have no effect on those screens at all.
  const [ownerFilter, setOwnerFilter] = useState('')
  const [stageFilter, setStageFilter] = useState('')

  useEffect(() => {
    setRows(panel.ageRows)
    setMessages({})
    setDateSheet(null)
    setVisibleCount(ROW_CHUNK)
    setOwnerFilter('')
    setStageFilter('')
  }, [panel])

  // Also resets the paging window on either filter — narrowing should
  // start from the top of THAT list, not wherever the unfiltered one had
  // scrolled to (same reasoning StageLeadsBody's own owner filter already
  // documents).
  useEffect(() => {
    setVisibleCount(ROW_CHUNK)
  }, [ownerFilter, stageFilter])

  // Ordered by the canonical funnel sequence (LEAD_STAGE_OPTIONS), not by
  // whatever order Set() happened to encounter them in the age-sorted row
  // list — a filter row is a fixed reference a rep scans repeatedly, and it
  // reading in a different order every time this panel opens is confusing
  // on its own, never mind not matching the stage chip order every other
  // stage picker in this app already uses (LeadStageSection, LeadsListCard).
  const stagesPresent = panel.showListFilters
    ? LEAD_STAGE_OPTIONS.map(stageLabel).filter((label) => panel.ageRows.some((r) => r.stage === label))
    : []
  // 'unassigned' sentinel, not a bare empty string — unlike StageLeadsBody's
  // own owner filter (whose owners list always excludes unassigned leads,
  // see buildStageLeadsPanel), this one's ownerRows CAN include a real
  // `id: null` entry for unassigned leads, and value="" would otherwise
  // collide with "All owners"'s own empty-string value below.
  const filteredRows = panel.showListFilters
    ? rows.filter(
        (r) =>
          (!ownerFilter || String(r.ownerId ?? 'unassigned') === ownerFilter) && (!stageFilter || r.stage === stageFilter)
      )
    : rows

  async function handleLogCall(r) {
    setBusyLeadId(r.leadId)
    const { error } = await supabase
      .from('activities')
      .insert({ employee_id: panel.viewerEmployeeId, lead_id: r.leadId, activity_type: 'call' })
    setBusyLeadId(null)
    setMessages((m) => ({ ...m, [r.leadId]: error ? `Couldn't log call: ${errorMessage(error)}` : 'Call logged.' }))
  }

  // This used to write leads.next_followup_date directly — a bare date with no
  // reminder, no push and no row in follow_ups, on one lead or on every lead in
  // the bucket at once. The one control in the app whose label literally reads
  // "Set a follow-up" created no follow-up at all, and it reported success
  // regardless because the result was discarded entirely.
  //
  // It creates real reminders now (FOLLOWUPS.md Rule 1.1), and the lead's own
  // date is derived from them by a database trigger (Rule 1.2). Errors are
  // surfaced per row rather than swallowed, and the bulk branch only empties
  // the list for the rows that actually succeeded.
  async function handleSaveDate() {
    if (!dateValue || !dateSheet) return
    // Bulk targets the CURRENTLY VISIBLE (filtered) set, not every row in
    // the panel — narrowing to one owner or stage and then tapping "Set a
    // follow-up on all N" should mean those N, matching what the button
    // itself now says (see the bulk button below, which reads
    // filteredRows.length).
    const allTargets = dateSheet === 'bulk' ? filteredRows : rows.filter((r) => r.leadId === dateSheet)
    // Bulk only creates for leads that don't already have one open — the
    // button's own label counts every filtered row, but silently stacking a
    // second reminder on a lead that already has one isn't what "set a
    // follow-up on all N" should do. A single-row "Set date" is a deliberate
    // per-lead choice, so it skips this check.
    const targets = dateSheet === 'bulk' ? allTargets.filter((r) => !r.hasOpenFollowUp) : allTargets
    const skippedCount = allTargets.length - targets.length
    const assignee = panel.viewerEmployeeId

    const results = await Promise.all(
      targets.map(async (r) => {
        const { error } = await createFollowUp({
          assignedTo: r.ownerId ?? assignee,
          createdBy: assignee,
          leadId: r.leadId,
          title: r.party ? `Follow up with ${r.party}` : 'Follow up',
          notes: r.party ? `Set from the ${panel.title ?? 'work queue'} — ${r.party}` : null,
          dueDate: dateValue,
        })
        return { leadId: r.leadId, error }
      })
    )

    const failed = results.filter((x) => x.error)
    if (dateSheet === 'bulk') {
      const succeededIds = new Set(
        targets.filter((r) => !failed.some((f) => f.leadId === r.leadId)).map((r) => r.leadId)
      )
      setRows((prev) => prev.filter((r) => !succeededIds.has(r.leadId)))
      const parts = []
      if (skippedCount) parts.push(`${skippedCount} already had an open reminder`)
      if (failed.length) parts.push(`${failed.length} couldn't be set`)
      if (parts.length) {
        setMessages((m) => ({ ...m, bulk: `Set for ${succeededIds.size} of ${allTargets.length} — ${parts.join('; ')}.` }))
      }
    } else {
      const err = failed[0]?.error
      setMessages((m) => ({
        ...m,
        [dateSheet]: err ? `Couldn't set the follow-up: ${errorMessage(err)}` : `Reminder set for ${dateValue}.`,
      }))
    }
    setDateSheet(null)
    setDateValue('')
  }

  return (
    <div className="vip-dd-section-stack">
      {panel.ownerRows.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">{panel.ownerTitle}</div>
          {panel.ownerRows.map((o) => (
            <div key={o.name} className="vip-dd-owner-row">
              <span className="vip-dd-avatar">{o.initials}</span>
              <span className="vip-dd-owner-name">{o.name}</span>
              <span className="vip-dd-owner-track">
                <span className="vip-dd-owner-fill" style={{ width: o.pct, background: o.color }} />
              </span>
              <span className="vip-dd-owner-count">{o.count}</span>
              <span className="vip-dd-owner-value">{o.value}</span>
            </div>
          ))}
        </div>
      )}

      {panel.showListFilters && (
        <OwnerStageFilters
          owners={panel.ownerRows.map((o) => ({ key: o.id ?? 'unassigned', name: o.name, count: o.count }))}
          ownerValue={ownerFilter}
          onOwnerChange={setOwnerFilter}
          allOwnersCount={rows.length}
          stages={stagesPresent.map((label) => ({ key: label, label }))}
          stageValue={stageFilter}
          onStageChange={setStageFilter}
        />
      )}

      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">{panel.listTitle}</div>
          <div className="vip-dd-hint">
            {panel.showListFilters && filteredRows.length !== rows.length
              ? `${filteredRows.length} of ${rows.length}`
              : panel.queueActions
              ? panel.allowLogCall !== false
                ? 'swipe a row to log a call'
                : 'swipe a row to set a follow-up'
              : panel.listHint}
          </div>
        </div>
        {panel.exportable && (
          <AgeingExport panel={panel} rows={filteredRows} ownerFilter={ownerFilter} stageFilter={stageFilter} />
        )}
        {filteredRows.length === 0 ? (
          <p className="vip-empty">{rows.length === 0 ? 'Nothing in this queue right now.' : 'No leads match this filter.'}</p>
        ) : panel.queueActions ? (
          filteredRows.slice(0, visibleCount).map((r) => (
            <SwipeAgeRow
              key={r.leadId}
              r={r}
              busy={busyLeadId === r.leadId}
              message={messages[r.leadId]}
              allowLogCall={panel.allowLogCall !== false}
              onLogCall={handleLogCall}
              onRequestDate={(row) => {
                setDateSheet(row.leadId)
                setDateValue('')
              }}
            />
          ))
        ) : (
          filteredRows.slice(0, visibleCount).map((r) => (
            <Link key={r.leadId} to={`/leads/${r.leadId}`} className="vip-dd-age-row">
              <AgeRowContent r={r} />
            </Link>
          ))
        )}
        <ShowMoreRows
          shown={Math.min(visibleCount, filteredRows.length)}
          total={filteredRows.length}
          noun="leads"
          onShowMore={() => setVisibleCount((v) => v + ROW_CHUNK)}
        />
      </div>

      {dateSheet && (
        <div className="vip-action-panel">
          <span className="vip-action-panel-title">Set follow-up date</span>
          <input
            type="date"
            className="vip-input vip-input-inline"
            value={dateValue}
            onChange={(e) => setDateValue(e.target.value)}
          />
          <button type="button" className="vip-action-opt vip-active" disabled={!dateValue} onClick={handleSaveDate}>
            Save
          </button>
          <button type="button" className="vip-action-close" onClick={() => setDateSheet(null)}>
            Cancel
          </button>
        </div>
      )}

      {messages.bulk && <div className="vip-dd-age-msg">{messages.bulk}</div>}

      {panel.queueActions && filteredRows.length > 0 && (
        <button type="button" className="vip-btn" onClick={() => { setDateSheet('bulk'); setDateValue('') }}>
          Set a follow-up on all {filteredRows.length}
        </button>
      )}
    </div>
  )
}

// The cumulative-vs-target chart, shared by every `attain` panel and the
// Activities logged popup — one drawing, so the two can't drift apart.
function PaceChart({ pace }) {
  return (
    <>
      <svg viewBox="0 0 560 150" className="vip-dd-pace-svg">
        <line x1="0" y1="126" x2="560" y2="126" stroke="var(--vip-line)" strokeWidth="1" />
        <line x1="0" y1="84" x2="560" y2="84" stroke="var(--vip-line-soft)" strokeWidth="1" />
        <line x1="0" y1="42" x2="560" y2="42" stroke="var(--vip-line-soft)" strokeWidth="1" />
        {pace.targetPath && <path d={pace.targetPath} fill="none" stroke="var(--vip-lost)" strokeWidth="2" strokeDasharray="5 4" />}
        <path d={pace.areaPath} fill="var(--vip-teal)" fillOpacity="0.09" />
        <path d={pace.actualPath} fill="none" stroke="var(--vip-teal)" strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      <div className="vip-dd-pace-legend">
        <span>
          <span className="vip-dd-legend-swatch" style={{ background: 'var(--vip-teal)' }} /> Cumulative actual
        </span>
        {pace.targetPath && (
          <span>
            <span className="vip-dd-legend-swatch vip-dd-legend-dash" /> Straight-line pace to target
          </span>
        )}
      </div>
    </>
  )
}

function AttainBody({ panel }) {
  return (
    <div className="vip-dd-section-stack">
      {panel.pace && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">Cumulative vs target pace</div>
          <PaceChart pace={panel.pace} />
        </div>
      )}

      {panel.contrib?.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">{panel.contribTitle}</div>
          {panel.contrib.map((c) => (
            <div key={c.label} className="vip-dd-contrib-row">
              <span className="vip-dd-contrib-label">{c.label}</span>
              <span className="vip-dd-contrib-track">
                <span className="vip-dd-contrib-fill" style={{ width: c.pct }} />
              </span>
              <span className="vip-dd-contrib-value">{c.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// The Activities logged popup (buildActivitiesPanel in drilldownBuilders.js).
//
// It opens at once from the `activities` array the Dashboard already holds and
// fills in the rest as it arrives: the previous period (for the ▲/▼ change
// figures), the latest real entries for the CURRENT filter, and names for the
// most-worked leads. Each is a loader the caller injected, so this stays free
// of queries — same shape as the pipeline panel's `viewFor`. A loader that
// fails or is absent just leaves its section saying so; nothing else waits on
// it.
const ENTRY_CHUNK = 10

function ChangeText({ change }) {
  if (!change) return null
  const cls = change.up == null ? 'vip-act-change' : change.up ? 'vip-act-change vip-act-change-up' : 'vip-act-change vip-act-change-down'
  return <span className={cls}>{change.text}</span>
}

function ActivitiesBody({ panel }) {
  const { filters, loaders } = panel
  const [ownerFilter, setOwnerFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  // undefined = still loading · null = couldn't be had · array = the rows.
  const [previous, setPrevious] = useState(undefined)
  const [entries, setEntries] = useState({ status: 'loading', rows: [] })
  const [names, setNames] = useState(() => new Map())
  const requestedNames = useRef(new Set())
  const [visibleEntries, setVisibleEntries] = useState(ENTRY_CHUNK)

  useEffect(() => {
    setOwnerFilter('')
    setTypeFilter('')
    setNames(new Map())
    requestedNames.current = new Set()
    setPrevious(undefined)
    if (!loaders.loadPrevious) {
      setPrevious(null)
      return undefined
    }
    let live = true
    loaders
      .loadPrevious()
      .then((rows) => live && setPrevious(rows))
      .catch(() => live && setPrevious(null))
    return () => {
      live = false
    }
  }, [panel, loaders])

  // A choice the panel doesn't offer (the options are fixed per panel, so this
  // only guards a stale value across panels) is treated as "All".
  const activeOwner = filters.owners.some((o) => o.key === ownerFilter) ? ownerFilter : ''
  const activeType = filters.types.some((t) => t.key === typeFilter) ? typeFilter : ''
  const isFiltered = !!(activeOwner || activeType)
  const ownerOption = filters.owners.find((o) => o.key === activeOwner)
  const typeOption = filters.types.find((t) => t.key === activeType)
  const multiPerson = filters.owners.length > 0

  const view = useMemo(
    () => panel.viewFor(activeOwner, activeType, previous ?? null),
    [panel, activeOwner, activeType, previous]
  )

  // The latest entries are fetched per filter, server-side, so a narrow filter
  // gets its own most recent rows rather than whichever few survived out of a
  // company-wide page.
  const ownerId = ownerOption?.id ?? null
  useEffect(() => {
    setVisibleEntries(ENTRY_CHUNK)
    if (!loaders.loadEntries) {
      setEntries({ status: 'unavailable', rows: [] })
      return undefined
    }
    let live = true
    setEntries({ status: 'loading', rows: [] })
    loaders
      .loadEntries({ ownerId, type: activeType || null })
      .then((rows) => live && setEntries({ status: 'ready', rows }))
      .catch(() => live && setEntries({ status: 'error', rows: [] }))
    return () => {
      live = false
    }
  }, [panel, loaders, ownerId, activeType])

  // Names only for the leads this view's list actually shows, and only the
  // ones not already fetched — so flipping a filter back and forth is free.
  // `requestedNames` (not `names`) decides what's missing: state that this
  // effect itself updates can't also be its dependency without refetching on
  // its own result.
  const topKey = view.topLeads.map((l) => l.leadId).join(',')
  useEffect(() => {
    if (!loaders.loadLeadNames) return undefined
    const missing = (topKey ? topKey.split(',').map(Number) : []).filter((id) => !requestedNames.current.has(id))
    if (!missing.length) return undefined
    missing.forEach((id) => requestedNames.current.add(id))
    let live = true
    loaders
      .loadLeadNames(missing)
      .then((map) => live && setNames((prev) => new Map([...prev, ...map])))
      .catch(() => missing.forEach((id) => requestedNames.current.delete(id)))
    return () => {
      live = false
    }
  }, [topKey, loaders])

  const comparison = previous === undefined ? 'comparing…' : previous === null ? 'comparison unavailable' : `vs ${panel.previousLabel}`
  const shownEntries = entries.rows.slice(0, visibleEntries)

  return (
    <div className="vip-dd-section-stack">
      <OwnerStageFilters
        owners={filters.owners}
        ownerValue={activeOwner}
        onOwnerChange={setOwnerFilter}
        allOwnersCount={filters.total}
        stages={filters.types}
        stageValue={activeType}
        onStageChange={setTypeFilter}
        stageLabel="Type"
      />
      {isFiltered && (
        <div className="vip-dd-hint">
          {view.total} of {filters.total} activities · {[ownerOption?.name, typeOption?.label].filter(Boolean).join(' · ')}
        </div>
      )}

      <StatsGrid stats={view.stats} />

      {view.pace && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">Cumulative vs target pace</div>
          <PaceChart pace={view.pace} />
        </div>
      )}

      {/* ---- by activity type: follows the owner filter, not the type one ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">By activity type</div>
          <div className="vip-dd-hint">actual / target · {comparison}</div>
        </div>
        {view.byType.map((t) => (
          <div key={t.key} className="vip-act-row">
            <div className="vip-act-row-main">
              <span className="vip-dd-contrib-label" style={t.active ? { fontWeight: 700 } : undefined}>
                {t.label}
              </span>
              <span className="vip-dd-contrib-track">
                <span className="vip-dd-contrib-fill" style={{ width: t.pct }} />
              </span>
              <span className="vip-dd-contrib-value">{t.value}</span>
            </div>
            {t.change && (
              <div className="vip-act-row-sub">
                <ChangeText change={t.change} />
              </div>
            )}
          </div>
        ))}
      </div>

      {/* ---- by exec: follows the type filter, not the owner one ---- */}
      {multiPerson && view.byExec.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">By exec</div>
            <div className="vip-dd-hint">
              {typeOption ? `${typeOption.label} only` : 'all types'} · {comparison}
            </div>
          </div>
          {view.byExec.map((e) => (
            <div key={e.key} className={e.selected ? 'vip-act-row vip-act-row-selected' : 'vip-act-row'}>
              <div className="vip-act-row-main">
                <span className="vip-dd-avatar vip-dd-avatar-sm">{e.initials}</span>
                <EmployeeLink id={e.id} name={e.name} className="vip-dd-contrib-label" />
                <span className="vip-dd-contrib-track">
                  <span className="vip-dd-contrib-fill" style={{ width: e.pct }} />
                </span>
                <span className="vip-dd-contrib-value">{e.total}</span>
              </div>
              <div className="vip-act-row-sub">
                <span>{e.mix}</span>
                <ChangeText change={e.change} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ---- rhythm ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Day by day</div>
          <div className="vip-dd-hint">pale = nothing logged</div>
        </div>
        {view.rhythm.length > 0 ? (
          <>
            <div className="vip-dd-rhythm">
              {view.rhythm.map((d, i) => (
                <span
                  key={i}
                  title={d.tip}
                  className={d.filled ? 'vip-dd-rhythm-bar vip-dd-rhythm-filled' : 'vip-dd-rhythm-bar'}
                  style={{ height: d.h }}
                />
              ))}
            </div>
            <div className="vip-dd-rhythm-range">
              <span>{view.rhythmFrom}</span>
              <span>{view.rhythmTo}</span>
            </div>
          </>
        ) : (
          <p className="vip-empty">No days in this period yet.</p>
        )}
        {view.weekday.map((w) => (
          <div key={w.label} className="vip-act-row">
            <div className="vip-act-row-main">
              <span className="vip-dd-contrib-label">{w.label}</span>
              <span className="vip-dd-contrib-track">
                <span className="vip-dd-contrib-fill" style={{ width: w.pct }} />
              </span>
              <span className="vip-dd-contrib-value" title={`${w.total} in total`}>
                {w.avg === '—' ? '—' : `${w.avg} / day`}
              </span>
            </div>
          </div>
        ))}
        {view.silentWeekdays > 0 && (
          <p className="vip-act-silent">
            {view.silentWeekdays} weekday{view.silentWeekdays === 1 ? '' : 's'} with nothing logged.
          </p>
        )}
      </div>

      {/* ---- leads ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Most-worked leads</div>
          <div className="vip-dd-hint">{view.leadsTouched} lead{view.leadsTouched === 1 ? '' : 's'} touched</div>
        </div>
        {view.topLeads.length === 0 ? (
          <p className="vip-empty">No activity here was logged against a lead.</p>
        ) : (
          view.topLeads.map((l) => {
            const n = names.get(l.leadId)
            return (
              <Link key={l.leadId} to={`/leads/${l.leadId}`} className="vip-dd-lead-row">
                <span className="vip-dd-lead-party">{n?.party ?? `Lead #${l.leadId}`}</span>
                {n && <span className={n.chipClass}>{n.stage}</span>}
                <span className="vip-act-lead-count">{l.count} logged</span>
              </Link>
            )
          })
        )}
      </div>

      {/* ---- latest entries ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Latest entries</div>
          <div className="vip-dd-hint">
            {entries.status === 'ready' && entries.rows.length > 0 ? `most recent ${entries.rows.length}` : 'most recent first'}
          </div>
        </div>
        {entries.status === 'loading' ? (
          <p className="vip-empty">Loading entries…</p>
        ) : entries.status !== 'ready' ? (
          <p className="vip-empty">The latest entries couldn&apos;t be loaded.</p>
        ) : entries.rows.length === 0 ? (
          <p className="vip-empty">Nothing logged for this filter.</p>
        ) : (
          <>
            {shownEntries.map((e) => (
              <div key={e.id} className="vip-dd-log-row">
                <div className="vip-dd-log-when">
                  <span>{e.date}</span>
                  <span className="vip-dd-log-time">{e.time}</span>
                </div>
                <div className="vip-dd-log-main">
                  <div className="vip-dd-log-head">
                    <span className={e.tag.className}>{e.tag.label}</span>
                    {e.leadId ? (
                      <Link to={`/leads/${e.leadId}`} className="vip-dd-log-party">
                        {e.party}
                      </Link>
                    ) : (
                      e.party && <span className="vip-dd-log-party">{e.party}</span>
                    )}
                    {e.stage && <span className={e.chipClass}>{e.stage}</span>}
                  </div>
                  {multiPerson && e.exec && (
                    <div className="vip-dd-log-notes">
                      by <EmployeeLink id={e.execId} name={e.exec} />
                      {e.meta ? ` · ${e.meta}` : ''}
                    </div>
                  )}
                  {!multiPerson && e.meta && <div className="vip-dd-log-notes">{e.meta}</div>}
                  {e.whatTheyDid && (
                    <div className="vip-dd-log-notes vip-office-did">
                      <span className="vip-office-label">What they did:</span> {e.whatTheyDid}
                    </div>
                  )}
                  {e.notes && (
                    <div className="vip-dd-log-notes vip-act-notes">
                      {e.whatTheyDid && <span className="vip-office-label">Notes: </span>}
                      {e.notes}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <ShowMoreRows
              shown={shownEntries.length}
              total={entries.rows.length}
              noun="entries"
              onShowMore={() => setVisibleEntries((v) => v + ENTRY_CHUNK)}
            />
          </>
        )}
      </div>
    </div>
  )
}

// The Orders booked popup (buildBookedPanel in drilldownBuilders.js; the data
// is src/lib/bookedOrders.js). Every deal, and the previous period's, is read
// out of state the Dashboard already holds, so unlike the Activities popup it
// opens fully drawn — there is no loader and nothing arrives late.
//
// A breakdown never filters by its own dimension: "Closed by" ignores the owner
// filter and "Where the orders came from › By source" ignores the source one, so
// picking an exec doesn't reduce the exec list to one row.
const DEAL_CHUNK = 10
const BOOKED_SORTS = [
  { key: 'latest', label: 'Latest' },
  { key: 'biggest', label: 'Biggest' },
]

// A row that filters the popup when pressed. A button to the keyboard and to a
// screen reader without being a <button> — a row holds blocks, and the By exec
// one holds a link. A key pressed on something INSIDE the row (that link) is the
// link's, not the row's.
function pickProps(onPick, key, active) {
  if (!onPick) return {}
  return {
    role: 'button',
    tabIndex: 0,
    'aria-pressed': !!active,
    onClick: () => onPick(key),
    onKeyDown: (e) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
      e.preventDefault()
      onPick(key)
    },
  }
}

// `onPick` (optional) makes each row press-to-filter; a row with `color` gets
// that swatch and bar colour (the source popup's rows).
function BreakdownRows({ rows, onPick }) {
  return rows.map((r) => (
    <div
      key={r.key}
      className={`${r.active ? 'vip-act-row vip-act-row-selected' : 'vip-act-row'}${onPick ? ' vip-sp-pick' : ''}`}
      {...pickProps(onPick, r.key, r.active)}
    >
      <div className="vip-act-row-main">
        {r.color && <span className="vip-sp-dot" style={{ background: r.color }} />}
        <span className="vip-dd-contrib-label" style={r.active ? { fontWeight: 700 } : undefined}>
          {r.label}
        </span>
        <span className="vip-dd-contrib-track">
          <span className="vip-dd-contrib-fill" style={{ width: r.pct, ...(r.color ? { background: r.color } : null) }} />
        </span>
        <span className="vip-dd-contrib-value">{r.value}</span>
      </div>
      <div className="vip-act-row-sub">
        <span>{r.sub}</span>
        <ChangeText change={r.change} />
      </div>
    </div>
  ))
}

function BookedBody({ panel }) {
  const { filters } = panel
  const [owner, setOwner] = useState(panel.initialOwner ?? '')
  const [source, setSource] = useState('')
  const [size, setSize] = useState('')
  const [product, setProduct] = useState('')
  const [sort, setSort] = useState('latest')
  const [visible, setVisible] = useState(DEAL_CHUNK)

  useEffect(() => {
    setOwner(panel.initialOwner ?? '')
    setSource('')
    setSize('')
    setProduct('')
    setSort('latest')
    setVisible(DEAL_CHUNK)
  }, [panel])

  // A choice the panel doesn't offer (the options are fixed per panel, so this
  // only guards a stale value across panels) is treated as "All".
  const offered = (options, value) => (options.some((o) => o.key === value) ? value : '')
  const activeOwner = offered(filters.owners, owner)
  const activeSource = offered(filters.sources, source)
  const activeSize = offered(filters.sizes, size)
  const activeProduct = offered(filters.products, product)
  const chosen = [
    filters.owners.find((o) => o.key === activeOwner)?.name,
    filters.sources.find((s) => s.key === activeSource)?.label,
    filters.sizes.find((s) => s.key === activeSize)?.label,
    filters.products.find((p) => p.key === activeProduct)?.label,
  ].filter(Boolean)
  const isFiltered = chosen.length > 0
  const multiPerson = filters.owners.length > 0

  const view = useMemo(
    () => panel.viewFor({ owner: activeOwner, source: activeSource, size: activeSize, product: activeProduct }, sort),
    [panel, activeOwner, activeSource, activeSize, activeProduct, sort]
  )

  useEffect(() => {
    setVisible(DEAL_CHUNK)
  }, [activeOwner, activeSource, activeSize, activeProduct, sort])

  function clearFilters() {
    setOwner('')
    setSource('')
    setSize('')
    setProduct('')
  }

  const comparison = panel.previousLabel ? `vs ${panel.previousLabel}` : null
  const shown = view.rows.slice(0, visible)
  const sourceRows = view.bySource.length > 1 ? view.bySource : []
  const territoryRows = view.byTerritory.length > 1 ? view.byTerritory : []
  const hasOrigins = sourceRows.length > 0 || territoryRows.length > 0 || view.byProduct.length > 0 || view.viaBdm

  // The deals are known from the moment the tile is tapped, but who they were
  // for is not until the leads fetch lands. Saying so beats drawing "Lead #1205".
  if (!panel.ready) return <p className="vip-empty">Loading the deals…</p>

  return (
    <div className="vip-dd-section-stack">
      <OwnerStageFilters
        owners={filters.owners}
        ownerValue={activeOwner}
        onOwnerChange={setOwner}
        allOwnersCount={filters.total}
        stages={filters.sources}
        stageValue={activeSource}
        onStageChange={setSource}
        stageLabel="Source"
        more={[
          { label: 'Deal size', options: filters.sizes, value: activeSize, onChange: setSize },
          { label: 'Product', options: filters.products, value: activeProduct, onChange: setProduct },
        ]}
      />
      {isFiltered && (
        <div className="vip-dd-section-head">
          <div className="vip-dd-hint">
            {view.total} of {filters.total} deals · {chosen.join(' · ')}
          </div>
          <button type="button" className="vip-btn-link" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      )}

      <StatsGrid stats={view.stats} />
      {view.imported > 0 && (
        <p className="vip-act-silent">
          {view.imported} of these {view.imported === 1 ? 'carries' : 'carry'} an import date (1–6 Sep), not the day the order was won.
        </p>
      )}
      {view.unpriced > 0 && (
        <p className="vip-dd-hint">
          {view.unpriced} won with no order value on file — counted as ₹0 and left out of the average.
        </p>
      )}

      {/* ---- who closed: follows every filter except the owner one ---- */}
      {multiPerson && view.byExec.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">Closed by</div>
            <div className="vip-dd-hint">{[isFiltered ? 'filtered' : 'all deals', comparison].filter(Boolean).join(' · ')}</div>
          </div>
          {view.byExec.map((e) => (
            <div key={e.key} className={e.selected ? 'vip-act-row vip-act-row-selected' : 'vip-act-row'}>
              <div className="vip-act-row-main">
                <span className="vip-dd-avatar vip-dd-avatar-sm">{e.initials}</span>
                <EmployeeLink id={e.id} name={e.name} className="vip-dd-contrib-label" />
                <span className="vip-dd-contrib-track">
                  <span className="vip-dd-contrib-fill" style={{ width: e.pct }} />
                </span>
                <span className="vip-dd-contrib-value">{e.value}</span>
              </div>
              <div className="vip-act-row-sub">
                <span>{e.sub}</span>
                <ChangeText change={e.change} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ---- where they came from ---- */}
      {hasOrigins && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">Where the orders came from</div>
          </div>
          {sourceRows.length > 0 && (
            <div className="vip-stack-s" style={{ gap: 6 }}>
              <div className="vip-fact-label">By source</div>
              <BreakdownRows rows={sourceRows} />
            </div>
          )}
          {territoryRows.length > 0 && (
            <div className="vip-stack-s" style={{ gap: 6, marginTop: 12 }}>
              <div className="vip-fact-label">By office</div>
              <BreakdownRows rows={territoryRows} />
            </div>
          )}
          {view.byProduct.length > 0 && (
            <div className="vip-stack-s" style={{ gap: 6, marginTop: 12 }}>
              <div className="vip-fact-label">By product</div>
              <BreakdownRows rows={view.byProduct} />
            </div>
          )}
          {view.viaBdm && (
            <p className="vip-dd-hint" style={{ marginTop: 12 }}>
              Brought in by a BDM: {view.viaBdm.count} deal{view.viaBdm.count === 1 ? '' : 's'} · {view.viaBdm.value}
            </p>
          )}
        </div>
      )}

      {/* ---- the deals ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Closed deals</div>
          <div className="vip-seg-mini" role="tablist" aria-label="Order the deals by">
            {BOOKED_SORTS.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={sort === s.key}
                className={sort === s.key ? 'vip-seg-btn vip-active' : 'vip-seg-btn'}
                onClick={() => setSort(s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        {view.rows.length === 0 ? (
          <p className="vip-empty">{isFiltered ? 'Nothing was booked for this filter.' : 'Nothing booked in this period yet.'}</p>
        ) : (
          <>
            {shown.map((r) => (
              <div key={r.leadId} className="vip-dd-log-row">
                <div className="vip-dd-log-when">
                  <span>{r.date}</span>
                </div>
                <div className="vip-dd-log-main">
                  <div className="vip-dd-log-head">
                    <Link to={`/leads/${r.leadId}`} className="vip-dd-log-party">
                      {r.name}
                    </Link>
                    <BdmChip bdmEmployeeId={r.bdmId} />
                    {r.importDate && (
                      <span className="vip-role-tag" title="Imported from a spreadsheet — this date is the import day, not the day the order was won">
                        import date
                      </span>
                    )}
                  </div>
                  <div className="vip-dd-log-notes">
                    {multiPerson && (
                      <>
                        by <EmployeeLink id={r.ownerId} name={r.ownerName} />
                      </>
                    )}
                    {r.meta && `${multiPerson ? ' · ' : ''}${r.meta}`}
                  </div>
                </div>
                <div className="vip-bk-deal-value" title={r.hasValue ? undefined : 'No order value on file'}>
                  {r.value}
                </div>
              </div>
            ))}
            <ShowMoreRows shown={shown.length} total={view.rows.length} noun="deals" onShowMore={() => setVisible((v) => v + DEAL_CHUNK)} />
          </>
        )}
      </div>
    </div>
  )
}

// The New leads by source popup (buildSourcePanel in drilldownBuilders.js; the
// data is src/lib/leadSources.js). Everything is read out of state the Dashboard
// already holds, so it opens fully drawn once the leads have landed.
//
// A source (a chip, a By source row, a What-became-of-them row) filters the whole
// popup in place; pressing it again clears it. As in the Orders booked popup a
// breakdown never filters by its own dimension: By source ignores the source
// filter, By exec the owner one, What became of them both the source and the
// status ones, so picking a source doesn't reduce the list of sources to one row.
const LEAD_CHUNK = 10
const SOURCE_SORTS = [
  { key: 'latest', label: 'Latest' },
  { key: 'biggest', label: 'Biggest' },
]

function SourcesBody({ panel }) {
  const { filters } = panel
  const [owner, setOwner] = useState('')
  const [source, setSource] = useState('')
  const [office, setOffice] = useState('')
  const [status, setStatus] = useState('')
  const [product, setProduct] = useState('')
  const [noImports, setNoImports] = useState(false)
  const [sort, setSort] = useState('latest')
  const [visible, setVisible] = useState(LEAD_CHUNK)
  const [picked, setPicked] = useState(null)

  useEffect(() => {
    setOwner('')
    setSource('')
    setOffice('')
    setStatus('')
    setProduct('')
    setNoImports(false)
    setSort('latest')
    setVisible(LEAD_CHUNK)
    setPicked(null)
  }, [panel])

  // A choice the panel doesn't offer (the options are fixed per panel, so this
  // only guards a stale value across panels) is treated as "All".
  const offered = (options, value) => (options.some((o) => o.key === value) ? value : '')
  const activeOwner = offered(filters.owners, owner)
  const activeSource = offered(filters.sources, source)
  const activeOffice = offered(filters.offices, office)
  const activeStatus = offered(filters.statuses, status)
  const activeProduct = offered(filters.products, product)
  const chosen = [
    filters.owners.find((o) => o.key === activeOwner)?.name,
    filters.sources.find((s) => s.key === activeSource)?.label,
    filters.offices.find((o) => o.key === activeOffice)?.label,
    filters.statuses.find((s) => s.key === activeStatus)?.label,
    filters.products.find((p) => p.key === activeProduct)?.label,
    noImports ? 'without import dates' : null,
  ].filter(Boolean)
  const isFiltered = chosen.length > 0
  const multiPerson = filters.owners.length > 0

  const view = useMemo(
    () =>
      panel.viewFor(
        { owner: activeOwner, source: activeSource, office: activeOffice, status: activeStatus, product: activeProduct, noImports },
        sort
      ),
    [panel, activeOwner, activeSource, activeOffice, activeStatus, activeProduct, noImports, sort]
  )

  useEffect(() => {
    setVisible(LEAD_CHUNK)
    setPicked(null)
  }, [activeOwner, activeSource, activeOffice, activeStatus, activeProduct, noImports, sort])

  function clearFilters() {
    setOwner('')
    setSource('')
    setOffice('')
    setStatus('')
    setProduct('')
    setNoImports(false)
  }

  // Pressing the chosen one again clears it.
  const toggle = (current, set) => (key) => set(current === key ? '' : key)
  const pickSource = toggle(activeSource, setSource)
  const pickOwner = toggle(activeOwner, setOwner)
  const pickOffice = toggle(activeOffice, setOffice)
  const pickProduct = toggle(activeProduct, setProduct)

  const comparison = panel.previousLabel ? `vs ${panel.previousLabel}` : null
  const shown = view.rows.slice(0, visible)
  const { chart } = view
  const bar = chart.bars.find((b) => b.key === picked) ?? null
  const officeRows = view.byOffice.length > 1 ? view.byOffice : []
  const hasWhere = officeRows.length > 0 || view.byProduct.length > 0 || view.viaBdm
  // Each source chip carries its colour, so the filter row doubles as the legend.
  // One span, because a chip is a grid and two children would stack.
  const sourceChips = filters.sources.map((s) => ({
    key: s.key,
    label: (
      <span>
        <span className="vip-sp-dot" style={{ background: sourceColor(s.key) }} />
        {s.label}
      </span>
    ),
  }))

  // The count is known from the moment the card is tapped, but whose lead each is
  // — and what became of it — is not until the leads fetch lands. Saying so beats
  // drawing "Lead #1205".
  if (!panel.ready) return <p className="vip-empty">Loading the new leads…</p>

  return (
    <div className="vip-dd-section-stack">
      <OwnerStageFilters
        owners={filters.owners}
        ownerValue={activeOwner}
        onOwnerChange={setOwner}
        allOwnersCount={filters.total}
        stages={sourceChips}
        stageValue={activeSource}
        onStageChange={setSource}
        stageLabel="Source"
        more={[
          { label: 'Office', options: filters.offices, value: activeOffice, onChange: setOffice },
          { label: 'Status', options: filters.statuses, value: activeStatus, onChange: setStatus },
          { label: 'Product', options: filters.products, value: activeProduct, onChange: setProduct },
        ]}
      />
      {isFiltered && (
        <div className="vip-dd-section-head">
          <div className="vip-dd-hint">
            {view.total} of {filters.total} new leads · {chosen.join(' · ')}
          </div>
          <button type="button" className="vip-btn-link" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      )}

      <StatsGrid stats={view.stats} />
      {noImports ? (
        <p className="vip-dd-hint">
          Leaving out leads that carry an import date ({view.imported} here
          {view.importedPrevious > 0 ? `, ${view.importedPrevious} in ${panel.previousLabel}` : ''}).{' '}
          <button type="button" className="vip-btn-link" onClick={() => setNoImports(false)}>
            Count them again
          </button>
        </p>
      ) : (
        (view.imported > 0 || view.importedPrevious > 0) && (
          <p className="vip-act-silent">
            {view.imported > 0
              ? `${view.imported} of these carry an import date — the day a spreadsheet was loaded, not the day the lead arrived${
                  view.importedPrevious > 0 ? `, and so do ${view.importedPrevious} in the period compared with (${panel.previousLabel})` : ''
                }.`
              : `${view.importedPrevious} lead${view.importedPrevious === 1 ? '' : 's'} in the period compared with (${panel.previousLabel}) carry an import date — the day a spreadsheet was loaded, not the day the lead arrived — so the ▲/▼ figures are inflated.`}{' '}
            <button type="button" className="vip-btn-link" onClick={() => setNoImports(true)}>
              Leave them out
            </button>
          </p>
        )
      )}

      {/* ---- when they came in: stacked by source, a bar is a tap target ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">New leads per {chart.unit}</div>
          <div className="vip-dd-hint">{chart.hint}</div>
        </div>
        {view.total === 0 ? (
          <p className="vip-empty">{isFiltered ? 'No new leads for this filter.' : 'No new leads in this period yet.'}</p>
        ) : (
          <>
            <div className="vip-sp-chart" role="group" aria-label={`New leads per ${chart.unit}`}>
              {chart.bars.map((b) => (
                <button
                  key={b.key}
                  type="button"
                  className={picked === b.key ? 'vip-sp-col vip-sp-col-on' : 'vip-sp-col'}
                  aria-pressed={picked === b.key}
                  aria-label={b.tip}
                  title={b.tip}
                  onClick={() => setPicked(picked === b.key ? null : b.key)}
                >
                  {b.total === 0 ? (
                    <span className="vip-sp-none" />
                  ) : (
                    <span className="vip-sp-stack" style={{ height: b.height }}>
                      {b.parts.map((p) => (
                        <span key={p.source} className="vip-sp-seg" style={{ flexGrow: p.count, background: p.color }} />
                      ))}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className="vip-dd-rhythm-range">
              <span>{chart.from}</span>
              <span>peak {chart.peak}</span>
              <span>{chart.to}</span>
            </div>
            <div className="vip-sp-readout" aria-live="polite">
              {bar ? (
                <>
                  <span className="vip-sp-readout-title">{bar.label}</span>
                  <span>{bar.total ? `${bar.total} new` : 'none'}</span>
                  {bar.parts.map((p) => (
                    <span key={p.source} className="vip-sp-readout-part">
                      <span className="vip-sp-dot" style={{ background: p.color }} />
                      {p.label} {p.count}
                    </span>
                  ))}
                  {bar.imported > 0 && (
                    <span className="vip-role-tag" title="Imported from a spreadsheet — this date is the import day, not the day the lead arrived">
                      {bar.imported} import date
                    </span>
                  )}
                </>
              ) : (
                <span className="vip-dd-hint">
                  {chart.coverage} · tap a bar to see that {chart.unit}&apos;s mix.
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* ---- where from: follows every filter except the source one ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">By source</div>
          <div className="vip-dd-hint">{['tap one to filter', comparison].filter(Boolean).join(' · ')}</div>
        </div>
        <BreakdownRows rows={view.bySource} onPick={pickSource} />
      </div>

      {/* ---- what became of them: the cohort, where each stands today ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">What became of them</div>
          <div className="vip-dd-hint">where each stands today</div>
        </div>
        <div className="vip-sp-legend">
          {view.outcomeTotals.map((s) => (
            <span key={s.key} className="vip-sp-legend-item">
              <span className="vip-sp-dot" style={{ background: s.color }} />
              {s.label} {s.count}
            </span>
          ))}
        </div>
        {view.outcomes.map((o) => (
          <div key={o.key} className={`${o.active ? 'vip-act-row vip-act-row-selected' : 'vip-act-row'} vip-sp-pick`} {...pickProps(pickSource, o.key, o.active)}>
            <div className="vip-act-row-main">
              <span className="vip-sp-dot" style={{ background: o.color }} />
              <span className="vip-dd-contrib-label" style={o.active ? { fontWeight: 700 } : undefined}>
                {o.label}
              </span>
              <span className="vip-sp-status" role="img" aria-label={o.aria}>
                {o.segments.map((x) => (
                  <span key={x.key} className="vip-sp-seg-h" title={`${x.count} ${x.label.toLowerCase()}`} style={{ flexGrow: x.count, background: x.color }} />
                ))}
              </span>
              <span className="vip-dd-contrib-value">{o.total}</span>
            </div>
            <div className="vip-act-row-sub">
              <span>{o.text}</span>
              {o.values && <span>{o.values}</span>}
            </div>
          </div>
        ))}
      </div>

      {/* ---- who holds them: follows every filter except the owner one ---- */}
      {multiPerson && view.byExec.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">By exec</div>
            <div className="vip-dd-hint">{['current owner', comparison].filter(Boolean).join(' · ')}</div>
          </div>
          {view.byExec.map((e) => (
            <div key={e.key} className={`${e.selected ? 'vip-act-row vip-act-row-selected' : 'vip-act-row'} vip-sp-pick`} {...pickProps(pickOwner, e.key, e.selected)}>
              <div className="vip-act-row-main">
                <span className="vip-dd-avatar vip-dd-avatar-sm">{e.initials}</span>
                <EmployeeLink id={e.id} name={e.name} className="vip-dd-contrib-label" />
                <span className="vip-dd-contrib-track">
                  <span className="vip-dd-contrib-fill" style={{ width: e.pct }} />
                </span>
                <span className="vip-dd-contrib-value">{e.value}</span>
              </div>
              <div className="vip-act-row-sub">
                <span>{e.sub}</span>
                <ChangeText change={e.change} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ---- where they are ---- */}
      {hasWhere && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">Office and product</div>
            <div className="vip-dd-hint">tap one to filter</div>
          </div>
          {officeRows.length > 0 && (
            <div className="vip-stack-s" style={{ gap: 6 }}>
              <div className="vip-fact-label">By office</div>
              <BreakdownRows rows={officeRows} onPick={pickOffice} />
            </div>
          )}
          {view.byProduct.length > 0 && (
            <div className="vip-stack-s" style={{ gap: 6, marginTop: 12 }}>
              <div className="vip-fact-label">By product</div>
              <BreakdownRows rows={view.byProduct} onPick={pickProduct} />
              {view.multiProduct && (
                <p className="vip-dd-hint" style={{ margin: 0 }}>
                  A lead with several products counts under each, so these add up to more than the leads.
                </p>
              )}
            </div>
          )}
          {view.viaBdm && (
            <p className="vip-dd-hint" style={{ marginTop: 12 }}>
              Brought in by a BDM: {view.viaBdm.count} lead{view.viaBdm.count === 1 ? '' : 's'} · {view.viaBdm.share}% of these
            </p>
          )}
        </div>
      )}

      {/* ---- the leads ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">New leads</div>
          <div className="vip-seg-mini" role="tablist" aria-label="Order the leads by">
            {SOURCE_SORTS.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={sort === s.key}
                className={sort === s.key ? 'vip-seg-btn vip-active' : 'vip-seg-btn'}
                onClick={() => setSort(s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        {view.rows.length === 0 ? (
          <p className="vip-empty">{isFiltered ? 'No new leads for this filter.' : 'No new leads in this period yet.'}</p>
        ) : (
          <>
            {shown.map((r) => (
              <div key={r.leadId} className="vip-dd-log-row">
                <div className="vip-dd-log-when">
                  <span>{r.date}</span>
                </div>
                <div className="vip-dd-log-main">
                  <div className="vip-dd-log-head">
                    <Link to={`/leads/${r.leadId}`} className="vip-dd-log-party">
                      {r.name}
                    </Link>
                    <BdmChip bdmEmployeeId={r.bdmId} />
                    <span className={r.chipClass}>{r.stage}</span>
                    {r.importDate && (
                      <span className="vip-role-tag" title="Imported from a spreadsheet — this date is the import day, not the day the lead arrived">
                        import date
                      </span>
                    )}
                  </div>
                  <div className="vip-dd-log-notes">
                    <span className="vip-sp-dot" style={{ background: r.sourceColor }} />
                    {r.sourceLabel}
                    {r.office ? ` · ${r.office}` : ''}
                    {multiPerson && (
                      <>
                        {' · '}
                        <EmployeeLink id={r.ownerId} name={r.ownerName} />
                      </>
                    )}
                  </div>
                </div>
                <div className="vip-bk-deal-value" title={r.hasValue ? undefined : 'No quote or order value on file'}>
                  {r.value}
                </div>
              </div>
            ))}
            <ShowMoreRows shown={shown.length} total={view.rows.length} noun="leads" onShowMore={() => setVisible((v) => v + LEAD_CHUNK)} />
          </>
        )}
      </div>
    </div>
  )
}

// The RFQ popups (rfqDeskPanels.js's buildRfqPanel) — every figure on the
// owner's RFQ Desk and the two desk Todays. Filters: Exec (a select), Office,
// Kind and Step (chips); a facet with one choice hides itself
// (OwnerStageFilters). The figures ignore Step, the breakdowns ignore their own
// dimension (panel.viewFor does both), and the list follows everything. A lead
// the viewer can't read (the desk sees only its own process) is named, not
// linked.
const RFQ_ROW_CHUNK = 20

function RfqBreakdownBody({ panel }) {
  const { filters } = panel
  const [exec, setExec] = useState(panel.initial.exec)
  const [office, setOffice] = useState(panel.initial.office)
  const [kind, setKind] = useState(panel.initial.kind)
  const [step, setStep] = useState(panel.initial.step)
  const [sort, setSort] = useState(panel.sorts[0].key)
  const [visible, setVisible] = useState(RFQ_ROW_CHUNK)

  useEffect(() => {
    setExec(panel.initial.exec)
    setOffice(panel.initial.office)
    setKind(panel.initial.kind)
    setStep(panel.initial.step)
    setSort(panel.sorts[0].key)
    setVisible(RFQ_ROW_CHUNK)
  }, [panel])

  const offered = (options, value) => (options.some((o) => o.key === value) ? value : '')
  const execNow = offered(filters.execs, exec)
  const officeNow = offered(filters.offices, office)
  const kindNow = offered(filters.kinds, kind)
  const stepNow = offered(filters.steps, step)
  const labels = [
    filters.execs.find((o) => o.key === execNow)?.name,
    filters.offices.find((o) => o.key === officeNow)?.label,
    filters.kinds.find((o) => o.key === kindNow)?.label,
    filters.steps.find((o) => o.key === stepNow)?.label,
  ].filter(Boolean)

  const view = useMemo(
    () => panel.viewFor({ exec: execNow, office: officeNow, kind: kindNow, step: stepNow }, sort),
    [panel, execNow, officeNow, kindNow, stepNow, sort]
  )

  useEffect(() => {
    setVisible(RFQ_ROW_CHUNK)
  }, [execNow, officeNow, kindNow, stepNow, sort])

  function clearFilters() {
    setExec('')
    setOffice('')
    setKind('')
    setStep('')
  }

  const shown = view.rows.slice(0, visible)

  return (
    <div className="vip-dd-section-stack">
      <OwnerStageFilters
        owners={filters.execs}
        ownerValue={execNow}
        onOwnerChange={setExec}
        allOwnersCount={filters.total}
        ownerLabel="Exec"
        allOwnersLabel="All execs"
        stages={filters.offices}
        stageValue={officeNow}
        onStageChange={setOffice}
        stageLabel="Office"
        more={[
          { label: 'Kind', options: filters.kinds, value: kindNow, onChange: setKind },
          { label: 'Step', options: filters.steps, value: stepNow, onChange: setStep },
        ]}
      />
      {labels.length > 0 && (
        <div className="vip-dd-section-head">
          <div className="vip-dd-hint">
            {view.total} of {filters.total} RFQs · {labels.join(' · ')}
          </div>
          <button type="button" className="vip-btn-link" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      )}

      <StatsGrid stats={view.stats} />
      {stepNow && <p className="vip-dd-hint">The figures above count every step; Step narrows the list below.</p>}

      {view.sections.map((sec) => (
        <div key={sec.key} className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">{sec.title}</div>
          </div>
          {sec.rows.map((r) =>
            r.initials ? (
              <div key={r.key} className={r.active ? 'vip-act-row vip-act-row-selected' : 'vip-act-row'}>
                <div className="vip-act-row-main">
                  <span className="vip-dd-avatar vip-dd-avatar-sm">{r.initials}</span>
                  <EmployeeLink id={r.id} name={r.label} className="vip-dd-contrib-label" />
                  <span className="vip-dd-contrib-track">
                    <span className="vip-dd-contrib-fill" style={{ width: r.pct }} />
                  </span>
                  <span className="vip-dd-contrib-value">{r.value}</span>
                </div>
                <div className="vip-act-row-sub">
                  <span>{r.sub}</span>
                </div>
              </div>
            ) : (
              <BreakdownRows key={r.key} rows={[r]} />
            )
          )}
        </div>
      ))}

      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">RFQs</div>
          <div className="vip-seg-mini" role="tablist" aria-label="Order the RFQs by">
            {panel.sorts.map((so) => (
              <button
                key={so.key}
                type="button"
                role="tab"
                aria-selected={sort === so.key}
                className={sort === so.key ? 'vip-seg-btn vip-active' : 'vip-seg-btn'}
                onClick={() => setSort(so.key)}
              >
                {so.label}
              </button>
            ))}
          </div>
        </div>
        {view.rows.length === 0 ? (
          <p className="vip-empty">{labels.length ? 'No RFQs for this filter.' : 'No RFQs in this period.'}</p>
        ) : (
          <>
            {shown.map((r) => (
              <div key={r.id} className="vip-dd-log-row">
                <div className="vip-dd-log-when">
                  <span>{r.when}</span>
                </div>
                <div className="vip-dd-log-main">
                  <div className="vip-dd-log-head">
                    {r.linkable ? (
                      <Link to={`/leads/${r.leadId}`} className="vip-dd-log-party">
                        {r.name}
                      </Link>
                    ) : (
                      <span className="vip-dd-log-party">{r.name}</span>
                    )}
                    <span className="vip-role-tag">{r.rev}</span>
                  </div>
                  <div className="vip-dd-log-notes">
                    {[r.execName, r.office, r.status].filter(Boolean).join(' · ')}
                    {r.approver ? ` · approved by ${r.approver}` : ''}
                  </div>
                  {r.meta && <div className="vip-dd-log-notes">{r.meta}</div>}
                  {r.note && <div className="vip-dd-log-notes">“{r.note}”</div>}
                </div>
              </div>
            ))}
            <ShowMoreRows
              shown={shown.length}
              total={view.rows.length}
              noun="RFQs"
              onShowMore={() => setVisible((v) => v + RFQ_ROW_CHUNK)}
            />
          </>
        )}
      </div>
    </div>
  )
}

// Unchanged from the original except that each stage row is now a button —
// clicking one drills one level deeper into that stage's own lead list
// (panel.stageRows[].drill, prebuilt by buildPipelinePanel), pushed onto
// DrilldownPanel's stack so "‹ Back" comes back here.
// SCOPE_LABELS/order for the All/Active/On-hold toggle — see
// buildPipelinePanel's own header comment (drilldownBuilders.js) for why
// convRows/stats[1..3] stay constant while value/note/stageRows/topLeads
// switch with this.
const PIPELINE_SCOPES = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'onHold', label: 'On hold' },
]

function PipelineBody({ panel, onDrill }) {
  const [scope, setScope] = useState(panel.initialScope ?? 'all')
  const [visibleCount, setVisibleCount] = useState(ROW_CHUNK)
  // Owner dropdown + stage chips — opt-in via panel.filters (see
  // buildPipelineFilters in drilldownBuilders.js), null for a viewer who sees
  // only their own leads and in concentration mode.
  const [ownerFilter, setOwnerFilter] = useState('')
  const [stageFilter, setStageFilter] = useState('')

  // Reset to the panel's own default scope whenever a NEW pipeline panel
  // opens (not on every re-render) — same reset-on-panel-change pattern
  // StageLeadsBody already uses for its own owner filter, so reopening this
  // panel (or opening a different one entirely) never carries over a stale
  // toggle position from last time.
  useEffect(() => {
    setScope(panel.initialScope ?? 'all')
    setOwnerFilter('')
    setStageFilter('')
  }, [panel])

  // The filters sit above the All/Active/On-hold toggle and persist across it,
  // but what's on offer differs per view (On hold has no stage to pick, and
  // may lack the chosen owner altogether). A choice the current view doesn't
  // offer is treated as "All" rather than clearing state, so it comes back if
  // the toggle goes back to a view that does offer it.
  const filterOptions = panel.filters?.options[scope]
  const activeOwner = filterOptions?.owners.some((o) => o.key === ownerFilter) ? ownerFilter : ''
  const activeStage = filterOptions?.stages.some((s) => s.key === stageFilter) ? stageFilter : ''
  const isFiltered = !!(activeOwner || activeStage)

  // Also resets on the scope and both filters — a narrowed list should start
  // from its own top, and Concentration's wider list is the only unfiltered
  // one long enough to have scrolled.
  useEffect(() => {
    setVisibleCount(ROW_CHUNK)
  }, [panel, scope, activeOwner, activeStage])

  const view = useMemo(
    () => (isFiltered ? panel.filters.viewFor(scope, activeOwner, activeStage) : panel.scopeViews?.[scope] ?? panel),
    [panel, scope, activeOwner, activeStage, isFiltered]
  )
  // Concentration is a genuinely different, focused view — not "Open
  // pipeline by stage" with an extra section. It has its own header
  // (title/value/note/stats, set in buildPipelinePanel), so the toggle
  // (there's nothing to toggle TO that would still match that header), the
  // stage bar chart, and the stage-to-stage conversion cards are all
  // beside the point here and are hidden outright — see this file's own
  // Milestone 6 log entry for the real user-facing bug this replaced.
  const isConcentration = !!panel.concentrationMode
  const leadsTitle = isConcentration
    ? 'Ranked by value'
    : scope === 'onHold'
    ? 'Biggest on-hold leads'
    : scope === 'active'
    ? 'Biggest active leads'
    : 'Biggest open leads'

  return (
    <div className="vip-dd-section-stack">
      {/* The header above (value/note/StatsGrid, rendered once by the
          parent DrilldownPanel from `panel` itself) intentionally does NOT
          react to this toggle — same precedent StageLeadsBody's own owner
          filter already set (that filter narrows the row list below
          without touching the header stats either). Making the header
          reactive would mean lifting this scope state up into the generic,
          panel-kind-agnostic wrapper, which every other kind would then
          carry the cost of for a feature only this one uses. The toggle's
          own effect is fully visible in the sections below instead — the
          value/lead-count line right under it, plus the stage bars and
          leads list resizing to match. */}
      {panel.scopeViews && !isConcentration && (
        <>
          {panel.filters && (
            <OwnerStageFilters
              owners={filterOptions.owners}
              ownerValue={activeOwner}
              onOwnerChange={setOwnerFilter}
              allOwnersCount={filterOptions.total}
              stages={filterOptions.stages}
              stageValue={activeStage}
              onStageChange={setStageFilter}
            />
          )}
          <div className="vip-seg-mini" role="tablist" aria-label="Which leads to show">
            {PIPELINE_SCOPES.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={scope === s.key}
                className={scope === s.key ? 'vip-seg-btn vip-active' : 'vip-seg-btn'}
                onClick={() => setScope(s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="vip-dd-hint">
            {view.value} · {view.note}
          </div>
        </>
      )}

      {!isConcentration && view.stageRows?.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">Where the value is sitting</div>
            <div className="vip-dd-hint">count · value · tap a stage for its leads</div>
          </div>
          {view.stageRows.map((s) => (
            <button key={s.label} type="button" className="vip-dd-stage-row" onClick={() => s.drill && onDrill(s.drill)}>
              <span className="vip-dd-stage-label">{s.label}</span>
              <span className="vip-dd-stage-track">
                <span className="vip-dd-stage-fill" style={{ width: s.pct, background: s.color }} />
              </span>
              <span className="vip-dd-stage-count">{s.count}</span>
              <span className="vip-dd-stage-value">{s.value}</span>
            </button>
          ))}
        </div>
      )}

      {!isConcentration && panel.convRows?.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">Stage-to-stage conversion</div>
            {panel.convRows.some((c) => c.skipped) && (
              <div className="vip-dd-hint">over 100% = leads skipped straight past that stage</div>
            )}
          </div>
          <div className="vip-dd-conv-row">
            {panel.convRows.map((c) => (
              <div
                key={c.label}
                className={c.skipped ? 'vip-dd-conv-card vip-dd-conv-card-skipped' : 'vip-dd-conv-card'}
                title={c.skipped ? 'Some leads reached this stage without ever being logged at the one before it, so this can read above 100%.' : undefined}
              >
                <div className="vip-dd-conv-label">{c.label}</div>
                <div className="vip-dd-conv-pct" style={{ color: c.color }}>
                  {c.pct}
                </div>
                <div className="vip-dd-conv-sub">{c.sub}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {isFiltered && view.topLeads.length === 0 && <p className="vip-empty">No leads match this filter.</p>}

      {view.topLeads?.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">{isFiltered ? 'Matching leads' : leadsTitle}</div>
            <div className="vip-dd-hint">
              {isConcentration
                ? `${view.topLeads.length} of ${view.topLeadsTotal} · value · running % of active pipeline`
                : isFiltered
                ? `${view.topLeads.length} of ${filterOptions.total} · by value`
                : 'by value'}
            </div>
          </div>
          {view.topLeads.slice(0, visibleCount).map((t) => (
            <Link key={t.leadId} to={`/leads/${t.leadId}`} className="vip-dd-lead-row">
              <span className="vip-dd-lead-party">{t.party}</span>
              <span className={t.chipClass}>{t.stage}</span>
              <BdmChip bdmEmployeeId={t.bdmEmployeeId} />
              <EmployeeLink id={t.ownerId} name={t.owner} className="vip-dd-lead-owner" />
              <span className="vip-dd-lead-value">{t.value}</span>
              {t.cumulativePct != null && <span className="vip-dd-lead-value">{t.cumulativePct}</span>}
            </Link>
          ))}
          {view.topLeads.length > visibleCount && (
            <ShowMoreRows
              shown={Math.min(visibleCount, view.topLeads.length)}
              total={view.topLeads.length}
              noun="leads"
              onShowMore={() => setVisibleCount((v) => v + ROW_CHUNK)}
            />
          )}
        </div>
      )}
    </div>
  )
}

// Second level of the pipeline drill-down — every lead at one stage, with an
// owner filter. Same panel chrome/row vocabulary as every other kind (this
// is a normal `panel`, just one DrilldownPanel pushed on the stack), so it
// reads as "the same drill-down screen, one level in" rather than a new UI.
function StageLeadsBody({ panel }) {
  const [ownerFilter, setOwnerFilter] = useState('')
  const [visibleCount, setVisibleCount] = useState(ROW_CHUNK)

  useEffect(() => {
    setOwnerFilter('')
  }, [panel])

  // Also resets on the owner filter itself — narrowing to one owner should
  // start from the top of THAT list, not wherever the unfiltered one had
  // scrolled to.
  useEffect(() => {
    setVisibleCount(ROW_CHUNK)
  }, [panel, ownerFilter])

  const rows = ownerFilter ? panel.leadRows.filter((r) => String(r.ownerId) === ownerFilter) : panel.leadRows

  return (
    <div className="vip-dd-section-stack">
      {panel.owners.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">Filter by owner</div>
          <select className="vip-select" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
            <option value="">All owners ({panel.leadRows.length})</option>
            {panel.owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.count})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Leads</div>
          <div className="vip-dd-hint">
            {rows.length} of {panel.leadRows.length} · by value
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="vip-empty">No leads for this owner at this stage.</p>
        ) : (
          <>
            {rows.slice(0, visibleCount).map((r) => (
              <Link key={r.leadId} to={`/leads/${r.leadId}`} className="vip-dd-lead-row">
                <span className="vip-dd-lead-party">{r.party}</span>
                <span className={r.chipClass}>{r.stage}</span>
                <BdmChip bdmEmployeeId={r.bdmEmployeeId} />
                <EmployeeLink id={r.ownerId} name={r.owner} className="vip-dd-lead-owner" />
                <span className="vip-dd-lead-value">{r.value}</span>
              </Link>
            ))}
            <ShowMoreRows
              shown={Math.min(visibleCount, rows.length)}
              total={rows.length}
              noun="leads"
              onShowMore={() => setVisibleCount((v) => v + ROW_CHUNK)}
            />
          </>
        )}
      </div>
    </div>
  )
}

function WinRateBody({ panel }) {
  return (
    <div className="vip-dd-section-stack">
      <div className="vip-dd-section">
        <div className="vip-dd-section-title">By exec</div>
        {panel.execRows.length === 0 ? (
          <p className="vip-empty">No decided leads in this period.</p>
        ) : (
          panel.execRows.map((e) => (
            <div key={e.name} className="vip-dd-contrib-row">
              <span className="vip-dd-contrib-label">{e.name}</span>
              <span className="vip-dd-hint vip-dd-contrib-hint">
                {e.won}W · {e.lost}L
              </span>
              <span className="vip-dd-contrib-value">{e.rate != null ? `${e.rate}%` : '—'}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

function ForecastBody({ panel }) {
  const [visibleCount, setVisibleCount] = useState(ROW_CHUNK)

  useEffect(() => {
    setVisibleCount(ROW_CHUNK)
  }, [panel])

  return (
    <div className="vip-dd-section-stack">
      {panel.fcBuckets.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">Expected to close, by month</div>
          <div className="vip-dd-fc-buckets">
            {panel.fcBuckets.map((b) => (
              <div key={b.label} className="vip-dd-fc-bucket">
                <div className="vip-dd-fc-weighted">{b.weighted}</div>
                <div className="vip-dd-fc-bar-wrap">
                  <div className="vip-dd-fc-bar" style={{ height: b.grossH }}>
                    <div className="vip-dd-fc-bar-fill" style={{ height: b.weightedH }} />
                  </div>
                </div>
                <div className="vip-dd-fc-label">{b.label}</div>
                <div className="vip-dd-hint">gross {b.gross}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="vip-dd-section">
        <div className="vip-dd-fc-head-row">
          <span>Lead</span>
          <span>Owner</span>
          <span>Confidence</span>
          <span>Value</span>
          <span>Est. close</span>
        </div>
        {panel.fcRows.slice(0, visibleCount).map((f) => (
          <Link key={f.leadId} to={`/leads/${f.leadId}`} className="vip-dd-fc-row">
            <span className="vip-dd-fc-party-col">
              <span className="vip-dd-fc-party">{f.party}</span>
              <BdmChip bdmEmployeeId={f.bdmEmployeeId} />
              <span className="vip-dd-hint">{f.sub}</span>
            </span>
            <EmployeeLink id={f.ownerId} name={f.owner} className="vip-dd-fc-owner" />
            <span className="vip-dd-fc-prob">
              <span className="vip-dd-prob-track">
                <span className="vip-dd-prob-fill" style={{ width: f.prob, background: f.probColor }} />
              </span>
              <span style={{ color: f.probColor }}>{f.prob}</span>
            </span>
            <span className="vip-dd-fc-value">{f.value}</span>
            <span className="vip-dd-fc-close" style={{ color: f.closeColor }}>
              {f.close}
            </span>
          </Link>
        ))}
        <ShowMoreRows
          shown={Math.min(visibleCount, panel.fcRows.length)}
          total={panel.fcRows.length}
          noun="leads"
          onShowMore={() => setVisibleCount((v) => v + ROW_CHUNK)}
        />
      </div>
    </div>
  )
}

const WORKLOAD_SORTS = [
  { key: 'count', label: 'By lead count' },
  { key: 'value', label: 'By pipeline value' },
]

// Genuinely new kind (buildWorkloadPanel in drilldownBuilders.js) — and a
// real inversion of every panel above it: the owner breakdown IS the whole
// body here, not a rollup sitting under a lead-level row list, since this
// metric has no lead-level list at all. Per the brief, each row links
// straight to that employee's own Sales Exec Profile instead of opening a
// redundant lead list. A plain `<Link>` is used rather than EmployeeLink —
// EmployeeLink exists for a name that has to nest INSIDE an already-linked
// row (a lead, a party); these rows have no outer link to nest inside, so
// the whole row is the link, same as `.vip-dd-age-row` elsewhere in this
// file. "Unassigned" (o.id null) renders as a plain, non-clickable row —
// there's no profile to send it to.
function WorkloadBody({ panel }) {
  const [sortBy, setSortBy] = useState('count')

  useEffect(() => {
    setSortBy('count')
  }, [panel])

  const sorted = [...panel.ownerRows].sort((a, b) => (sortBy === 'value' ? b.rawValue - a.rawValue : b.count - a.count))

  return (
    <div className="vip-dd-section-stack">
      {sorted.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-seg-mini" role="tablist" aria-label="Sort by">
            {WORKLOAD_SORTS.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={sortBy === s.key}
                className={sortBy === s.key ? 'vip-seg-btn vip-active' : 'vip-seg-btn'}
                onClick={() => setSortBy(s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="vip-dd-section">
        {sorted.length === 0 && <p className="vip-empty">No one currently holds an open lead.</p>}
        {sorted.map((o) => {
          const pct = sortBy === 'value' ? o.valuePct : o.countPct
          const rowContent = (
            <>
              <span className="vip-dd-avatar">{o.initials}</span>
              <span className="vip-dd-owner-name">{o.name}</span>
              <span className="vip-dd-owner-track">
                <span className="vip-dd-owner-fill" style={{ width: pct, background: '#7a6413' }} />
              </span>
              <span className="vip-dd-owner-count">{o.count}</span>
              <span className="vip-dd-owner-value">{o.value}</span>
            </>
          )
          return o.id ? (
            <Link key={o.id} to={`/employees/${o.id}`} className="vip-dd-owner-row vip-dd-owner-row-link">
              {rowContent}
            </Link>
          ) : (
            <div key="unassigned" className="vip-dd-owner-row">
              {rowContent}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const ON_HOLD_SORTS = [
  { key: 'age', label: 'Longest parked' },
  { key: 'value', label: 'Highest value' },
]

// Genuinely new kind (buildOnHoldInsightsPanel in drilldownBuilders.js) —
// deliberately read-only, no swipe/bulk actions (a hold is a deliberate
// pause, not a queue to clear, per the brief). Row layout reuses the
// existing .vip-dd-fc-* classes verbatim (ForecastBody's own party/owner/
// slot/value/date row shape already fits: party+sub, owner, a middle slot
// repurposed here to show days-parked instead of win probability, value,
// and a date column repurposed to show the resume date instead of an
// estimated close date) — no new CSS needed for the row itself.
function OnHoldInsightsBody({ panel }) {
  const [ownerFilter, setOwnerFilter] = useState('')
  const [sortBy, setSortBy] = useState('age')
  const [visibleCount, setVisibleCount] = useState(ROW_CHUNK)

  useEffect(() => {
    setOwnerFilter('')
    setSortBy('age')
    setVisibleCount(ROW_CHUNK)
  }, [panel])

  useEffect(() => {
    setVisibleCount(ROW_CHUNK)
  }, [ownerFilter, sortBy])

  const filtered = ownerFilter ? panel.rows.filter((r) => String(r.ownerId ?? 'unassigned') === ownerFilter) : panel.rows
  const sorted = [...filtered].sort((a, b) => (sortBy === 'value' ? b.rawValue - a.rawValue : b.days - a.days))

  return (
    <div className="vip-dd-section-stack">
      {/* Every one of these sections gates on panel.rows.length, not just
          panel.buckets.length — the builder always produces 5 bucket
          entries regardless of how many leads are on hold (each just reads
          0 when empty), so without this an empty on-hold pipeline showed a
          wall of five all-zero bars plus a pointless sort toggle above its
          own "Nothing is currently on hold" message. Caught live in the
          browser as a real sales_executive session with zero on-hold
          leads — the same "reads as a wall of zeros" failure mode
          CLAUDE.md's Today section already records for an earlier screen. */}
      {panel.rows.length > 0 && panel.buckets?.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">How long leads have been parked</div>
          {panel.buckets.map((b) => (
            <div key={b.key} className="vip-dd-owner-row">
              <span className="vip-dd-owner-name">{b.label}</span>
              <span className="vip-dd-owner-track">
                <span className="vip-dd-owner-fill" style={{ width: b.pct, background: '#7a6413' }} />
              </span>
              <span className="vip-dd-owner-count">{b.count}</span>
              <span className="vip-dd-owner-value">{b.value}</span>
            </div>
          ))}
        </div>
      )}

      {panel.rows.length > 0 && panel.ownerRows.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">{panel.ownerTitle}</div>
          {panel.ownerRows.map((o) => (
            <div key={o.name} className="vip-dd-owner-row">
              <span className="vip-dd-avatar">{o.initials}</span>
              <span className="vip-dd-owner-name">{o.name}</span>
              <span className="vip-dd-owner-track">
                <span className="vip-dd-owner-fill" style={{ width: o.pct, background: o.color }} />
              </span>
              <span className="vip-dd-owner-count">{o.count}</span>
              <span className="vip-dd-owner-value">{o.value}</span>
            </div>
          ))}
        </div>
      )}

      {/* The owner-filter + sort-toggle row itself: pointless with nothing
          to filter or sort, so the whole section is skipped rather than
          showing a live "Longest parked / Highest value" toggle over an
          empty list. */}
      {panel.rows.length > 0 && (
        <div className="vip-dd-section">
          {panel.ownerRows.length > 0 && (
            <div className="vip-stack-s" style={{ gap: 6, marginBottom: 10 }}>
              <div className="vip-fact-label">Owner</div>
              <select className="vip-select" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
                <option value="">All owners ({panel.rows.length})</option>
                {panel.ownerRows.map((o) => (
                  <option key={o.id ?? 'unassigned'} value={o.id ?? 'unassigned'}>
                    {o.name} ({o.count})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="vip-seg-mini" role="tablist" aria-label="Sort by">
            {ON_HOLD_SORTS.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={sortBy === s.key}
                className={sortBy === s.key ? 'vip-seg-btn vip-active' : 'vip-seg-btn'}
                onClick={() => setSortBy(s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="vip-dd-section">
        {sorted.length > 0 && (
          <div className="vip-dd-fc-head-row">
            <span>Lead</span>
            <span>Owner</span>
            <span>Days</span>
            <span>Value</span>
            <span>Resumes</span>
          </div>
        )}
        {sorted.length === 0 ? (
          <p className="vip-empty">{ownerFilter ? 'Nothing on hold for this owner.' : 'Nothing is currently on hold.'}</p>
        ) : (
          sorted.slice(0, visibleCount).map((r) => (
            <Link key={r.leadId} to={`/leads/${r.leadId}`} className="vip-dd-fc-row">
              <span className="vip-dd-fc-party-col">
                <span className="vip-dd-fc-party">{r.party}</span>
                <span className="vip-dd-hint">{r.sub}</span>
              </span>
              <EmployeeLink id={r.ownerId} name={r.owner} className="vip-dd-fc-owner" />
              <span className="vip-dd-fc-prob">{r.days}d</span>
              <span className="vip-dd-fc-value">{r.value}</span>
              <span className="vip-dd-fc-close">{r.resumeDate}</span>
            </Link>
          ))
        )}
        <ShowMoreRows
          shown={Math.min(visibleCount, sorted.length)}
          total={sorted.length}
          noun="leads"
          onShowMore={() => setVisibleCount((v) => v + ROW_CHUNK)}
        />
      </div>
    </div>
  )
}

function MixBody({ panel }) {
  return (
    <div className="vip-dd-section-stack">
      <div className="vip-dd-mix-row">
        <DonutChart segments={panel.mixRows} size={136} centerValue={panel.mixTotal} centerLabel={panel.mixUnit} />
        <div className="vip-dd-mix-legend">
          {panel.mixRows.map((m) => (
            <div key={m.label} className="vip-dd-mix-legend-row">
              <span className="vip-dd-legend-swatch" style={{ background: m.color }} />
              <span className="vip-dd-mix-legend-label">{m.label}</span>
              <span className="vip-dd-mix-legend-count">{m.count}</span>
              <span className="vip-dd-hint">{m.share}</span>
              <span className="vip-dd-mix-legend-conv" style={{ color: m.convColor }}>{m.conv}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function LossBody({ panel }) {
  return (
    <div className="vip-dd-section-stack">
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Reason · count · value</div>
        </div>
        {panel.lossRows.map((l) => (
          <div key={l.label} className="vip-dd-stage-row">
            <span className="vip-dd-stage-label">{l.label}</span>
            <span className="vip-dd-stage-track">
              <span className="vip-dd-stage-fill vip-dd-stage-fill-loss" style={{ width: l.pct }} />
            </span>
            <span className="vip-dd-stage-count">{l.count}</span>
            <span className="vip-dd-stage-value">{l.value}</span>
          </div>
        ))}
      </div>

      {panel.compRows.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">Lost to competitor</div>
          <div className="vip-dd-comp-row">
            {panel.compRows.map((c) => (
              <div key={c.name} className="vip-dd-comp-card">
                <div className="vip-dd-hint">{c.name}</div>
                <div className="vip-dd-comp-count">{c.count}</div>
                <div className="vip-dd-hint">{c.value}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="vip-dd-section">
        <div className="vip-dd-section-title">Lost leads</div>
        {panel.lostLeads.map((l) => (
          <Link key={l.leadId} to={`/leads/${l.leadId}`} className="vip-dd-lead-row">
            <span className="vip-dd-lead-party">{l.party}</span>
            <BdmChip bdmEmployeeId={l.bdmEmployeeId} />
            <span className="vip-dd-hint">{l.reason}</span>
            <EmployeeLink id={l.ownerId} name={l.owner} className="vip-dd-lead-owner" />
            <span className="vip-dd-lead-value">{l.value}</span>
            <span className="vip-dd-hint">{l.date}</span>
          </Link>
        ))}
      </div>
    </div>
  )
}

// Today's two follow-up-based queue rows (Overdue follow-ups / Due today,
// src/pages/Home.jsx) — unlike the `ageing` kind's rows, a follow-up doesn't
// always resolve to a lead (party is optional), so it can't reuse
// AgeingBody's Link-per-row markup. Reuses FollowUpList as-is (mark-done
// checkbox, party link only when a lead_id exists) instead of a third copy
// of that row shape.
function FollowUpBody({ panel }) {
  return (
    <div className="vip-dd-section-stack">
      <div className="vip-dd-section">
        <FollowUpList
          followUps={panel.followUps}
          viewerId={panel.viewerId}
          onMarkDone={panel.onMarkDone}
          onCancel={panel.onCancel}
          onReschedule={panel.onReschedule}
          onLogActivity={panel.onLogActivity}
          lockedIds={panel.lockedIds}
          emptyLabel="Nothing here."
        />
      </div>
    </div>
  )
}

// One exec, one day (Dashboard's Today period — see src/lib/dayReview.js's
// buildDaySheetPanel). Grouped by kind rather than one chronological stream:
// follow-ups → activities → lead changes, in the order a manager actually
// asks (what got missed, what they logged, what they changed). Read-only
// except the Reschedule buttons — no commenting, reassigning or flagging.
const RESCHEDULE_PRESETS = [
  { label: 'Tomorrow', days: 1 },
  { label: '+2 days', days: 2 },
  { label: '+1 week', days: 7 },
]

function addDaysTo(dateISO, n) {
  const [y, m, d] = dateISO.split('-').map(Number)
  return toISODate(new Date(y, m - 1, d + n))
}

// Caps, then a "+N more" line — the panel summarises a day, it isn't a full
// log viewer. Each block has its own cap because they have different natural
// lengths (§5.3–5.5). A real button, not a static caption: tapping it opens
// the full list as its own sub-panel via onExpand (see DaySheetBody's onDrill
// calls below) — same "‹ Back" stack DrilldownPanel already uses for
// Pipeline's stage → lead-list drill. It does NOT inline-expand in place:
// a busy exec's day can carry 60+ activities, and dumping all of them into
// this same scroll would defeat the point of a day *summary* — this was a
// real, reported problem with the first version of this fix, not a
// hypothetical one. This button was a plain non-interactive <div> before
// either version — styled identically to .vip-dd-more-row elsewhere in this
// app (ClosureForecastCard/LeadsByCategoryCard/NeedsAttentionCard), so it
// looked clickable and never was.
function MoreLine({ shown, total, noun, onExpand }) {
  if (total <= shown) return null
  return (
    <button type="button" className="vip-dd-more-line" onClick={onExpand}>
      +{total - shown} more {noun}
    </button>
  )
}

// The three day-sheet row shapes, each used both in DaySheetBody's own
// capped preview and in DayItemsBody's full list below — one definition per
// shape so the preview and the "+N more" destination can't drift apart.
function CompletedFollowUpRow({ r }) {
  return (
    <div className="vip-day-fu-row">
      <span className="vip-day-fu-dot" />
      {r.leadId ? (
        <Link to={`/leads/${r.leadId}`} className="vip-day-fu-party">
          {r.party}
        </Link>
      ) : (
        <span className="vip-day-fu-party">{r.party}</span>
      )}
      <span className="vip-day-fu-when">{r.closed}</span>
    </div>
  )
}

function ChangeRow({ c }) {
  return (
    <div className="vip-day-change-row">
      <span className="vip-day-log-time">{c.time}</span>
      <span className="vip-day-log-main">
        {c.leadId ? (
          <Link to={`/leads/${c.leadId}`} className="vip-day-log-party">
            {c.party}
          </Link>
        ) : (
          <span className="vip-day-log-party">{c.party}</span>
        )}
        <span className="vip-day-diff">
          <span className="vip-day-diff-label">{c.label}</span>
          {c.type === 'stage' ? (
            <>
              {c.oldStage && (
                <>
                  <span className={c.oldStage.chipClass}>{c.oldStage.label}</span>
                  <span className="vip-day-diff-arrow">→</span>
                </>
              )}
              <span className={c.newStage.chipClass}>{c.newStage.label}</span>
            </>
          ) : c.type === 'created' ? (
            <span className="vip-day-diff-new">{c.detail ?? 'New lead'}</span>
          ) : (
            <>
              {c.oldText && (
                <>
                  <span className="vip-day-diff-old">{c.oldText}</span>
                  <span className="vip-day-diff-arrow">→</span>
                </>
              )}
              <span className="vip-day-diff-new" style={{ color: c.newColor }}>
                {c.newText ?? '—'}
              </span>
            </>
          )}
        </span>
      </span>
    </div>
  )
}

// A capped block's "+N more" opens this — the full list, on its own,
// pushed onto DrilldownPanel's stack rather than grown in place. Reuses
// the exact same row components DaySheetBody's preview uses.
function DayItemsBody({ panel }) {
  const [expanded, setExpanded] = useState({})
  return (
    <div className="vip-dd-section-stack">
      <div className="vip-dd-section">
        {panel.items.length === 0 ? (
          <p className="vip-empty">Nothing here.</p>
        ) : panel.variant === 'completed' ? (
          panel.items.map((r) => <CompletedFollowUpRow key={r.id} r={r} />)
        ) : panel.variant === 'changes' ? (
          panel.items.map((c) => <ChangeRow key={c.id} c={c} />)
        ) : (
          panel.items.map((a) => (
            <ActivityLogRow
              key={a.id}
              a={a}
              expanded={!!expanded[a.id]}
              onExpandNotes={() => setExpanded((e) => ({ ...e, [a.id]: true }))}
            />
          ))
        )}
      </div>
    </div>
  )
}

function DaySheetBody({ panel, onDrill }) {
  const [rescheduling, setRescheduling] = useState(null) // follow-up id
  const [dateValue, setDateValue] = useState('')
  const [moved, setMoved] = useState({}) // id -> new date, for rows that left
  const [error, setError] = useState(null)
  const [expanded, setExpanded] = useState({})

  useEffect(() => {
    setRescheduling(null)
    setMoved({})
    setError(null)
    setExpanded({})
  }, [panel])

  async function handleReschedule(id, dueDate) {
    const { error: err } = await panel.onReschedule(id, dueDate)
    if (err) {
      setError(errorMessage(err))
      return
    }
    // The row leaves the missed group immediately (§5.3) — this panel's own
    // snapshot, not a refetch of the whole day.
    setMoved((m) => ({ ...m, [id]: dueDate }))
    setRescheduling(null)
    setDateValue('')
  }

  const fu = panel.followUps
  const missedRows = fu.missedRows.filter((r) => !moved[r.id])
  const openRows = fu.pendingRows.filter((r) => !moved[r.id])
  const completed = fu.completedRows.slice(0, 3)
  const activities = panel.activities.slice(0, 4)
  const changes = panel.changeRows.slice(0, 5)

  const openLabel = fu.isPast ? 'Missed — needs a new date' : 'Still open'
  const openList = fu.isPast ? missedRows : openRows

  return (
    <div className="vip-dd-section-stack">
      {/* ---- block 1: follow-ups ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Follow-ups lined up</div>
          <div className="vip-dd-hint">
            {fu.due} due · {fu.done} completed · {fu.isPast ? `${fu.missed} missed` : `${fu.pending} open`}
          </div>
        </div>

        {fu.due === 0 ? (
          <p className="vip-empty">None were due this day.</p>
        ) : (
          <>
            <div className="vip-day-split">
              <span style={{ flex: fu.done, background: 'var(--vip-won)' }} />
              <span style={{ flex: fu.isPast ? fu.missed : fu.pending, background: fu.isPast ? 'var(--vip-lost)' : 'var(--vip-status-warn)' }} />
            </div>

            {openList.length > 0 && (
              <div className="vip-day-missed">
                <span className="vip-day-missed-title">{openLabel}</span>
                {openList.map((r) => (
                  <div key={r.id} className="vip-day-missed-row">
                    <span className="vip-day-missed-main">
                      {r.leadId ? (
                        <Link to={`/leads/${r.leadId}`} className="vip-day-fu-party">
                          {r.party}
                        </Link>
                      ) : (
                        <span className="vip-day-fu-party">{r.party}</span>
                      )}
                      <span className="vip-day-fu-sub">{r.due}</span>
                    </span>
                    {r.stage && <span className={r.stage.chipClass}>{r.stage.label}</span>}
                    <button type="button" className="vip-day-resched" onClick={() => { setRescheduling(r.id); setDateValue('') }}>
                      Reschedule
                    </button>
                  </div>
                ))}
                {rescheduling != null && (
                  <div className="vip-action-panel">
                    <span className="vip-action-panel-title">New date</span>
                    {RESCHEDULE_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        className="vip-action-opt"
                        onClick={() => handleReschedule(rescheduling, addDaysTo(todayISO(), p.days))}
                      >
                        {p.label}
                      </button>
                    ))}
                    <input type="date" className="vip-input vip-input-inline" value={dateValue} onChange={(e) => setDateValue(e.target.value)} />
                    <button type="button" className="vip-action-opt vip-active" disabled={!dateValue} onClick={() => handleReschedule(rescheduling, dateValue)}>
                      Save
                    </button>
                    <button type="button" className="vip-action-close" onClick={() => setRescheduling(null)}>
                      Cancel
                    </button>
                  </div>
                )}
                {error && <p className="vip-error" role="alert">{error}</p>}
              </div>
            )}

            {completed.map((r) => (
              <CompletedFollowUpRow key={r.id} r={r} />
            ))}
            <MoreLine
              shown={completed.length}
              total={fu.completedRows.length}
              noun="completed"
              onExpand={() =>
                onDrill({
                  kind: 'dayItems',
                  variant: 'completed',
                  avatar: panel.avatar,
                  eyebrow: panel.title,
                  title: 'Follow-ups completed',
                  items: fu.completedRows,
                })
              }
            />
          </>
        )}
      </div>

      {/* ---- block 2: activities ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Activities logged</div>
          {/* loggedCount, not the list's length — the list also carries
              meetings they only went along to, which are never counted. */}
          <div className="vip-dd-hint">
            {panel.loggedCount ?? panel.activities.length} that day
            {panel.accompaniedCount > 0 && ` · ${panel.accompaniedCount} accompanied`}
          </div>
        </div>
        {panel.activities.length === 0 ? (
          <p className="vip-empty">Nothing logged this day.</p>
        ) : (
          <>
            {activities.map((a) => (
              <ActivityLogRow
                key={a.id}
                a={a}
                expanded={!!expanded[a.id]}
                onExpandNotes={() => setExpanded((e) => ({ ...e, [a.id]: true }))}
              />
            ))}
            <MoreLine
              shown={activities.length}
              total={panel.activities.length}
              noun="activities"
              onExpand={() =>
                onDrill({
                  kind: 'dayItems',
                  variant: 'activities',
                  avatar: panel.avatar,
                  eyebrow: panel.title,
                  title: 'Activities logged',
                  items: panel.activities,
                })
              }
            />
          </>
        )}
      </div>

      {/* ---- block 3: lead changes ---- */}
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Changes made to leads</div>
          <div className="vip-dd-hint">
            {panel.changeCount > 0
              ? `${panel.changeCount} edit${panel.changeCount === 1 ? '' : 's'} across ${panel.changedLeadCount} lead${panel.changedLeadCount === 1 ? '' : 's'}`
              : panel.createdCount > 0
                ? `${panel.createdCount} lead${panel.createdCount === 1 ? '' : 's'} created · no edits`
                : 'no edits'}
          </div>
        </div>
        {panel.changesUnavailable ? (
          <p className="vip-empty">Change history isn&apos;t available — the audit trail migration hasn&apos;t been run yet.</p>
        ) : panel.changeRows.length === 0 ? (
          // "Nothing was recorded" and "this rep changed nothing" are
          // different facts and must not look the same (§3.3).
          <p className="vip-empty">
            {panel.changeLogStart ? `No changes logged this day. Change history starts ${panel.changeLogStart}.` : 'No changes logged this day.'}
          </p>
        ) : (
          <>
            {changes.map((c) => (
              <ChangeRow key={c.id} c={c} />
            ))}
            <MoreLine
              shown={changes.length}
              total={panel.changeRows.length}
              noun="changes"
              onExpand={() =>
                onDrill({
                  kind: 'dayItems',
                  variant: 'changes',
                  avatar: panel.avatar,
                  eyebrow: panel.title,
                  title: 'Changes made to leads',
                  items: panel.changeRows,
                })
              }
            />
          </>
        )}
      </div>

      <div className="vip-day-foot">
        <span>
          <span className="vip-day-foot-label">Tomorrow</span>
          <span className="vip-day-foot-text">
            {' '}
            {panel.tomorrow.followUps} follow-up{panel.tomorrow.followUps === 1 ? '' : 's'} booked · {panel.tomorrow.siteVisits} site
            visit{panel.tomorrow.siteVisits === 1 ? '' : 's'}
          </span>
        </span>
        {canOpenEmployeeProfiles(panel.employeeRole) && (
          <Link to={`/employees/${panel.employeeId}`} className="vip-dd-open-link">
            Open full profile →
          </Link>
        )}
      </div>
    </div>
  )
}

// The popup behind Today's "New leads created" and "Deals won" tiles
// (buildDayTilePanel in dayReview.js). Both tiles share this one body: a person
// breakdown, then one row per lead or deal, in the same row shape the Orders
// booked popup uses. Everything is already in `panel`, so it opens fully drawn.
function DayTileBody({ panel }) {
  const [visible, setVisible] = useState(DEAL_CHUNK)

  useEffect(() => {
    setVisible(DEAL_CHUNK)
  }, [panel])

  const { people, list } = panel
  const shown = list.rows.slice(0, visible)

  // A tile with 0 on it is clickable too — say so plainly rather than draw an
  // empty frame.
  if (list.rows.length === 0) return <p className="vip-empty">{list.empty}</p>

  return (
    <div className="vip-dd-section-stack">
      {/* Drawn here, not as the panel's own `stats`: a root-level stats grid
          is a flex child of the fixed-height panel with overflow hidden, so a
          long list below squashes it to ~1px (it does, today, on the Lead data
          completeness popup). Inside the body it can't shrink. */}
      <StatsGrid stats={panel.figures} />

      {people.show && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-head">
            <div className="vip-dd-section-title">{people.title}</div>
          </div>
          {people.rows.map((p) => (
            <div key={p.key} className="vip-act-row">
              <div className="vip-act-row-main">
                <span className="vip-dd-avatar vip-dd-avatar-sm">{p.initials}</span>
                <EmployeeLink id={p.id} name={p.name} className="vip-dd-contrib-label" />
                <span className="vip-dd-contrib-track">
                  <span className="vip-dd-contrib-fill" style={{ width: p.pct }} />
                </span>
                <span className="vip-dd-contrib-value">{p.count}</span>
              </div>
              <div className="vip-act-row-sub">
                <span>{p.sub}</span>
              </div>
            </div>
          ))}
          {people.idle.length > 0 && (
            <p className="vip-dd-hint" style={{ marginTop: 8 }}>
              {people.idleLabel}: {people.idle.join(', ')}
            </p>
          )}
        </div>
      )}

      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">{list.title}</div>
        </div>
        {shown.map((r) => (
          <div key={r.id} className="vip-dd-log-row">
            <div className="vip-dd-log-when">
              <span>{r.time}</span>
            </div>
            <div className="vip-dd-log-main">
              <div className="vip-dd-log-head">
                <Link to={`/leads/${r.leadId}`} className="vip-dd-log-party">
                  {r.name}
                </Link>
                <BdmChip bdmEmployeeId={r.bdmId} />
                {r.stage && (
                  <span className={r.stage.chipClass} title="Where the lead stands now">
                    {r.stage.label}
                  </span>
                )}
              </div>
              <div className="vip-dd-log-notes">
                {people.show && r.personName && (
                  <>
                    {list.verb} <EmployeeLink id={r.personId} name={r.personName} />
                  </>
                )}
                {r.meta && `${people.show && r.personName ? ' · ' : ''}${r.meta}`}
              </div>
            </div>
            <div className="vip-bk-deal-value" title={r.hasValue ? undefined : list.noValueTitle}>
              {r.value}
            </div>
          </div>
        ))}
        <ShowMoreRows shown={shown.length} total={list.rows.length} noun={list.noun} onShowMore={() => setVisible((v) => v + DEAL_CHUNK)} />
      </div>
    </div>
  )
}

// The `records` kind (src/lib/bdmPopups.js): a header, four figures and one or
// more dated lists — the popups behind the business development manager's target
// rows and tiles. A row is { key, when, whenSub?, name, to?, chip?, meta, value }:
// the date it is about on the left, the thing's name (a link when `to` is set)
// with its stage chip and a quiet line, and a figure on the right. Same row
// markup as the Today tiles' list (DayTileBody), so the two read as one family.
// The figures are drawn here, not as the panel's own `stats`, for the reason
// DayTileBody gives: a root-level stats grid shrinks to ~1px under a long list.
function RecordsBody({ panel }) {
  const [visible, setVisible] = useState({})

  useEffect(() => {
    setVisible({})
  }, [panel])

  const allEmpty = panel.sections.every((s) => s.rows.length === 0)

  return (
    <div className="vip-dd-section-stack">
      <StatsGrid stats={panel.figures} />

      {allEmpty ? (
        <p className="vip-empty">{panel.empty}</p>
      ) : (
        panel.sections.map((section) => {
          const count = visible[section.key] ?? DEAL_CHUNK
          const shown = section.rows.slice(0, count)
          return (
            <div key={section.key} className="vip-dd-section">
              <div className="vip-dd-section-head">
                <div className="vip-dd-section-title">
                  {section.title}
                  {panel.sections.length > 1 ? ` · ${section.rows.length}` : ''}
                </div>
                {section.hint && <div className="vip-dd-hint">{section.hint}</div>}
              </div>
              {section.rows.length === 0 && <p className="vip-dd-hint">{section.empty}</p>}
              {shown.map((r) => (
                <div key={r.key} className="vip-dd-log-row">
                  <div className="vip-dd-log-when">
                    <span>{r.when}</span>
                    {r.whenSub && <span>{r.whenSub}</span>}
                  </div>
                  <div className="vip-dd-log-main">
                    <div className="vip-dd-log-head">
                      {r.to ? (
                        <Link to={r.to} className="vip-dd-log-party">
                          {r.name}
                        </Link>
                      ) : (
                        <span className="vip-dd-log-party">{r.name}</span>
                      )}
                      {r.chip && <span className={r.chip.chipClass}>{r.chip.label}</span>}
                    </div>
                    {r.meta && <div className="vip-dd-log-notes">{r.meta}</div>}
                  </div>
                  {r.value != null && <div className="vip-bk-deal-value">{r.value}</div>}
                </div>
              ))}
              <ShowMoreRows
                shown={shown.length}
                total={section.rows.length}
                noun={section.noun}
                onShowMore={() => setVisible((v) => ({ ...v, [section.key]: count + DEAL_CHUNK }))}
              />
            </div>
          )
        })
      )}
    </div>
  )
}

// Genuinely new kind (buildCompletenessPanel in drilldownBuilders.js) — the
// final panel of this feature. Reuses PRIMITIVES from two different existing
// kinds rather than either one's whole identity: the field bars below reuse
// `loss`'s `.vip-dd-stage-*` row shape (LossBody, above), and the per-lead
// rows reuse `loss`'s own `.vip-dd-lead-row` shape — see the builder's own
// header comment for why that's the right level of reuse, not a shortcut.
function CompletenessBody({ panel }) {
  const [ownerFilter, setOwnerFilter] = useState('')
  const [fieldFilter, setFieldFilter] = useState('')
  const [visibleCount, setVisibleCount] = useState(ROW_CHUNK)

  useEffect(() => {
    setOwnerFilter('')
    setFieldFilter('')
    setVisibleCount(ROW_CHUNK)
  }, [panel])

  useEffect(() => {
    setVisibleCount(ROW_CHUNK)
  }, [ownerFilter, fieldFilter])

  const filteredRows = panel.rows.filter((r) => {
    if (ownerFilter && String(r.ownerId ?? 'unassigned') !== ownerFilter) return false
    if (fieldFilter && !r.missingFields.includes(fieldFilter)) return false
    return true
  })

  return (
    <div className="vip-dd-section-stack">
      {/* Gated on panel.rows.length, same "don't show a wall of meaningless
          bars when there's nothing to check" rule panel 4's own empty-state
          fix established — a zero-open-lead scope would otherwise show six
          0%-complete-looking bars that mean nothing. */}
      {panel.rows.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">Field completeness</div>
          {panel.fieldStats.map((f) => (
            <div key={f.key} className="vip-dd-stage-row">
              <span className="vip-dd-stage-label">{f.label}</span>
              <span className="vip-dd-stage-track">
                <span className="vip-dd-stage-fill" style={{ width: f.pct }} />
              </span>
              <span className="vip-dd-stage-count">{f.count}</span>
              <span className="vip-dd-stage-value">{f.pct}</span>
            </div>
          ))}
        </div>
      )}

      {panel.rows.length > 0 && panel.ownerRows.length > 0 && (
        <div className="vip-dd-section">
          <div className="vip-dd-section-title">{panel.ownerTitle}</div>
          {panel.ownerRows.map((o) => (
            <div key={o.name} className="vip-dd-owner-row">
              <span className="vip-dd-avatar">{o.initials}</span>
              <span className="vip-dd-owner-name">{o.name}</span>
              <span className="vip-dd-owner-track">
                <span className="vip-dd-owner-fill" style={{ width: o.pct, background: o.color }} />
              </span>
              <span className="vip-dd-owner-count">{o.count}</span>
              <span className="vip-dd-owner-value">{o.value}</span>
            </div>
          ))}
        </div>
      )}

      {/* Owner dropdown + field-filter chips — pointless controls over an
          empty list, so the whole section is skipped rather than shown
          disabled, same treatment panels 3/4 already give this exact
          situation. */}
      {panel.rows.length > 0 && (panel.ownerRows.length > 0 || panel.fieldFilters.length > 0) && (
        <div className="vip-dd-section">
          {panel.ownerRows.length > 0 && (
            <div className="vip-stack-s" style={{ gap: 6, marginBottom: 10 }}>
              <div className="vip-fact-label">Owner</div>
              <select className="vip-select" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
                <option value="">All owners ({panel.rows.length})</option>
                {panel.ownerRows.map((o) => (
                  <option key={o.id ?? 'unassigned'} value={o.id ?? 'unassigned'}>
                    {o.name} ({o.count})
                  </option>
                ))}
              </select>
            </div>
          )}
          {panel.fieldFilters.length > 0 && (
            <div className="vip-stack-s" style={{ gap: 6 }}>
              <div className="vip-fact-label">Missing field</div>
              <div className="vip-chip-wrap">
                <button type="button" className="vip-chip-select" aria-pressed={fieldFilter === ''} onClick={() => setFieldFilter('')}>
                  All
                </button>
                {panel.fieldFilters.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className="vip-chip-select"
                    aria-pressed={fieldFilter === f.key}
                    onClick={() => setFieldFilter(f.key)}
                  >
                    Missing {f.label} ({f.missing})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Leads</div>
          <div className="vip-dd-hint">
            {filteredRows.length !== panel.rows.length ? `${filteredRows.length} of ${panel.rows.length}` : `${panel.rows.length} total`}
          </div>
        </div>
        {filteredRows.length === 0 ? (
          <p className="vip-empty">{panel.rows.length === 0 ? 'No open leads to check right now.' : 'No leads match this filter.'}</p>
        ) : (
          filteredRows.slice(0, visibleCount).map((r) => (
            <Link key={r.leadId} to={`/leads/${r.leadId}`} className="vip-dd-lead-row">
              <span className="vip-dd-lead-party">{r.party}</span>
              <span className="vip-dd-hint">{r.missingSummary}</span>
              <EmployeeLink id={r.ownerId} name={r.owner} className="vip-dd-lead-owner" />
              <span className="vip-dd-lead-value">{r.pctLabel}</span>
            </Link>
          ))
        )}
        <ShowMoreRows
          shown={Math.min(visibleCount, filteredRows.length)}
          total={filteredRows.length}
          noun="leads"
          onShowMore={() => setVisibleCount((v) => v + ROW_CHUNK)}
        />
      </div>
    </div>
  )
}

// The business development manager's "Architects to meet" list
// (buildArchitectsToMeetPanel). Reuses Today's own architect rows
// (.vip-arch-row, theme section 31) so the list reads the same in both places.
function ArchitectsBody({ panel }) {
  return (
    <div className="vip-dd-section-stack">
      <div className="vip-dd-section">
        <div className="vip-dd-section-head">
          <div className="vip-dd-section-title">Architects</div>
          <div className="vip-dd-hint">most overdue first</div>
        </div>
        {panel.architectRows.length === 0 ? (
          <p className="vip-empty">Every architect in your portfolio has been met recently.</p>
        ) : (
          <div className="vip-arch-list">
            {panel.architectRows.map((r) => (
              <Link key={r.id} to={`/architects/${r.id}`} className="vip-arch-row">
                <span className="vip-arch-row-main">
                  <span className="vip-arch-row-name">{r.name}</span>
                  <span className="vip-arch-row-meta">{r.meta}</span>
                </span>
                <span className="vip-arch-row-days">{r.days}</span>
                <span className="vip-bdm-updates-chevron" aria-hidden="true">
                  ›
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

const BODIES = {
  architects: ArchitectsBody,
  log: LogBody,
  ageing: AgeingBody,
  followup: FollowUpBody,
  daySheet: DaySheetBody,
  dayItems: DayItemsBody,
  dayTile: DayTileBody,
  records: RecordsBody,
  attain: AttainBody,
  activities: ActivitiesBody,
  booked: BookedBody,
  sources: SourcesBody,
  rfqBreakdown: RfqBreakdownBody,
  pipeline: PipelineBody,
  stageLeads: StageLeadsBody,
  winrate: WinRateBody,
  forecast: ForecastBody,
  mix: MixBody,
  loss: LossBody,
  onHoldInsights: OnHoldInsightsBody,
  workload: WorkloadBody,
  completeness: CompletenessBody,
}

// `panel` (the prop) is always the root of the drill-down; `stack` holds any
// deeper panels a body pushed via onDrill — PipelineBody's stage rows → that
// stage's lead list, and DaySheetBody's "+N more" lines → the full list for
// that one block (dayItems). The deepest one renders, "‹ Back" pops one
// level, ✕ closes the whole thing. Resets whenever the caller opens a
// different root panel.
// A target-bearing cell's own panel (log/attain, single-employee only —
// see targetRowFor's own comment) carries `panel.cancelTarget = { id }` when
// the viewer is allowed to delete it (owner only, see deleteTarget's
// comment). Same two-step confirm shape DeletePartySection.jsx already uses
// elsewhere in this app (a plain trigger, then an inline "Remove this
// target?" row with Confirm/Cancel) — never a native window.confirm, which
// this codebase avoids everywhere.
function CancelTargetControl({ cancelTarget, onCancelTarget }) {
  const [confirming, setConfirming] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState(null)

  async function handleConfirm() {
    setCancelling(true)
    setError(null)
    const { error: err } = await onCancelTarget(cancelTarget)
    setCancelling(false)
    if (err) {
      setError(errorMessage(err))
      return
    }
    // Success: the caller already closed the panel and removed the row from
    // its own targets state (see Dashboard.jsx's handleCancelTarget) — this
    // component unmounts along with the rest of the panel on the next render.
  }

  return (
    <div className="vip-dd-cancel-target">
      {confirming ? (
        <div className="vip-btn-row" style={{ alignItems: 'center' }}>
          <span style={{ fontSize: 13, color: 'var(--vip-body)', flex: 1 }}>Remove this target?</span>
          <button
            type="button"
            className="vip-btn vip-btn-danger vip-btn-sm"
            style={{ width: 'auto', flex: '0 0 auto' }}
            disabled={cancelling}
            onClick={handleConfirm}
          >
            {cancelling ? 'Removing…' : 'Confirm'}
          </button>
          <button
            type="button"
            className="vip-btn vip-btn-secondary vip-btn-sm"
            style={{ width: 'auto', flex: '0 0 auto' }}
            onClick={() => setConfirming(false)}
            disabled={cancelling}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className="vip-btn-link" style={{ color: 'var(--vip-lost)' }} onClick={() => setConfirming(true)}>
          Cancel this target
        </button>
      )}
      {error && <p className="vip-error" role="alert" style={{ marginTop: 6 }}>{error}</p>}
    </div>
  )
}

// The Office chips every filterable popup carries, drawn once here rather than
// by each body (see src/lib/officeScope.js). It sits above the stat tiles
// because it governs them: picking an office rebuilds the whole popup. While
// the lookup is on its way it holds the row's place with a muted line, so the
// popup doesn't jump when the chips arrive; if the lookup failed there are no
// chips at all (`options` stays null) rather than a filter that can't work.
// One choice is no filter, so it hides — unless an office is already picked,
// when "All" must stay reachable.
function OfficeFilter({ loading, options, value, hidesTargets, onChange }) {
  if (!options) {
    if (!loading) return null
    return (
      <div className="vip-dd-section">
        <div className="vip-fact-label">Office</div>
        <div className="vip-dd-hint">Loading offices…</div>
      </div>
    )
  }
  if (options.length < 2 && !value) return null
  return (
    <div className="vip-dd-section">
      <ChipFacet label="Office" options={options} value={value} onChange={onChange} />
      {value && hidesTargets && (
        <div className="vip-dd-hint">Targets are set across every office, so they aren't shown for a single one.</div>
      )}
    </div>
  )
}

// `panel` (the prop) is always the root of the drill-down; `stack` holds any
// deeper panels a body pushed via onDrill — PipelineBody's stage rows → that
// stage's lead list, and DaySheetBody's "+N more" lines → the full list for
// that one block (dayItems). The deepest one renders, "‹ Back" pops one
// level, ✕ closes the whole thing. Resets whenever the caller opens a
// different root panel.
function DrilldownPanel({ panel, onClose, onCancelTarget }) {
  const [stack, setStack] = useState([])
  const [officePick, setOfficePick] = useState({ popup: '', key: OFFICE_ALL })

  // The Office filter. A builder that can be narrowed to one office leaves
  // `panel.office` (src/lib/officeScope.js); everything below is the shell's
  // half of it. The lookup it needs (lead id → office) is fetched only while
  // such a popup is open.
  const officeSpec = panel?.office ?? null
  const { directory, loading: officeLoading } = useOfficeDirectory(Boolean(officeSpec))
  // The pick belongs to ONE popup: a different popup opening starts at "All".
  // Keyed on what names it, not on the panel object — a screen that refreshes
  // its data rebuilds the same popup, and that must not drop the office chosen.
  const popupId = panel ? `${panel.kind}|${panel.eyebrow}|${panel.title}` : ''
  const officeKey = officePick.popup === popupId ? officePick.key : OFFICE_ALL

  // The panel as the chosen office sees it: the SAME builder run again over
  // that office's rows, so every figure follows, not only the list.
  const scoped = useMemo(() => {
    if (!panel || !officeSpec || officeKey === OFFICE_ALL || !directory) return panel
    const rebuilt = officeSpec.rebuild(createOfficeScope(officeKey, directory))
    // Named so a body that makes a file (the Stale leads download) can say
    // which office it was cut to.
    return rebuilt ? { ...rebuilt, officeLabel: officeChipLabel(officeKey) } : panel
  }, [panel, officeSpec, officeKey, directory])
  // Offered from the UNFILTERED popup, so picking an office never shrinks the
  // chips underneath it.
  const officeOptions = useMemo(
    () => (officeSpec && directory ? officeChoices(officeSpec.leadIds(), directory) : null),
    [officeSpec, directory]
  )

  // A deeper panel was built from the previous office's rows; drop it.
  useEffect(() => {
    setStack([])
  }, [scoped])

  if (!panel) return null

  const current = stack.length ? stack[stack.length - 1] : scoped
  const Body = BODIES[current.kind]

  return (
    <>
      <div className="vip-dd-backdrop" onClick={onClose} />
      <div className="vip-dd-panel" role="dialog" aria-modal="true" aria-labelledby="vip-dd-panel-title">
        {stack.length > 0 && (
          <button type="button" className="vip-dd-back" onClick={() => setStack((s) => s.slice(0, -1))}>
            ‹ Back
          </button>
        )}
        <div className="vip-dd-head">
          {/* The day sheet leads with the exec's own avatar instead of a
              headline figure — it's about a person's day, not one metric. */}
          {current.avatar && <span className="vip-dd-avatar vip-dd-head-avatar">{current.avatar}</span>}
          <div className="vip-dd-head-text">
            <div className="vip-dd-eyebrow">{current.eyebrow}</div>
            <h2 className="vip-dd-title" id="vip-dd-panel-title">{current.title}</h2>
            {current.value != null && (
              <div className="vip-dd-value-row">
                <span className="vip-dd-value">{current.value}</span>
                {current.delta && <span className="vip-dd-delta">{current.delta}</span>}
              </div>
            )}
            {current.note && <div className="vip-dd-note">{current.note}</div>}
          </div>
          <button type="button" className="vip-dd-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {stack.length === 0 && officeSpec && (
          <OfficeFilter
            loading={officeLoading}
            options={officeOptions}
            value={officeKey}
            hidesTargets={officeSpec.hidesTargets}
            onChange={(key) => setOfficePick({ popup: popupId, key })}
          />
        )}

        <StatsGrid stats={current.stats} />

        {current.cancelTarget && <CancelTargetControl cancelTarget={current.cancelTarget} onCancelTarget={onCancelTarget} />}

        {Body && <Body panel={current} onDrill={(next) => setStack((s) => [...s, next])} />}
      </div>
    </>
  )
}

export default DrilldownPanel
