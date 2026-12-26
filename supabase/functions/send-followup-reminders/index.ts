// The push sender. Runs on a schedule (see the Cron Jobs setup in the deploy
// hand-off) and does two independent jobs:
//
//   1. FOLLOW-UP REMINDERS — follow_ups that are due and still open.
//   2. LEAD ASSIGNMENTS — notifications rows the lead_assignment_notification
//      trigger wrote when a lead changed hands (2026-09-12). See
//      Schema/migration_lead_assignment_notifications.sql.
//
// ⚠️ THE NAME IS NOW WRONG AND THAT IS DELIBERATE. This function is really
// "send-notifications", but renaming it changes the invoke URL, which would
// silently break the already-configured cron job — a scheduled POST to a
// 404 fails quietly and reminders simply stop. One function also means the
// assignment feature needed NO new cron schedule set up. Read the name as
// historical.
//
// Uses the service_role key so it bypasses RLS entirely: this is the one
// place in the app that is allowed to read/write across every employee's
// rows, since a cron job has no auth.uid() of its own to satisfy the
// "own data or owner role" policies everything else in this app uses.
//
// ⚠️ REDEPLOY THIS after running Schema/migration_followups_rebuild.sql.
// It now filters on status='open' rather than is_done=false, because a
// CANCELLED follow-up has is_done=false too (cancelled never counts as done —
// FOLLOWUPS.md Rule 2.2) and the old filter would have kept notifying about
// reminders that were explicitly called off.
//
// Three bugs were fixed here in the 2026-08-21 rebuild; see the comments at
// each site: the failed-send stamp, the unbounded fetch, and the
// once-only-forever notification.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3'

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')
const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')
const vapidSubject = Deno.env.get('VAPID_SUBJECT')

webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)

// due_date/due_time have no timezone (same as every other date column in
// this schema) — VIPSAR is an India-based dealership (the app's own date
// formatting is en-IN throughout), so due instants are computed as IST
// (UTC+5:30) explicitly. A follow-up with no due_time defaults to 10:00 IST
// (owner's ruling, 2026-12-17 — was 09:00).
const IST_OFFSET = '+05:30'
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
const DEFAULT_DUE_TIME = '10:00:00'

// One run never sends more than this many assignment pushes. A bulk
// reassignment done without SET LOCAL app.skip_assignment_notifications
// (see the migration) would otherwise fire one push per lead in a single
// burst; the cap turns that into a slow trickle somebody can notice and
// stop, rather than a phone that will not stop buzzing.
const ASSIGNMENT_BATCH_LIMIT = 50

// A notification still unsent after this long is stamped as handled WITHOUT a
// push (2026-12-17). "You were assigned a lead" arriving days late is worse
// than not arriving — the in-app card on Today still shows it, because that
// reads the row and ignores notified_at.
//
// ⚠️ This and the reachable-employees filter in drainAssignments exist because
// of a real outage: the drain takes the 50 OLDEST unsent rows, and a row for
// someone with no subscribed phone is deliberately left unsent so it retries
// once they subscribe. Four people never subscribed, their rows piled up at
// the front, and from 2026-11-26 the oldest 50 were ALL rows nobody could
// deliver — so no assignment, RFQ, BDM or pool push reached anyone, devices or
// not, for three weeks. Follow-up reminders were unaffected (separate drain).
const ASSIGNMENT_MAX_AGE_HOURS = 48

// QUIET HOURS (owner's ruling, 2026-12-17): 11 pm to 8 am IST. During this
// window the alert drain (assignments, RFQ desk, BDM updates, pool nudges)
// sends nothing; the rows simply stay unsent and go out on the first run after
// the window ends. A night's wait is far inside ASSIGNMENT_MAX_AGE_HOURS, so
// nothing is lost to expiry. Follow-up REMINDERS are not held: each has its own
// time (default 10:00) and the person chose it.
const QUIET_START_HOUR = 23
const QUIET_END_HOUR = 8

function isQuietHours(now) {
  const hour = new Date(now.getTime() + IST_OFFSET_MS).getUTCHours()
  return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR
}

// PostgREST caps any single response at max-rows (1,000 on this project,
// same limit CLAUDE.md's "Querying Supabase" section documents for the app
// itself) whether or not a .limit() was asked for — silently, with no error
// and no flag on the response. The follow-up fetch below had no .range()
// paging at all, so once open-and-due reminders crossed that line the tail
// of the list simply stopped being processed: no push, no notified_at, and
// nothing anywhere to say so. FOLLOWUP_PAGE_SIZE pages through in the same
// shape as src/lib/fetchAllRows.js (this runtime can't import it directly).
const FOLLOWUP_PAGE_SIZE = 1000
// A hard ceiling on one run's total, independent of paging — the schema has
// no cap on how many reminders can be open-and-overdue at once, and this
// function runs on a schedule with its own timeout. 20,000 is far beyond any
// realistic single-run volume for this company; it exists so a runaway
// backlog degrades into "some reminders wait one more run" rather than a
// function that never returns.
const FOLLOWUP_RUN_LIMIT = 20000

