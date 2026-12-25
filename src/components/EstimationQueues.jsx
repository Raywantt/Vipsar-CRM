import { useLayoutEffect, useMemo, useState } from 'react'
import { useCachedQuery } from '../hooks/useCachedQuery'
import RfqQueueRow from './RfqQueueRow'
import RfqEstimationActions from './RfqEstimationActions'
import RfqNumberTag from './RfqNumberTag'
import { fetchEstimationQueue } from '../lib/rfqQueries'
import { DESK_QUEUE_REFRESH_MS, RFQ_STATUS, otherRevisionsWaiting, queueHeadNote, quoteSummary, revisionLabel, rfqLeadName, sortRfqsByWait } from '../lib/rfqDesk'
import { parseTimestamp } from '../lib/dbTime'
import { errorMessage } from '../lib/errorMessage'

// The Estimation Executive's two lists (RFQ-DESK.md Step 5) — "Waiting for
// estimation" (raise it with Lixil, or send it back) above "With Lixil"
// (record the quote when it comes). Owner's ruling, 2026-10-06: two cards in
// one column at every width, the same rows on a phone and a desktop, like the
// technical queue. Ages turn amber / red at 1 / 2 working days for estimation
// and 5 / 7 for Lixil (RFQ_WAIT_LIMITS, Q7).
//
// ONE read and ONE set of rows for both cards: "Raised with Lixil" changes a
// row's status and it moves to the second card on the spot, with no refetch.
// Each list is longest-waiting-at-this-step first (sortRfqsByWait). Neither is
// hidden when empty — this is the desk's whole screen.
//
// Brand v2 (screen 5, option A2 on the design canvas, 2026-12): the two cards
// sit side by side from 1024px (the owner asked for the full width), each
// head saying how many are late. On a phone a switch shows one list at a
// time, so the switch carries the titles and counts.

