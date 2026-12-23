import { useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { usePersistedFilterState } from '../hooks/usePersistedFilterState'
import { useCachedQuery } from '../hooks/useCachedQuery'
import RfqQueueRow from '../components/RfqQueueRow'
import RfqWithdrawControl from '../components/RfqWithdrawControl'
import ShowMoreRows from '../components/ShowMoreRows'
import { fetchMyRfqs, markQuoteSentToClient } from '../lib/rfqQueries'
import { RFQ_HISTORY_FILTERS, isOwnRfq, splitMyRfqs } from '../lib/myRfqs'
import { RFQ_STATUS, quoteSentToClient, quoteSummary, rfqStatusLabel, rfqStepSince, sentBackNote } from '../lib/rfqDesk'
import { isReplacedRfq } from '../lib/rfqKind'
import { queryClient } from '../lib/queryClient'
import { parseTimestamp } from '../lib/dbTime'
import { errorMessage } from '../lib/errorMessage'

// A rep's own RFQs (/my-rfqs — sales executives and managers, canSeeMyRfqs).
// Three sections (owner's choice, 2026-12-23): what needs them, what is with
// the desk, and the history. Acting here is "Mark quote sent" and "Withdraw";
// everything else is on the lead. A manager switches between their own and
// their team's, like the Dashboard.

const STORAGE_KEY = 'vip-filters:my-rfqs'
const STEP = 10

function shortDay(value) {
  const d = parseTimestamp(value)
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null
}

// "Quote in · 3 Oct", where the waiting age sits on a queue row.
function finishedWhen(rfq, rows) {
  const label = isReplacedRfq(rfq, rows.filter((r) => r.lead_id === rfq.lead_id)) ? 'Replaced' : rfqStatusLabel(rfq.status)
  return [label, shortDay(rfqStepSince(rfq))].filter(Boolean).join(' · ')
}

function finishedNote(rfq) {
  if (rfq.status === RFQ_STATUS.SENT_BACK) return sentBackNote(rfq)
  if (rfq.status !== RFQ_STATUS.QUOTED) return null
  const sent = rfq.leads && quoteSentToClient(rfq.leads, rfq)
  return [quoteSummary(rfq), sent ? 'sent to the client' : null].filter(Boolean).join(' · ')
}

// The same write as Lead Detail's button, offered on the lead owner's own rows
// only (a manager cannot set it on a team member's lead).
function MarkSentButton({ leadId }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function handleClick() {
    setBusy(true)
    setError(null)
    const { error: err } = await markQuoteSentToClient(leadId)
    setBusy(false)
    if (err) setError(errorMessage(err))
  }

  return (
    <>
      <button type="button" className="vip-btn vip-btn-sm vip-rfq-action vip-myr-act" onClick={handleClick} disabled={busy}>
        {busy ? 'Saving…' : 'Mark quote sent'}
      </button>
      {error && (
        <p className="vip-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

function Section({ id, title, items, empty, loading, className = '', head, children }) {
  const [shown, setShown] = useState(STEP)
  return (
    <section className={`vip-t2-card ${className}`} aria-labelledby={id}>
      <div className="vip-t2-card-head">
        <div className="vip-t2-card-title-wrap">
          <h2 id={id} className="vip-t2-card-title">
            {title}
          </h2>
          {!loading && <span className="vip-t2-count">{items.length}</span>}
        </div>
      </div>
      {head}
      {loading ? (
        <p className="vip-empty vip-rd-empty">Loading…</p>
      ) : items.length === 0 ? (
        <p className="vip-empty vip-rd-empty">{empty}</p>
      ) : (
        <div className="vip-rfq-rows">
          {items.slice(0, shown).map(children)}
          <ShowMoreRows shown={Math.min(shown, items.length)} total={items.length} noun="RFQs" onShowMore={() => setShown((n) => n + STEP)} />
        </div>
      )}
    </section>
  )
}

function MyRfqs() {
  useBrandV2Page()
  const { employee } = useAuth()
  const isManager = employee?.role === 'sales_manager'
  const [savedScope, setScope] = usePersistedFilterState(STORAGE_KEY, 'scope', 'my')
  const scope = isManager ? savedScope : 'all'
  const [filter, setFilter] = usePersistedFilterState(STORAGE_KEY, 'history', 'all')
  const [notice, setNotice] = useState(null)

  const query = useCachedQuery(['my-rfqs'], fetchMyRfqs)
  const result = query.result
  const loading = result === undefined
  const rows = useMemo(() => result?.data ?? [], [result])

  const lists = useMemo(() => {
    if (scope === 'all') return splitMyRfqs(rows)
    return splitMyRfqs(rows, (r) => isOwnRfq(r, employee.id) === (scope === 'my'))
  }, [rows, scope, employee?.id])
  const history = filter === 'all' ? lists.history : lists.history.filter((r) => r.status === filter)

  function movedOn(message) {
    setNotice(message)
    queryClient.invalidateQueries()
  }

  // Withdraw renders nothing unless the viewer may (canWithdrawRfq).
  const withdraw = (rfq) => (
    <RfqWithdrawControl rfq={rfq} viewer={employee} onWithdrawn={() => setNotice(null)} onMovedOn={movedOn} />
  )

  return (
    <div className="vip-wide vip-t2 vip-e2 vip-rd vip-myr">
      {isManager && (
        <div className="vip-seg vip-seg-outline" role="group" aria-label="Whose RFQs to show">
          {[
            ['my', 'My RFQs'],
            ['team', 'My team'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`vip-seg-btn${scope === key ? ' vip-active' : ''}`}
              aria-pressed={scope === key}
              onClick={() => setScope(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {result?.error && (
        <p className="vip-error" role="alert">
          Couldn't load your RFQs: {errorMessage(result.error)}
        </p>
      )}
      {notice && (
        <p className="vip-error" role="status">
          {notice}
        </p>
      )}

      <div className="vip-report-grid vip-rd-grid">
        <Section
          key={`needs-${scope}`}
          id="vip-myr-needs"
          title={scope === 'team' ? 'Needs the exec' : 'Needs you'}
          items={lists.needsYou}
          loading={loading}
          empty="Nothing to act on."
        >
          {({ rfq, kind }) => (
            <RfqQueueRow
              key={rfq.id}
              rfq={rfq}
              when={finishedWhen(rfq, rows)}
              note={kind === 'sent_back' ? sentBackNote(rfq) : `${quoteSummary(rfq)} · not sent to the client yet`}
            >
              {kind === 'quote_in' && rfq.leads.owner_employee_id === employee.id && <MarkSentButton leadId={rfq.lead_id} />}
            </RfqQueueRow>
          )}
        </Section>

        <Section
          key={`desk-${scope}`}
          id="vip-myr-desk"
          title="With the desk"
          items={lists.withDesk}
          loading={loading}
          empty="Nothing waiting at the desk."
        >
          {(rfq) => (
            <RfqQueueRow key={rfq.id} rfq={rfq} step={rfqStatusLabel(rfq.status)}>
              {withdraw(rfq)}
            </RfqQueueRow>
          )}
        </Section>

        <Section
          key={`history-${scope}-${filter}`}
          id="vip-myr-history"
          title="History"
          className="vip-span-2 vip-myr-history"
          items={history}
          loading={loading}
          empty="No RFQs here yet."
          head={
            <div className="vip-myr-filters" role="group" aria-label="Filter history">
              {RFQ_HISTORY_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`vip-nl-opt${filter === f.key ? ' vip-nl-opt-on' : ''}`}
                  aria-pressed={filter === f.key}
                  onClick={() => setFilter(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          }
        >
          {(rfq) => <RfqQueueRow key={rfq.id} rfq={rfq} when={finishedWhen(rfq, rows)} note={finishedNote(rfq)} />}
        </Section>
      </div>
    </div>
  )
}

export default MyRfqs