// BDM pool (BDM.md Step 3). A lead a business development manager sent to the
// owner that is still unassigned after this long gets ONE extra push to every
// active owner (owner's ruling: a push, not a red label on the card). Must
// match POOL_NUDGE_HOURS in src/lib/poolLeads.js, which this runtime can't
// import.
const POOL_NUDGE_HOURS = 24

// Every kind the assignment drain pushes. The four bdm_* kinds are written by
// bdm_leads_after_write() (Schema/migration_bdm_role.sql); bdm_pool_nudge by
// queuePoolNudges() below.
const ASSIGNMENT_KINDS = [
  'lead_assigned',
  'lixil_lead_created',
  'bdm_pool_lead',
  'bdm_pool_nudge',
  'bdm_lead_assigned',
  'bdm_lead_won',
  'bdm_lead_lost',
  // Post-sales (POST-SALES.md): a Tostem deal was won → every active
  // accountant. Written by orders_from_won() in
  // Schema/migration_post_sales.sql; no row exists until its switch is on.
  'order_won',
  // Post-sales Step 2 (POST-SALES.md §6, migration_post_sales_step2.sql): a
  // won deal's coordinator is told to collect the two documents; the sales
  // exec is told when the first site visit is set or changed.
  'order_docs_due',
  'order_visit_set',
  // Production docket (2026-12-24, migration_production_docket.sql): the final
  // measurement is in → every Production Executive; the docket is made → every
  // Estimation Executive. Written by triggers on order_measurements and
  // order_dockets.
  'order_measured',
  'order_docket_made',
]
const POOL_KINDS = new Set(['bdm_pool_lead', 'bdm_pool_nudge'])

// The RFQ desk's five kinds (RFQ-DESK.md §3 Notifications), written by
// rfqs_after_write() in Schema/migration_rfq_desk.sql and drained by the same
// loop as the assignment kinds. rfq_new / rfq_approved / rfq_bounced reach the
// desk; rfq_sent_back / rfq_quote_ready reach the exec who raised the RFQ and
// whoever logged it.
const RFQ_KINDS = ['rfq_new', 'rfq_approved', 'rfq_sent_back', 'rfq_bounced', 'rfq_quote_ready']
const RFQ_KIND_SET = new Set(RFQ_KINDS)

// src/lib/rfqDesk.js's segment labels, which this runtime can't import.
const FOLLOW_UP_TYPE_LABELS: Record<string, string> = {
  site_visit: 'Site visit',
  call: 'Call',
  client_meeting: 'Client meeting',
  architect_meeting: 'Architect meeting',
  rfq_raised: 'RFQ raised',
  design_sheet: 'Design sheet',
  office_day: 'Office day',
  booking_update: 'Booking update',
}

const RFQ_SEGMENT_LABELS = {
  windows: 'Windows',
  giesta: 'Giesta',
  in16: 'IN16',
  skylight: 'Skylight',
  facade: 'Facade',
  wrapping_bars: 'Wrapping bars',
}

// src/lib/lossReasonOptions.js's labels, for a "your lead was lost" push.
const LOSS_REASON_LABELS = {
  price: 'Price',
  competitor: 'Lost to a competitor',
  timeline: 'Timeline',
  budget_cut: 'Budget cut',
  site_delay: 'Site delayed',
  other: 'Other',
}

// CORS. The cron calls this server-to-server and never needed it, but the
// browser does: LeadQuickActions invokes this straight after a reassignment
// to make the new owner's phone buzz immediately, and supabase-js sends an
// Authorization header, which makes that a cross-origin request the browser
// PREFLIGHTS with OPTIONS first. Without these headers the preflight is
// rejected and the call never happens — found live, as
// "Response to preflight request doesn't pass access control check".
//
// It failed safe, which is the design working: the instant path is only a
// speed-up, so the scheduled run still delivered everything a few minutes
// later. That is why this was a delay rather than a lost notification.
//
// Origin '*' is deliberate and not a hole. The function verifies a JWT, so a
// random page cannot call it, and even a caller holding one can only ask it
// to flush notifications that a database trigger already decided to create —
// there is no way to make it send anything of the caller's choosing. The
// alternative, pinning an allow-list, would mean editing this file for every
// dev port and preview URL the app is ever served from.
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

// When a reminder should buzz TODAY. A reminder due today or later buzzes at
// its own due_time (default 10:00 IST). One already past its date buzzes at
// that same time of day, TODAY — not at the stale date's instant.
//
// ⚠️ That second half is the 2026-12-17 midnight fix. alreadyNotifiedToday()
// flips at IST midnight, and an overdue reminder's real due instant is long
// past, so the old `dueInstant <= now` made every overdue reminder in the
// company eligible on the first cron run after 00:00 IST — a burst of "Nd
// overdue" pushes in the middle of the night, where the comment said "every
// morning". Anchoring the overdue case to today's due time is what makes the
// daily nag land at 10:00 (or the person's own time) instead.
function dueInstantToday(followUp, now) {
  const timePart = followUp.due_time ?? DEFAULT_DUE_TIME
  const today = istToday(now)
  // due_date is a DATE column, so 'YYYY-MM-DD' strings compare as dates.
  const day = followUp.due_date < today ? today : followUp.due_date
  return new Date(`${day}T${timePart}${IST_OFFSET}`)
}

