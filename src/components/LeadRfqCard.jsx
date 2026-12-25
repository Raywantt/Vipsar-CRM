import { useState } from 'react'
import ShowMoreRows from './ShowMoreRows'
import RfqReviewActions from './RfqReviewActions'
import RfqEstimationActions from './RfqEstimationActions'
import RfqWithdrawControl from './RfqWithdrawControl'
import RfqNumberTag from './RfqNumberTag'
import { errorMessage } from '../lib/errorMessage'
import { canEstimateRfqs, canReviewRfqs, isRfqDeskRole } from '../lib/roles'
import { formatCurrencyCompact, formatDateShort } from '../lib/format'
import {
  RFQ_STATUS,
  canStartPriceRevision,
  isRfqOpen,
  latestDeskQuote,
  quoteSentToClient,
  quoteSummary,
  revisionLabel,
  rfqStepSince,
  daysAgoLabel,
  rfqProductsLabel,
  sortRfqsNewestFirst,
} from '../lib/rfqDesk'
import { isReplacedRfq } from '../lib/rfqKind'
import { useProductMap } from '../hooks/useProductMap'
import { markQuoteSentToClient, startPriceRevision } from '../lib/rfqQueries'

// Lead Detail's RFQ card (RFQ-DESK.md Step 3, owner's placement 2026-10-06:
// the main column, under Deal progress). One row per desk RFQ, newest first:
// where it is and for how long, why it came back, the quote, and the two
// things an exec can do from here — withdraw an RFQ still with the desk, and
// mark a received quote as sent to the client.
//
// Renders nothing on a lead with no desk RFQ (every lead before launch day),
// the same "no card at all when there are none" rule LeadFollowUpsCard keeps.
// Every role that can open the lead sees the same rows — RLS has already
// decided which RFQs they may read; only the actions are gated.
//
// The desk's own actions live on this same card too, each the SAME component
// the desk's own screen renders, so a lead and a queue can't offer different
// rules:
//   Step 4 — Approve / Send back at the technical check (RfqReviewActions),
//            for canReviewRfqs: the Production Executive, the owner covering.
//   Step 5 — Raised with Lixil / Send back / Quote received
//            (RfqEstimationActions) for canEstimateRfqs: the Estimation
//            Executive, the owner covering; and "Start a price revision" on
//            the current quote (owner's ruling: price revisions start here,
//            not on Today).

const ROWS_SHOWN = 3


// "4 Oct" — formatDateShort reads both a DATE and a timestamp correctly; the
// year is dropped while it's this year, since every RFQ here is recent.
function shortDay(value) {
  const label = formatDateShort(value)
  const year = String(new Date().getFullYear())
  return label?.endsWith(` ${year}`) ? label.slice(0, -year.length - 1) : label
}

function firstName(embed) {
  return embed?.name?.trim().split(/\s+/)[0] ?? null
}

// The row's title (brand v2, screen 6 — the owner's 0A drawing): "RFQ R1 ·
// quote in from Lixil". A fresh RFQ and a price revision name themselves.
// Returned in two parts: `name` is the number tag, tappable for estimation.
function rowTitle(rfq, replaced) {
  const rev = revisionLabel(rfq)
  const name = /^R\d/.test(rev) ? `RFQ ${rev}` : rev === 'Fresh' ? 'Fresh RFQ' : rev
  if (replaced) return { name, phrase: 'replaced' }
  const phrase = {
    [RFQ_STATUS.WITH_TECHNICAL]: 'at the technical check',
    [RFQ_STATUS.WITH_ESTIMATION]: 'with estimation',
    [RFQ_STATUS.WITH_LIXIL]: 'raised with Lixil',
    [RFQ_STATUS.QUOTED]: 'quote in from Lixil',
    [RFQ_STATUS.SENT_BACK]: 'sent back',
    [RFQ_STATUS.WITHDRAWN]: 'withdrawn',
  }[rfq.status]
  return { name, phrase }
}

// The step track (owner's call, 2026-12-05: the real steps). Each step shows
// the day the RFQ ARRIVED there — Technical check arrives with the raise, so
// it carries no date of its own. A price revision starts at estimation, with
// no technical check. Returns null for a sent-back or withdrawn RFQ, which
// gets a line instead.
export function rfqTrack(rfq) {
  const reviseOnly = rfq.kind === 'price_revision'
  const steps = reviseOnly
    ? [
        { label: 'Started', at: rfq.raised_at },
        { label: 'Estimation', at: null },
        { label: 'With Lixil', at: rfq.lixil_raised_at },
        { label: 'Quote in', at: rfq.quote_received_at },
      ]
    : [
        { label: 'Raised', at: rfq.raised_at },
        { label: 'Technical check', short: 'Tech check', at: null },
        { label: 'Estimation', at: rfq.approved_at },
        { label: 'With Lixil', at: rfq.lixil_raised_at },
        { label: 'Quote in', at: rfq.quote_received_at },
      ]
  const at = {
    [RFQ_STATUS.WITH_TECHNICAL]: 'Technical check',
    [RFQ_STATUS.WITH_ESTIMATION]: 'Estimation',
    [RFQ_STATUS.WITH_LIXIL]: 'With Lixil',
    [RFQ_STATUS.QUOTED]: 'Quote in',
  }[rfq.status]
  const current = steps.findIndex((st) => st.label === at)
  if (current < 0) return null
  return steps.map((st, i) => ({ ...st, state: i < current ? 'done' : i === current ? 'now' : 'todo' }))
}

function ArrowIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

// What the card says after a desk decision made on it.
function decisionNotice(action, rfq) {
  const rev = revisionLabel(rfq)
  switch (action) {
    case 'approved':
      return `${rev} approved — it's with estimation.`
    case 'sent_back':
      return `${rev} sent back to ${rfq.raised_by?.name ?? 'the exec'}.`
    case 'raised_with_lixil':
      return `${rev} raised with Lixil.`
    case 'quoted':
      return `Quote saved for ${rev}: ${quoteSummary(rfq) ?? 'recorded'}. It's now the lead's quote value.`
    case 'withdrawn':
      return `${rev} withdrawn.`
    default:
      return `${rev} updated.`
  }
}

// onRfqDecided(updated) — after a desk decision (approve / send back): the
// page swaps the row in AND re-reads the lead, since an approval can move its
// stage. onRfqsStale() — the RFQ had moved on before the click landed; the
// page re-reads this lead's RFQs.
function LeadRfqCard({
  rfqs,
  lead,
  viewer,
  canMarkQuoteSent,
  onRfqUpdated,
  onLeadUpdated,
  onRfqDecided,
  onRfqsStale,
  onRfqCreated,
  onRfqRenumbered,
}) {
  const [visible, setVisible] = useState(ROWS_SHOWN)
  const [notice, setNotice] = useState(null)
  if (!rfqs?.length) return null

  const sorted = sortRfqsNewestFirst(rfqs)
  // The one quote "Mark sent" belongs to — the latest the desk recorded. An
  // older quote that a newer revision has replaced isn't the one going out.
  const currentQuoteId = latestDeskQuote(rfqs)?.id ?? null
  // Lixil changed its prices (Step 5): offered on the current quote only, and
  // not while a price revision of it is already open — canStartPriceRevision
  // mirrors rfq_start_price_revision().
  const canRevisePrice = canStartPriceRevision(rfqs, viewer?.role)

  return (
    <div className="vip-card">
      <div className="vip-card-head">
        <h2 className="vip-card-title">RFQs</h2>
        <span className="vip-card-note">{rfqs.length === 1 ? '1 submission' : `${rfqs.length} submissions`}</span>
      </div>
      {notice && (
        <p className={notice.tone === 'success' ? 'vip-success' : 'vip-error'} role="status" aria-live="polite">
          {notice.text}
        </p>
      )}
      <div className="vip-rfq-rows">
        {sorted.slice(0, visible).map((rfq) => (
          <RfqRow
            key={rfq.id}
            rfq={rfq}
            replaced={isReplacedRfq(rfq, rfqs)}
            lead={lead}
            viewer={viewer}
            isCurrentQuote={rfq.id === currentQuoteId}
            canMarkQuoteSent={canMarkQuoteSent}
            onRfqUpdated={onRfqUpdated}
            onLeadUpdated={onLeadUpdated}
            onRenumbered={(updated) => {
              setNotice({ tone: 'success', text: `Number changed — it's now ${revisionLabel(updated)}.` })
              onRfqRenumbered(updated)
            }}
            canRevisePrice={canRevisePrice && rfq.id === currentQuoteId}
            onDecided={(action, updated) => {
              setNotice({ tone: 'success', text: decisionNotice(action, updated) })
              onRfqDecided(updated)
            }}
            onPriceRevisionStarted={(created) => {
              setNotice({
                tone: 'success',
                text: `${revisionLabel(created)} started — it's waiting for estimation. The current quote stays until the new one is in.`,
              })
              onRfqCreated(created)
            }}
            onMovedOn={(message) => {
              setNotice({ tone: 'error', text: message })
              onRfqsStale()
            }}
          />
        ))}
      </div>
      <ShowMoreRows
        shown={Math.min(visible, sorted.length)}
        total={sorted.length}
        noun="earlier"
        onShowMore={() => setVisible((v) => v + ROWS_SHOWN)}
      />
    </div>
  )
}

