// Brand v2, screen 7 (Log activity, desktop): the right-hand column's facts
// about the lead being logged on. Pure functions over fetchLeadDetail's
// result, kept here so they can be tested without a page.
import { LEAD_STAGE_OPTIONS } from './leadStageOptions'
import { todayISO, toISODate } from './followupDates'
import { DEFAULT_STAGE } from './businessConfig'

// The same funnel Lead Detail's Deal progress track walks.
export const PANEL_FUNNEL = LEAD_STAGE_OPTIONS.filter((s) => s !== 'on_hold' && s !== 'won' && s !== 'lost')

// The track as drawn on the canvas ("Log activity · desktop"): one blue,
// reached stages faded, the current one solid and taller, the rest grey, and
// a short Won/Lost segment at the end. An on-hold lead sits on the stage it
// paused at (the newest stage_history row that isn't on_hold, else Calling);
// a won or lost lead has every funnel stage reached and its outcome current.
//   stage         lead.current_stage
//   stageHistory  fetchLeadDetail's rows, oldest first
// Returns { steps: [{ stage, state: 'done'|'now'|'todo' }], outcome:
// 'won'|'lost'|null, stage, pausedAt, position (1-based, null when decided) }
export function panelTrack(stage, stageHistory = []) {
  const current = stage ?? DEFAULT_STAGE
  const decided = current === 'won' || current === 'lost'
  const pausedAt =
    current === 'on_hold'
      ? ([...stageHistory].reverse().find((h) => h.stage !== 'on_hold' && PANEL_FUNNEL.includes(h.stage))?.stage ?? DEFAULT_STAGE)
      : null
  const at = pausedAt ?? current
  const idx = decided ? PANEL_FUNNEL.length : PANEL_FUNNEL.indexOf(at)
  const steps = PANEL_FUNNEL.map((s, i) => ({
    stage: s,
    state: i < idx ? 'done' : i === idx ? 'now' : 'todo',
  }))
  return {
    steps,
    outcome: decided ? current : null,
    stage: current,
    pausedAt,
    position: decided || idx < 0 ? null : idx + 1,
  }
}

// Whole days since the newest stage change or activity, falling back to when
// the lead was made — Lead Detail's own "Last touch" rule. Null when there's
// nothing to measure from.
export function lastTouchDays({ lead, stageHistory = [], activities = [] }, now = Date.now()) {
  const newest = [...stageHistory.map((h) => h.changed_at), ...activities.map((a) => a.created_at)].sort().pop()
  const at = newest ?? lead?.created_at
  if (!at) return null
  return Math.max(0, Math.floor((now - new Date(at).getTime()) / 86400000))
}

export function lastTouchLabel(days) {
  if (days == null) return '—'
  if (days === 0) return 'Today'
  return `${days}d ago`
}

// The due-date chip on a follow-up row: Today / Tomorrow / Missed / "8 Dec".
// tone: 'bad' for missed, otherwise 'tint'.
export function dueChip(dueDate, today = todayISO()) {
  if (!dueDate) return { label: 'No date', tone: 'tint' }
  if (dueDate < today) return { label: 'Missed', tone: 'bad' }
  if (dueDate === today) return { label: 'Today', tone: 'tint' }
  const t = new Date(`${today}T00:00:00`)
  t.setDate(t.getDate() + 1)
  if (dueDate === toISODate(t)) return { label: 'Tomorrow', tone: 'tint' }
  return { label: dayMonth(dueDate), tone: 'tint' }
}

// "8 Dec" for a YYYY-MM-DD date, read as a local calendar date.
export function dayMonth(iso) {
  if (!iso) return null
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}