function isDue(followUp, now) {
  return dueInstantToday(followUp, now) <= now
}

// Today's date in IST as YYYY-MM-DD. Used both to bound the fetch and to
// decide whether a reminder has already been nagged about *today*.
function istToday(now) {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10)
}

// FOLLOWUPS.md Rule: an overdue reminder nags every morning until it is
// dealt with. So the question is no longer "has this ever been notified?"
// but "has it been notified since IST midnight today?".
//
// This also structurally fixes the worst bug the audit found. The old filter
// was `.is('notified_at', null)`, and rescheduling only wrote due_date — so
// moving an already-fired reminder to a future date removed it from the push
// pipeline PERMANENTLY while it still looked live on every screen. Comparing
// against today instead of null means a rescheduled reminder simply becomes
// eligible again when its new date arrives. (The database trigger also clears
// notified_at on any due_date change, so this is belt and braces.)
function alreadyNotifiedToday(followUp, now) {
  if (!followUp.notified_at) return false
  // notified_at is a naive TIMESTAMP holding a UTC wall clock — the schema's
  // documented shape. Append Z so it isn't parsed as local time.
  const stamped = new Date(`${followUp.notified_at.replace(' ', 'T')}Z`)
  return new Date(stamped.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10) === istToday(now)
}

// Group subscriptions by employee, so one employee with three devices is one
// lookup rather than three.
function groupSubscriptions(subs) {
  const byEmployee = new Map()
  for (const s of subs ?? []) {
    if (!byEmployee.has(s.employee_id)) byEmployee.set(s.employee_id, [])
    byEmployee.get(s.employee_id).push(s)
  }
  return byEmployee
}

async function fetchSubscriptionsFor(supabase, employeeIds) {
  const { data } = await supabase
    .from('push_subscriptions')
    .select('id, employee_id, endpoint, p256dh, auth')
    .in('employee_id', employeeIds)
  return groupSubscriptions(data)
}

// 'high' asks the push service to deliver at once. At the default ('normal')
// an Android phone in battery-saving (Doze) mode may hold the message for a
// long time — the opposite of a lead-assigned alert.
const PUSH_OPTIONS = { urgency: 'high' }

// The push service's host only (fcm.googleapis.com, web.push.apple.com …) —
// enough to tell Android from iPhone in the logs without writing a device's
// private endpoint URL into them.
function endpointHost(endpoint) {
  try {
    return new URL(endpoint).host
  } catch {
    return 'unknown-host'
  }
}

// Returns how many devices accepted the push (0 = nothing went out, which is
// what the caller tests before stamping notified_at). Dead endpoints
// (404/410) are collected into deadEndpoints for the caller to prune.
async function pushToDevices(subscriptions, payload, deadEndpoints) {
  let sent = 0
  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        PUSH_OPTIONS
      )
      sent++
    } catch (err) {
      // 404/410 = the subscription is dead (browser data cleared, device
      // unsubscribed elsewhere, etc.) — prune it so future runs stop
      // wasting a request on it.
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        deadEndpoints.push(sub.endpoint)
      } else {
        // Every other failure used to vanish without a trace (a rejected key,
        // a rate limit, the push service down), so "X never got it" could not
        // be investigated. Now it is in the function's logs.
        const reason = String(err?.body ?? err?.message ?? err).slice(0, 200)
        console.error(
          `push failed: employee ${sub.employee_id}, status ${err?.statusCode ?? 'none'}, ${endpointHost(sub.endpoint)}, ${reason}`
        )
      }
    }
  }
  return sent
}

async function pruneDeadEndpoints(supabase, deadEndpoints) {
  if (deadEndpoints.length) {
    await supabase.from('push_subscriptions').delete().in('endpoint', deadEndpoints)
  }
}

// "21 Dec" in IST for a notifications.created_at — a naive TIMESTAMP holding
// a UTC wall clock (no zone on the wire), so the Z is added before parsing.
function istDayLabel(stamp) {
  if (!stamp) return null
  const text = String(stamp)
  const utc = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}Z`)
  if (Number.isNaN(utc.getTime())) return null
  const ist = new Date(utc.getTime() + IST_OFFSET_MS)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${ist.getUTCDate()} ${months[ist.getUTCMonth()]}`
}

// The same client-name -> site-nickname -> locality fallback chain every
// lead-naming surface in the app uses, so a push says the same thing the
// screen it links to says.
function leadName(lead) {
  return (
    lead?.parties?.name ||
    lead?.sites?.nickname ||
    lead?.sites?.locality ||
    (lead?.id ? `Lead #${lead.id}` : 'a lead')
  )
}

