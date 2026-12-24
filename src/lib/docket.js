// The production docket (owner, 2026-12-24; Schema/migration_production_docket.sql).
// Once the final measurement is in, the Production Executive makes the docket and
// records it here: shipping (TTC or Quick Ship), colours (one or more from a fixed list), the total
// window count (the form starts from the measured number, what she saves is kept),
// whether MS is used, and how many submerge windows. One entry per order; the
// Estimation Executive is told when it is made. These are the pure rules — the
// database re-checks every one in docket_check_input().

export const SHIPPING_OPTIONS = [
  { value: 'ttc', label: 'TTC' },
  { value: 'quick_ship', label: 'Quick Ship' },
]

export function shippingLabel(value) {
  return SHIPPING_OPTIONS.find((o) => o.value === value)?.label ?? null
}

// The form's starting values: a saved docket's own, else blank — except the
// window count, where the measured number is offered (not forced).
export function docketInitialValues({ docket, measuredWindows } = {}) {
  if (docket) {
    return {
      shipping: docket.shipping_type,
      colours: [...(docket.colours ?? [])],
      totalWindows: String(docket.total_windows),
      msUsed: docket.ms_used,
      submerge: String(docket.submerge_windows),
      madeIt: true,
    }
  }
  return {
    shipping: null,
    colours: [],
    totalWindows: measuredWindows != null ? String(measuredWindows) : '',
    msUsed: null,
    submerge: '',
    madeIt: false,
  }
}

// What's wrong with a docket before it is sent, in the database's words
// (docket_check_input). null when it's fine. `values` is the form's state.
export function docketError(values, { requireTick = true } = {}) {
  const { shipping, colours, totalWindows, msUsed, submerge, madeIt } = values ?? {}
  if (!SHIPPING_OPTIONS.some((o) => o.value === shipping)) return 'Pick the shipping: TTC or Quick Ship.'
  if (!Array.isArray(colours) || colours.length === 0) return 'Pick at least one colour from the list.'
  const total = Number(totalWindows)
  if (!Number.isInteger(total) || total <= 0) return 'Enter the total number of windows (more than 0).'
  if (msUsed == null) return 'Say whether MS is used.'
  if (submerge === '' || submerge == null) return 'Enter how many submerge windows there are (0 if none).'
  const sub = Number(submerge)
  if (!Number.isInteger(sub) || sub < 0) return 'Enter how many submerge windows there are (0 if none).'
  if (sub > total) return "Submerge windows can't be more than the total windows."
  if (requireTick && !madeIt) return 'Tick the box to say you have made the production docket.'
  return null
}

// One line for a made docket: "TTC · DUSK GREY, SHINE GREY · 6 windows".
export function docketSummary(docket) {
  if (!docket) return null
  const parts = [
    shippingLabel(docket.shipping_type),
    (docket.colours ?? []).join(', '),
    `${docket.total_windows} window${docket.total_windows === 1 ? '' : 's'}`,
  ]
  return parts.filter(Boolean).join(' · ')
}

// Where an order stands on the docket, for the Orders screen's Production tab.
//   'waiting' — the final measurement is in, no docket yet
//   'made'    — the docket is in
//   null      — the order hasn't reached this step
export function docketPhase(order) {
  if (order?.docket) return 'made'
  if (order?.measurement) return 'waiting'
  return null
}