// "10:40 am" today, "4 Oct" before — when an RFQ reached estimation.
function shortWhen(value) {
  const d = parseTimestamp(value)
  if (!d || Number.isNaN(d.getTime())) return null
  const now = new Date()
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

function firstName(embed) {
  return embed?.name?.trim().split(/\s+/)[0] ?? null
}

// Where an RFQ in "Waiting for estimation" came from.
function estimationNote(rfq) {
  if (rfq.kind === 'price_revision') {
    const by = firstName(rfq.logged_by)
    return `Price revision${by ? ` started by ${by}` : ''}${shortWhen(rfq.raised_at) ? ` · ${shortWhen(rfq.raised_at)}` : ''}`
  }
  const by = firstName(rfq.approver)
  return `Approved${by ? ` by ${by}` : ''}${shortWhen(rfq.approved_at) ? ` · ${shortWhen(rfq.approved_at)}` : ''}`
}

function EstimationQueues({ viewer }) {
  const [rows, setRows] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [flash, setFlash] = useState(null) // { card: 'estimation' | 'lixil', text }
  const [phoneList, setPhoneList] = useState('estimation') // which card a phone shows

  // Seeded into state in a LAYOUT effect (a remembered list is in the first
  // paint) and re-seeded on every refresh, as TechnicalQueueCard does — rows
  // are keyed by RFQ id, so a half-typed quote survives another row's refresh.
  // Re-asked every minute while on screen, like the technical queue.
  const query = useCachedQuery(['desk', 'estimation-queue'], fetchEstimationQueue, { refetchInterval: DESK_QUEUE_REFRESH_MS })
  useLayoutEffect(() => {
    const res = query.result
    if (!res) return
    if (res.error) {
      setLoadError(errorMessage(res.error))
      return
    }
    setLoadError(null)
    setRows(res.data ?? [])
  }, [query.result])

  const estimation = useMemo(
    () => sortRfqsByWait((rows ?? []).filter((r) => r.status === RFQ_STATUS.WITH_ESTIMATION)),
    [rows]
  )
  const lixil = useMemo(() => sortRfqsByWait((rows ?? []).filter((r) => r.status === RFQ_STATUS.WITH_LIXIL)), [rows])
  const estimationSiblings = useMemo(() => otherRevisionsWaiting(estimation), [estimation])
  const lixilSiblings = useMemo(() => otherRevisionsWaiting(lixil), [lixil])

  function replace(updated) {
    setRows((prev) => (prev ?? []).map((r) => (r.id === updated.id ? { ...r, ...updated } : r)))
  }
  function remove(rfqId) {
    setRows((prev) => (prev ?? []).filter((r) => r.id !== rfqId))
  }

  function handleDone(rfq, card) {
    return (action, updated) => {
      const name = `${rfqLeadName(rfq)} (${revisionLabel(rfq)})`
      const exec = rfq.raised_by?.name ?? 'the exec'
      if (action === 'raised_with_lixil') {
        replace(updated)
        setFlash({ card, text: `Marked raised with Lixil — ${name} is now in With Lixil.` })
      } else if (action === 'quoted') {
        remove(rfq.id)
        setFlash({ card, text: `Quote saved — ${name}: ${quoteSummary(updated) ?? 'recorded'}. ${exec} has been told.` })
      } else if (action === 'sent_back') {
        remove(rfq.id)
        setFlash({ card, text: `Sent back — ${name} is with ${exec}.` })
      } else if (action === 'withdrawn') {
        remove(rfq.id)
        setFlash({ card, text: `Withdrawn — ${name}. The earlier quote still stands.` })
      }
    }
  }

  function handleMovedOn(rfq, card) {
    return (message) => {
      remove(rfq.id)
      setFlash({ card, text: `${rfqLeadName(rfq)}: ${message}` })
    }
  }

  function body(list, siblings, card, emptyText) {
    if (loadError && rows == null) {
      return (
        <p className="vip-error vip-t2-card-pad" role="alert">
          Couldn't load your lists: {loadError}
        </p>
      )
    }
    if (rows == null) return <p className="vip-empty vip-t2-card-pad">Loading…</p>
    if (list.length === 0) return <p className="vip-empty vip-t2-card-pad">{emptyText}</p>
    return (
      <div className="vip-rfq-rows">
        {list.map((rfq) => (
          <RfqQueueRow
            key={rfq.id}
            rfq={rfq}
            others={siblings.get(rfq.id) ?? []}
            note={card === 'estimation' ? estimationNote(rfq) : null}
            revTag={
              <RfqNumberTag
                rfq={rfq}
                viewer={viewer}
                label={revisionLabel(rfq)}
                className="vip-rfq-rev"
                onDone={(updated) => {
                  replace(updated)
                  setFlash({ card, text: `Number changed — ${rfqLeadName(rfq)} is now ${revisionLabel(updated)}.` })
                }}
                onMovedOn={handleMovedOn(rfq, card)}
              />
            }
          >
            <RfqEstimationActions
              rfq={rfq}
              viewer={viewer}
              onDone={handleDone(rfq, card)}
              onMovedOn={handleMovedOn(rfq, card)}
            />
          </RfqQueueRow>
        ))}
      </div>
    )
  }

  function flashFor(card) {
    return flash?.card === card ? (
      <p className="vip-success vip-t2-card-pad" role="status" aria-live="polite">
        {flash.text}
      </p>
    ) : null
  }

  function card(key, id, title, list, siblings, emptyText) {
    return (
      <section
        className={`vip-t2-card vip-e2-list${phoneList === key ? '' : ' vip-e2-list-off'}`}
        aria-labelledby={id}
      >
        <div className="vip-t2-card-head">
          <div className="vip-t2-card-title-wrap">
            <h2 className="vip-t2-card-title" id={id}>
              {title}
            </h2>
            {rows != null && <span className="vip-t2-count">{list.length}</span>}
          </div>
          {rows != null && list.length > 0 && <span className="vip-e2-headnote">{queueHeadNote(list)}</span>}
        </div>
        {flashFor(key)}
        {body(list, siblings, key, emptyText)}
      </section>
    )
  }

  const tab = (key, label, count) => (
    <button
      type="button"
      className={`vip-seg-btn${phoneList === key ? ' vip-active' : ''}`}
      aria-pressed={phoneList === key}
      onClick={() => setPhoneList(key)}
    >
      {label}
      {rows != null && <span className="vip-t2-count">{count}</span>}
    </button>
  )

  return (
    <>
      <div className="vip-seg vip-e2-seg" aria-label="Show list">
        {tab('estimation', 'Waiting for you', estimation.length)}
        {tab('lixil', 'With Lixil', lixil.length)}
      </div>
      <div className="vip-e2-cols">
        {card('estimation', 'vip-estq-title', 'Waiting for estimation', estimation, estimationSiblings, 'Nothing waiting. An RFQ appears here once the technical check approves it.')}
        {card('lixil', 'vip-lixq-title', 'With Lixil', lixil, lixilSiblings, 'Nothing with Lixil right now.')}
      </div>
    </>
  )
}

export default EstimationQueues