// ---------------------------------------------------------------------------
// JOB 1: follow-up reminders (unchanged behaviour)
// ---------------------------------------------------------------------------
async function drainFollowUps(supabase, now) {
  // Bounded and ordered. The old query had no due_date predicate and no
  // .order(), so every run downloaded every open unnotified follow-up
  // including ones due months out — and PostgREST's max_rows = 1000 would
  // eventually truncate it, arbitrarily, with reminders silently vanishing
  // and no error anywhere. `lte(due_date, today IST)` also lets the partial
  // index actually serve a seek rather than only its WHERE clause helping.
  //
  // Still needs real paging even with that predicate — the candidate set is
  // every OPEN-AND-OVERDUE reminder in the company, which only grows as long
  // as anything stays undealt-with, so it can cross the 1,000-row cap on its
  // own with no help from a missing date filter. Paged with .range() and a
  // deterministic id order, same two requirements fetchAllRows enforces
  // everywhere else in this app: no .order() means no guarantee two .range()
  // calls walk the same order, so pages could repeat or skip rows.
  const candidates = []
  let offset = 0
  while (offset < FOLLOWUP_RUN_LIMIT) {
    const { data: page, error: fetchError } = await supabase
      .from('follow_ups')
      .select('id, assigned_to, notes, due_date, due_time, notified_at, lead_id, planned_activity_type, parties(name)')
      .eq('status', 'open')
      .lte('due_date', istToday(now))
      .order('due_date', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + FOLLOWUP_PAGE_SIZE - 1)
    if (fetchError) return { sent: 0, processed: 0, error: fetchError.message }
    candidates.push(...(page ?? []))
    if (!page || page.length < FOLLOWUP_PAGE_SIZE) break
    offset += FOLLOWUP_PAGE_SIZE
  }

  const due = candidates.filter((f) => isDue(f, now) && !alreadyNotifiedToday(f, now))
  if (!due.length) return { sent: 0, processed: 0 }

  const subsByEmployee = await fetchSubscriptionsFor(supabase, [...new Set(due.map((f) => f.assigned_to))])

  let sentCount = 0
  const notifiedIds = []
  const deadEndpoints = []

  for (const f of due) {
    const subscriptions = subsByEmployee.get(f.assigned_to) ?? []
    // No device subscribed yet — leave notified_at alone so the next run
    // retries once this employee subscribes, instead of silently dropping it.
    if (!subscriptions.length) continue

    const overdueBy = Math.floor(
      (new Date(`${istToday(now)}T00:00:00Z`).getTime() - new Date(`${f.due_date}T00:00:00Z`).getTime()) / 86400000
    )
    // No title (owner, 2026-12-26): who it's about, then the type and notes.
    const about = f.parties?.name ?? 'Follow-up reminder'
    const type = FOLLOW_UP_TYPE_LABELS[f.planned_activity_type ?? '']
    const payload = JSON.stringify({
      title: overdueBy > 0 ? `${overdueBy}d overdue: ${about}` : about,
      body: [type, f.notes].filter(Boolean).join(' · ') || 'Follow-up reminder',
      url: f.lead_id ? `/leads/${f.lead_id}` : '/',
    })

    const justSent = await pushToDevices(subscriptions, payload, deadEndpoints)

    // Only stamp when something actually went out. This push() used to sit
    // outside the try/catch and ran unconditionally, so ANY transient failure
    // — a 500 from FCM, a network blip, an expired VAPID JWT — permanently
    // marked the reminder notified with nothing sent, and the old
    // `notified_at IS NULL` filter meant it could never be retried. The
    // function still returned HTTP 200. Worse in combination: an employee
    // whose endpoints had all died got them pruned AND the row stamped, so
    // the reminder died at exactly the moment they needed to re-subscribe.
    if (justSent) {
      notifiedIds.push(f.id)
      sentCount += justSent
    }
  }

  if (notifiedIds.length) {
    await supabase.from('follow_ups').update({ notified_at: new Date().toISOString() }).in('id', notifiedIds)
  }
  await pruneDeadEndpoints(supabase, deadEndpoints)

  return { sent: sentCount, processed: due.length }
}

// ---------------------------------------------------------------------------
// JOB 2: lead assignments
//
// The rows are written by Postgres triggers, never by app code — see the
// migrations for why. This drain is idempotent and ordered oldest-first, so
// an instant call from the browser and the 5-minute cron racing each other
// is harmless: whichever gets there first stamps notified_at, and the other
// finds nothing to do.
//
// Every kind in ASSIGNMENT_KINDS shares this one drain: 'lead_assigned'
// (reassignment), 'lixil_lead_created' (a coordinator's Lixil entry-on-behalf
// — see Schema/migration_lead_remarks_and_lixil_notify.sql), and the BDM kinds
// (BDM.md Step 3). Same fetch, same send/stamp/prune loop; only the payload
// text (assignmentPayload) branches on `n.kind`.
// ---------------------------------------------------------------------------
// The push text for one RFQ desk notification (RFQ-DESK.md Step 3). Mirrors
// src/lib/rfqDesk.js's wording: "Fresh" / "R1", the step names, a quote as
// value · Lixil ref. The desk's three kinds open Today, where their queues
// are; the exec's two open the lead, where the RFQ card is. One tag per RFQ,
// so a later alert about the same RFQ replaces the earlier banner.
function rfqRevision(rfq) {
  if (!rfq) return null
  if (rfq.kind === 'price_revision') return rfq.revision > 0 ? `R${rfq.revision} price revision` : 'Price revision'
  return rfq.revision > 0 ? `R${rfq.revision}` : 'Fresh'
}