function RfqRow({
  rfq,
  replaced,
  lead,
  viewer,
  isCurrentQuote,
  canMarkQuoteSent,
  canRevisePrice,
  onRfqUpdated,
  onLeadUpdated,
  onRenumbered,
  onDecided,
  onMovedOn,
  onPriceRevisionStarted,
}) {
  const [confirmingRevision, setConfirmingRevision] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const productMap = useProductMap()

  const age = daysAgoLabel(rfqStepSince(rfq))
  const raisedBy = rfq.raised_by?.name
  const loggedBySomeoneElse =
    rfq.logged_by_employee_id != null && rfq.logged_by_employee_id !== rfq.raised_by_employee_id ? rfq.logged_by?.name : null

  const facts = [
    rfq.kind === 'price_revision'
      ? `Started ${shortDay(rfq.raised_at) ?? ''}${rfq.logged_by?.name ? ` by ${rfq.logged_by.name}` : ''}`
      : `Raised ${shortDay(rfq.raised_at) ?? ''}${raisedBy ? ` by ${raisedBy}` : ''}${loggedBySomeoneElse ? ` (logged by ${loggedBySomeoneElse})` : ''}`,
    rfq.window_count ? `${rfq.window_count} ${rfq.window_count === 1 ? 'window' : 'windows'}` : null,
    rfqProductsLabel(rfq, productMap),
  ].filter(Boolean)

  // Estimation's actions on this row (Step 5) — the Estimation Executive, or
  // the owner covering — the same RfqEstimationActions their lists render.
  const showEstimationActions =
    (rfq.status === RFQ_STATUS.WITH_ESTIMATION || rfq.status === RFQ_STATUS.WITH_LIXIL) && canEstimateRfqs(viewer?.role)

  async function handleStartRevision() {
    setBusy(true)
    setError(null)
    const { data, error: err } = await startPriceRevision(lead.id)
    setBusy(false)
    if (err) {
      setError(errorMessage(err))
      return
    }
    setConfirmingRevision(false)
    // The function returns the bare row; give it the names the card shows —
    // credited to the lead's owner, started by whoever pressed it.
    onPriceRevisionStarted({
      ...data,
      raised_by: lead.employees?.name ? { name: lead.employees.name } : null,
      logged_by: { name: viewer?.name },
    })
  }

  async function handleMarkSent() {
    setBusy(true)
    setError(null)
    const { data, error: err } = await markQuoteSentToClient(lead.id)
    setBusy(false)
    if (err) {
      setError(errorMessage(err))
      return
    }
    onLeadUpdated(data)
  }

  const track = rfqTrack(rfq)
  const title = rowTitle(rfq, replaced)
  const sent = rfq.status === RFQ_STATUS.QUOTED && isCurrentQuote && quoteSentToClient(lead, rfq)
  const amount = rfq.status === RFQ_STATUS.QUOTED && rfq.quote_value != null ? formatCurrencyCompact(Number(rfq.quote_value)) : null

  // The one detail line under the title. A quote: Lixil's ref, the windows,
  // when it came in and whether it has gone to the client (the Quotes &
  // orders card's sent date lives here now). Anything else: who raised it and
  // how long it has waited.
  const line =
    rfq.status === RFQ_STATUS.QUOTED
      ? [
          rfq.quote_ref ? `Lixil ref ${rfq.quote_ref}` : null,
          rfq.window_count ? `${rfq.window_count} ${rfq.window_count === 1 ? 'window' : 'windows'}` : null,
          rfq.quote_received_at ? `quote in ${shortDay(rfq.quote_received_at)}` : null,
          isCurrentQuote && !sent ? 'not sent to the client yet' : null,
        ].filter(Boolean)
      : [...facts, isRfqOpen(rfq) && age ? `waiting ${age}` : null].filter(Boolean)
  const showTrack = track && !replaced && (isRfqOpen(rfq) || isCurrentQuote)
  const canSend = isCurrentQuote && !sent && canMarkQuoteSent && rfq.status === RFQ_STATUS.QUOTED

  return (
    <div className="vip-rfq-row vip-l2-rfq">
      <div className="vip-l2-rfq-head">
        <span className="vip-l2-rfq-title">
          <RfqNumberTag
            rfq={rfq}
            viewer={viewer}
            label={title.name}
            suffix={title.phrase ? ` · ${title.phrase}` : ''}
            onDone={onRenumbered}
            onMovedOn={onMovedOn}
          />
        </span>
        {amount && <span className="vip-l2-rfq-amt">{amount}</span>}
      </div>
      <div className="vip-l2-rfq-line">
        {line.join(' · ')}
        {sent && (
          <>
            {line.length > 0 ? ' · ' : ''}
            <b>sent to the client{lead.quote_sent_at ? ` ${shortDay(lead.quote_sent_at)}` : ''}</b>
          </>
        )}
      </div>

      {showTrack && (
        <div className="vip-l2-rfq-track" aria-label={`Now at: ${track.find((t) => t.state === 'now')?.label}`}>
          {track.map((t) => (
            <div key={t.label} className={`vip-l2-rfq-step vip-l2-rfq-step-${t.state}`}>
              <span className="vip-l2-rfq-bar" />
              <span className="vip-l2-rfq-lab">
                {t.short ? (
                  <>
                    <span className="vip-l2-rfq-long">{t.label}</span>
                    <span className="vip-l2-rfq-short">{t.short}</span>
                  </>
                ) : (
                  t.label
                )}
                {t.at && t.state !== 'todo' && <span className="vip-l2-rfq-date"> · {shortDay(t.at)}</span>}
              </span>
            </div>
          ))}
        </div>
      )}

      {rfq.status === RFQ_STATUS.SENT_BACK && (
        <div className="vip-rfq-sentback vip-l2-rfq-back">
          <div className="vip-rfq-facts">
            Sent back from {rfq.sent_back_from === 'estimation' ? 'estimation' : 'the technical check'}
            {firstName(rfq.sender) ? ` by ${firstName(rfq.sender)}` : ''}
            {shortDay(rfq.sent_back_at) ? ` · ${shortDay(rfq.sent_back_at)}` : ''}
          </div>
          {/* The note is optional (RFQ-DESK.md §3) — the details may only be in
              the email, and saying so beats an empty space. */}
          <div className="vip-rfq-note">
            {rfq.send_back_note ? `"${rfq.send_back_note}"` : 'No note — check your email for the details.'}
          </div>
          {/* Advice for whoever raises RFQs — not the desk, who can't log one. */}
          {!isRfqDeskRole(viewer?.role) && <div className="vip-rfq-facts">Log a revised RFQ Raised once it's fixed.</div>}
        </div>
      )}

      {rfq.status === RFQ_STATUS.WITHDRAWN && (
        <div className="vip-l2-rfq-gone">
          {replaced ? 'Replaced by a newer RFQ' : 'Withdrawn'} {shortDay(rfq.withdrawn_at)}
          {firstName(rfq.withdrawer) ? ` by ${firstName(rfq.withdrawer)}` : ''}
        </div>
      )}

      {/* Mark sent: the current quote only — a revision or price revision is a
          new figure, and an earlier quote's "sent" date doesn't cover it;
          Needs Attention keeps it under "RFQs back with the exec" until it is
          marked (Step 6). Start a price revision: Lixil changed its prices
          (Step 5, owner's ruling: started here, on the current quote), two
          taps — it opens a new RFQ the exec hears about when its quote lands. */}
      {(canSend || (canRevisePrice && !confirmingRevision)) && (
        <div className="vip-l2-rfq-acts">
          {canSend && (
            <button type="button" className="vip-btn vip-btn-sm vip-l2-tintbtn" onClick={handleMarkSent} disabled={busy}>
              <ArrowIcon />
              {busy ? 'Saving…' : 'Mark quote sent'}
            </button>
          )}
          {canRevisePrice && !confirmingRevision && (
            <button type="button" className="vip-btn-link vip-rfq-revise" onClick={() => setConfirmingRevision(true)}>
              Start a price revision
            </button>
          )}
        </div>
      )}
      {canRevisePrice && confirmingRevision && (
        <div className="vip-btn-row vip-rfq-confirm">
          <span className="vip-rfq-confirm-text">
            Start a price revision of this quote? It goes straight to estimation, skipping the technical check.
          </span>
          <button type="button" className="vip-btn vip-btn-sm vip-rfq-action" disabled={busy} onClick={handleStartRevision}>
            {busy ? 'Starting…' : 'Start price revision'}
          </button>
          <button
            type="button"
            className="vip-btn vip-btn-secondary vip-btn-sm vip-rfq-action"
            disabled={busy}
            onClick={() => setConfirmingRevision(false)}
          >
            Cancel
          </button>
        </div>
      )}

      {/* The technical check's decision (Step 4) — the Production Executive,
          or the owner covering. */}
      {rfq.status === RFQ_STATUS.WITH_TECHNICAL && canReviewRfqs(viewer?.role) && (
        <RfqReviewActions rfq={rfq} viewer={viewer} onDone={onDecided} onMovedOn={onMovedOn} />
      )}

      {showEstimationActions && (
        <RfqEstimationActions rfq={rfq} viewer={viewer} onDone={onDecided} onMovedOn={onMovedOn} />
      )}

      {/* Withdraw — RfqWithdrawControl renders nothing unless canWithdrawRfq.
          Estimation's actions already offer it on a price revision (which
          can't be sent back), so it isn't drawn twice there. */}
      {!(showEstimationActions && rfq.kind === 'price_revision') && (
        <RfqWithdrawControl rfq={rfq} viewer={viewer} onWithdrawn={onRfqUpdated} onMovedOn={onMovedOn} />
      )}

      {error && (
        <p className="vip-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export default LeadRfqCard