function clip(text, max = 100) {
  if (!text) return null
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text
}

function rfqPayload(n) {
  const name = leadName(n.leads)
  const rfq = n.rfqs
  const rev = rfqRevision(rfq)
  const who = n.actor?.name
  const tag = `rfq-${n.rfq_id ?? n.id}`
  const toLead = n.lead_id ? `/leads/${n.lead_id}` : '/'
  const join = (...parts) => parts.filter(Boolean).join(' · ')

  if (n.kind === 'rfq_new') {
    const windows = rfq?.window_count ? `${rfq.window_count} windows` : null
    const segments = (rfq?.segments ?? []).map((s) => RFQ_SEGMENT_LABELS[s] ?? s).join(' + ') || null
    const from = rfq?.raised_by?.name ? `from ${rfq.raised_by.name}` : null
    return { title: 'New RFQ to check', body: `${name} — ${join(rev, windows, segments, from)}`, url: '/', tag, requireInteraction: true }
  }
  if (n.kind === 'rfq_approved') {
    return {
      title: 'RFQ ready for estimation',
      body: `${name} — ${join(rev, who ? `approved by ${who}` : null)}`,
      url: '/',
      tag,
      requireInteraction: true,
    }
  }
  if (n.kind === 'rfq_bounced') {
    const note = clip(rfq?.send_back_note)
    return {
      title: 'An RFQ you approved was sent back',
      body: `${name} — ${join(rev, who ? `by ${who}` : null)}${note ? `: "${note}"` : ''}`,
      url: toLead,
      tag,
    }
  }
  if (n.kind === 'rfq_sent_back') {
    const note = clip(rfq?.send_back_note)
    const from = rfq?.sent_back_from === 'estimation' ? 'from estimation' : 'from the technical check'
    return {
      title: 'RFQ sent back',
      body: `${name} — ${join(rev, from)}${note ? `: "${note}"` : '. Check your email for the details.'}`,
      url: toLead,
      tag,
      requireInteraction: true,
    }
  }
  // rfq_quote_ready
  const value = rfq?.quote_value != null ? `₹${Number(rfq.quote_value).toLocaleString('en-IN')}` : null
  return {
    title: 'Quote ready',
    body: `${name} — ${join(rev, value, rfq?.quote_ref)}`,
    url: toLead,
    tag,
    requireInteraction: true,
  }
}

// The push text for one notifications row. Lead-assignment kinds are as they
// always were; the BDM kinds (BDM.md Step 3) follow.
// "Mon 28 Dec" for a DATE column ("2026-12-28"), read as a calendar day — no
// time zone is involved, so none can shift it.
function visitDayText(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date ?? ''))
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${weekdays[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]}`
}

function assignmentPayload(n, lossReasonByLead, visitByLead = new Map()) {
  if (RFQ_KIND_SET.has(n.kind)) return rfqPayload(n)

  const who = n.actor?.name
  const name = leadName(n.leads)

  if (n.kind === 'order_won') {
    // To the accountant (POST-SALES.md P1, P7): client, order value, the day it
    // was won. She opens no lead page (P14), so it opens Today, where her
    // orders will be. The value is the lead's at the moment of the push — the
    // same moment, near enough, as the win.
    const value = n.leads?.order_value != null ? `₹${Number(n.leads.order_value).toLocaleString('en-IN')}` : null
    const day = istDayLabel(n.created_at)
    return {
      title: 'Deal won — booking amount to record',
      body: [name, value, day ? `won ${day}` : null].filter(Boolean).join(' · '),
      url: '/',
      tag: `order-won-${n.lead_id ?? n.id}`,
      requireInteraction: true,
    }
  }

  if (n.kind === 'order_docs_due') {
    // To the order's coordinator (P7, P9). Opens the lead, where "After the
    // win" holds the two documents (P25; a BDM deal's coordinator may open it,
    // P27).
    const owner = n.leads?.owner?.name
    return {
      title: 'Deal won — collect the two documents',
      body: [name, owner ? `from ${owner}` : null, 'Planned Joinery Details + Design Sheet'].filter(Boolean).join(' · '),
      url: n.lead_id ? `/leads/${n.lead_id}` : '/',
      tag: `order-docs-${n.lead_id ?? n.id}`,
      requireInteraction: true,
    }
  }

  if (n.kind === 'order_measured') {
    // To the Production Executive: the final measurement is in, so the docket
    // is hers to make. She can't open the lead, so it opens her Docket required
    // screen.
    return {
      title: 'Final measurement is in',
      body: [name, 'make the production docket'].filter(Boolean).join(' · '),
      url: '/dockets',
      tag: `order-measured-${n.lead_id ?? n.id}`,
      requireInteraction: true,
    }
  }

  if (n.kind === 'order_docket_made') {
    // To the Estimation Executive: the production docket is made. Opens the
    // order in her Orders screen (she can't open the lead page's edit forms).
    return {
      title: 'Production docket is made',
      body: [name, who ? `by ${who}` : null].filter(Boolean).join(' · '),
      url: '/orders',
      tag: `order-docket-${n.lead_id ?? n.id}`,
      requireInteraction: true,
    }
  }

  if (n.kind === 'order_visit_set') {
    // To the sales exec on the visit (P7). The visit as it stands when the push
    // goes out (a later change sends its own push and replaces this banner).
    const v = visitByLead.get(n.lead_id)
    const day = visitDayText(v?.planned_for)
    return {
      title: 'First site visit set',
      body: [name, day, v?.engineer ? `with ${v.engineer}` : null].filter(Boolean).join(' · '),
      url: n.lead_id ? `/leads/${n.lead_id}` : '/',
      tag: `order-visit-${n.lead_id ?? n.id}`,
      requireInteraction: true,
    }
  }

  if (n.kind === 'bdm_pool_lead' || n.kind === 'bdm_pool_nudge') {
    // To an owner. Opens Today, where the pool card is — assigning happens
    // there, not on the lead. Both kinds share one tag, so the 24-hour
    // reminder replaces the original banner rather than stacking under it.
    const isNudge = n.kind === 'bdm_pool_nudge'
    return {
      title: isNudge ? `Still waiting to be assigned (${POOL_NUDGE_HOURS}h+)` : 'New lead to assign',
      body: who ? `${name} — from ${who}` : name,
      url: '/',
      tag: `bdm-pool-${n.lead_id ?? n.id}`,
      requireInteraction: true,
    }
  }

  if (n.kind === 'bdm_lead_assigned' || n.kind === 'bdm_lead_won' || n.kind === 'bdm_lead_lost') {
    // To the BDM who brought the lead in. Informational, so no
    // requireInteraction — nothing here waits on them.
    const owner = n.leads?.owner?.name
    const title =
      n.kind === 'bdm_lead_assigned' ? 'Your lead was assigned' : n.kind === 'bdm_lead_won' ? 'Your lead was won' : 'Your lead was lost'
    let detail = null
    if (n.kind === 'bdm_lead_assigned') detail = owner ? `now with ${owner}` : null
    if (n.kind === 'bdm_lead_won' && n.leads?.order_value != null) {
      detail = `₹${Number(n.leads.order_value).toLocaleString('en-IN')} booked`
    }
    if (n.kind === 'bdm_lead_lost') {
      const reason = lossReasonByLead.get(n.lead_id)
      detail = reason ? LOSS_REASON_LABELS[reason] ?? reason : null
    }
    return {
      title,
      body: detail ? `${name} — ${detail}` : name,
      url: n.lead_id ? `/leads/${n.lead_id}` : '/',
      tag: `bdm-update-${n.lead_id ?? n.id}`,
    }
  }

  const isLixilCreated = n.kind === 'lixil_lead_created'
  return {
    title: isLixilCreated ? 'New Lixil lead assigned to you' : 'New lead assigned to you',
    body: isLixilCreated
      ? who
        ? `${name} — from ${who}'s call`
        : name
      : who
        ? `${name} — assigned by ${who}`
        : name,
    url: n.lead_id ? `/leads/${n.lead_id}` : '/',
    // One notification per lead: re-assigning (or, for a Lixil lead,
    // re-creating — which can't happen twice for the same row, but keeps
    // the two kinds in separate tag namespaces on principle) replaces the
    // previous banner instead of stacking a second one.
    tag: `${isLixilCreated ? 'lead-created' : 'lead-assigned'}-${n.lead_id ?? n.id}`,
    // This is the "very clear" part. On Android the banner stays until the
    // rep actually acts on it rather than auto-dismissing after a few
    // seconds while the phone is in a pocket. iOS ignores the flag, which
    // is exactly why the in-app card exists as well.
    requireInteraction: true,
  }
}

// JOB 3 (scheduled runs only): the 24-hour pool nudge. Finds BDM pool leads
// older than POOL_NUDGE_HOURS that have never been nudged, and writes one
// 'bdm_pool_nudge' row per active owner — which drainAssignments then pushes
// in this same run. "Never nudged" is the idempotency: a lead gets this once,
// however many runs see it waiting.
//
// leads.created_at is a naive TIMESTAMP holding a UTC wall clock, so the
// cutoff is compared as a UTC ISO string (Postgres drops the zone when
// casting to timestamp without time zone — which is exactly the UTC reading).
async function queuePoolNudges(supabase, now) {
  const cutoff = new Date(now.getTime() - POOL_NUDGE_HOURS * 60 * 60 * 1000)
  const { data: waiting, error } = await supabase
    .from('leads')
    .select('id, bdm_employee_id')
    .is('owner_employee_id', null)
    .not('bdm_employee_id', 'is', null)
    .lte('created_at', cutoff.toISOString())
    .order('created_at', { ascending: true })
    .limit(ASSIGNMENT_BATCH_LIMIT)
  if (error) return { queued: 0, error: error.message }
  if (!waiting?.length) return { queued: 0 }

  const { data: already, error: alreadyError } = await supabase
    .from('notifications')
    .select('lead_id')
    .eq('kind', 'bdm_pool_nudge')
    .in('lead_id', waiting.map((l) => l.id))
  if (alreadyError) return { queued: 0, error: alreadyError.message }
  const nudged = new Set((already ?? []).map((r) => r.lead_id))
  const due = waiting.filter((l) => !nudged.has(l.id))
  if (!due.length) return { queued: 0 }

  const { data: owners, error: ownersError } = await supabase
    .from('employees')
    .select('id')
    .eq('role', 'owner')
    .eq('is_active', true)
  if (ownersError) return { queued: 0, error: ownersError.message }
  if (!owners?.length) return { queued: 0 }

  const rows = due.flatMap((l) =>
    owners.map((o) => ({ employee_id: o.id, kind: 'bdm_pool_nudge', lead_id: l.id, actor_employee_id: l.bdm_employee_id }))
  )
  const { error: insertError } = await supabase.from('notifications').insert(rows)
  if (insertError) return { queued: 0, error: insertError.message }
  return { queued: rows.length }
}

// The RFQ desk's launch time (rfq_desk_settings.live_from), or null while it
// is off. An RFQ alert is only pushed if it was written at or after this
// moment: the switch went on early (2026-10-06) and launch day re-stamps it,
// so everything queued before the desk was really in use — RFQs Harjot
// handled in Excel — is stamped as handled WITHOUT a push rather than
// arriving all at once on the day this function learns the RFQ kinds.
async function fetchRfqDeskLiveFrom(supabase) {
  const { data } = await supabase.from('rfq_desk_settings').select('live_from').maybeSingle()
  const from = data?.live_from ? new Date(data.live_from) : null
  return from && !Number.isNaN(from.getTime()) ? from : null
}

// notifications.created_at is a naive TIMESTAMP holding a UTC wall clock —
// read it as UTC explicitly rather than trusting this runtime's zone.
function utcStamp(value) {
  if (!value) return null
  const s = String(value)
  return new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : `${s.replace(' ', 'T')}Z`)
}

async function drainAssignments(supabase, now) {
  const kinds = [...ASSIGNMENT_KINDS, ...RFQ_KINDS]

  // 1. Expire the stale ones (see ASSIGNMENT_MAX_AGE_HOURS). notified_at, not a
  //    new column, because that is what already means "the push side is done
  //    with this row" — the RFQ pre-launch rows below are stamped the same way.
  //    created_at is a naive UTC TIMESTAMP, so an ISO string compares correctly
  //    (queuePoolNudges does the same).
  const expireBefore = new Date(now.getTime() - ASSIGNMENT_MAX_AGE_HOURS * 60 * 60 * 1000)
  const { error: expireError } = await supabase
    .from('notifications')
    .update({ notified_at: now.toISOString() })
    .in('kind', kinds)
    .is('notified_at', null)
    .lt('created_at', expireBefore.toISOString())
  // Not fatal: the fetch below still runs, it just may meet old rows.
  if (expireError) console.error(`expiring old notifications failed: ${expireError.message}`)

  // 2. Only look at people who have a phone to push to. A row for anyone else
  //    cannot be delivered, and leaving it in the oldest-first batch is exactly
  //    how the queue jammed. Their rows stay unsent (still retried the moment
  //    they subscribe, within the 48 hours) and simply aren't fetched.
  //    push_subscriptions is a handful of rows per employee, far under the
  //    1,000-row cap.
  const { data: subscribed, error: subscribedError } = await supabase.from('push_subscriptions').select('employee_id')
  if (subscribedError) return { sent: 0, processed: 0, error: subscribedError.message }
  const reachableIds = [...new Set((subscribed ?? []).map((s) => s.employee_id))]
  if (!reachableIds.length) return { sent: 0, processed: 0 }

  const { data: pending, error: fetchError } = await supabase
    .from('notifications')
    .select(
      'id, kind, employee_id, lead_id, rfq_id, created_at, actor_employee_id, actor:employees!actor_employee_id(name), ' +
        'leads(id, owner_employee_id, order_value, parties!party_id(name), sites(nickname, locality), owner:employees!owner_employee_id(name)), ' +
        'rfqs(kind, revision, window_count, segments, sent_back_from, send_back_note, quote_value, quote_ref, raised_by:employees!raised_by_employee_id(name))'
    )
    .in('kind', kinds)
    .in('employee_id', reachableIds)
    .is('notified_at', null)
    .order('created_at', { ascending: true })
    .limit(ASSIGNMENT_BATCH_LIMIT)

  if (fetchError) return { sent: 0, processed: 0, error: fetchError.message }
  if (!pending?.length) return { sent: 0, processed: 0 }

  // Why a lost lead was lost, for the BDM's push — one bounded query.
  const lostLeadIds = [...new Set(pending.filter((n) => n.kind === 'bdm_lead_lost' && n.lead_id).map((n) => n.lead_id))]
  const lossReasonByLead = new Map()
  if (lostLeadIds.length) {
    const { data: lossRows } = await supabase
      .from('loss_reasons')
      .select('lead_id, reason, lost_at')
      .in('lead_id', lostLeadIds)
      .order('lost_at', { ascending: false })
    for (const r of lossRows ?? []) {
      if (!lossReasonByLead.has(r.lead_id)) lossReasonByLead.set(r.lead_id, r.reason)
    }
  }

  // The first site visit, for the exec's push — one bounded query.
  const visitLeadIds = [...new Set(pending.filter((n) => n.kind === 'order_visit_set' && n.lead_id).map((n) => n.lead_id))]
  const visitByLead = new Map()
  if (visitLeadIds.length) {
    const { data: visitRows } = await supabase
      .from('orders')
      .select('lead_id, order_visits(kind, status, planned_for, site_engineers(name))')
      .in('lead_id', visitLeadIds)
    for (const o of visitRows ?? []) {
      const v = (o.order_visits ?? []).find((x) => x.kind === 'initial' && x.status !== 'cancelled')
      if (v) visitByLead.set(o.lead_id, { planned_for: v.planned_for, engineer: v.site_engineers?.name ?? null })
    }
  }

  const subsByEmployee = await fetchSubscriptionsFor(supabase, [...new Set(pending.map((n) => n.employee_id))])
  const rfqLiveFrom = pending.some((n) => RFQ_KIND_SET.has(n.kind)) ? await fetchRfqDeskLiveFrom(supabase) : null

  let sentCount = 0
  const notifiedIds = []
  const deadEndpoints = []

  for (const n of pending) {
    // A pool push about a lead some owner has ALREADY assigned would send an
    // owner to a card that no longer has it. Stamp it as handled without
    // sending, so it never retries.
    if (POOL_KINDS.has(n.kind) && n.leads?.owner_employee_id != null) {
      notifiedIds.push(n.id)
      continue
    }
    // An RFQ alert from before the desk's launch (see fetchRfqDeskLiveFrom):
    // handled, never sent — and stamped, so it can't sit at the front of this
    // oldest-first queue starving newer alerts of the batch.
    if (RFQ_KIND_SET.has(n.kind)) {
      const at = utcStamp(n.created_at)
      if (!rfqLiveFrom || !at || at < rfqLiveFrom) {
        notifiedIds.push(n.id)
        continue
      }
    }

    const subscriptions = subsByEmployee.get(n.employee_id) ?? []
    // Same rule as follow-ups: an employee with no subscribed device yet is
    // left unstamped so this retries once they subscribe. They are not left
    // in the dark meanwhile — the in-app card on their Today screen reads
    // the same row and does not care about notified_at.
    if (!subscriptions.length) continue

    const payload = JSON.stringify(assignmentPayload(n, lossReasonByLead, visitByLead))

    const justSent = await pushToDevices(subscriptions, payload, deadEndpoints)
    if (justSent) {
      notifiedIds.push(n.id)
      sentCount += justSent
    }
  }

  if (notifiedIds.length) {
    await supabase.from('notifications').update({ notified_at: new Date().toISOString() }).in('id', notifiedIds)
  }
  await pruneDeadEndpoints(supabase, deadEndpoints)

  return { sent: sentCount, processed: pending.length }
}

Deno.serve(async (req) => {
  // The preflight must be answered before any work is done — and must NOT
  // run the drain, or a browser would trigger two full passes per call.
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey)
  const now = new Date()

  // An optional body narrows the run. The cron sends nothing at all (and may
  // send a GET), so req.json() has to be allowed to fail — an unparseable or
  // absent body means "do everything", which is the scheduled behaviour and
  // must never depend on a body being present.
  //
  // `only: 'assignments'` is what LeadQuickActions calls right after a
  // successful reassignment, so the new owner's phone buzzes in about a
  // second instead of waiting out the cron interval. It deliberately does
  // NOT run the follow-up sweep: that is a scheduled, once-a-morning job and
  // a reassignment is no reason to re-examine every reminder in the company.
  let only = null
  try {
    only = (await req.json())?.only ?? null
  } catch {
    only = null
  }

  const results = {}
  if (only !== 'assignments') results.followUps = await drainFollowUps(supabase, now)
  // The 24-hour pool nudge is a scheduled job, like the reminder sweep — an
  // instant call after a save is no reason to look for day-old pool leads.
  // Queued BEFORE the drain, so its pushes go out in this same run.
  if (only === null) results.poolNudges = await queuePoolNudges(supabase, now)
  // Held overnight, not dropped: the rows stay unsent and the first run after
  // 8 am IST delivers them. The browser's instant call after a reassignment
  // lands here too, so a lead assigned at 11:30 pm waits until morning.
  if (only !== 'followups') {
    results.assignments = isQuietHours(now) ? { sent: 0, processed: 0, held: 'quiet-hours' } : await drainAssignments(supabase, now)
  }

  const sent = (results.followUps?.sent ?? 0) + (results.assignments?.sent ?? 0)
  const processed = (results.followUps?.processed ?? 0) + (results.assignments?.processed ?? 0)
  const error = results.followUps?.error ?? results.assignments?.error ?? results.poolNudges?.error ?? null

  // A fetch failure in one job is reported but does not fail the whole run —
  // the other job's pushes have already gone out and a 500 here would tell
  // the cron to retry them.
  return new Response(JSON.stringify({ sent, processed, ...results }), {
    status: error && !sent ? 500 : 200,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
})
