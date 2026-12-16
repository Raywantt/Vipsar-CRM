// Which business (Tostem / Seaform) this tab is looking at — SEAFORM.md.
//
// The database does the filtering (migration_business_lines.sql): every data
// request carries `x-vip-business`, and no header means Tostem. So this file is
// only the choice itself, the one value supabaseFetch.js reads, and the colour
// class on <html>.
//
// sessionStorage, on purpose: the choice is asked again each time the app is
// opened, survives a reload (the auto-update must not ask again), and two tabs
// can each look at their own business.

export const BUSINESSES = ['tostem', 'seaform']
export const BUSINESS_LABELS = { tostem: 'Tostem', seaform: 'Seaform' }
export const BUSINESS_SUBTITLES = { tostem: 'Windows and doors', seaform: 'Kitchens' }

const KEY = 'vip-business'
// The last one picked on this device: only decides what the app loads as,
// before anyone has been asked.
const LAST_KEY = 'vip-business-last'

/** The business(es) an employee works in. Anything unknown reads as Tostem. */
export function businessesOf(employee) {
  const mine = BUSINESSES.filter((b) => employee?.businesses?.includes(b))
  return mine.length ? mine : ['tostem']
}

/** What was picked in this tab, or null if nothing has been picked yet. */
export function storedBusiness() {
  try {
    const value = globalThis.sessionStorage?.getItem(KEY)
    return BUSINESSES.includes(value) ? value : null
  } catch {
    return null
  }
}

function lastBusiness() {
  try {
    const value = globalThis.localStorage?.getItem(LAST_KEY)
    return BUSINESSES.includes(value) ? value : null
  } catch {
    return null
  }
}

let active = storedBusiness() ?? lastBusiness() ?? 'tostem'

// The stage, source and activity lists (businessConfig.js) are built from this
// when the app loads. Showing the other business therefore means loading the
// app again - see ProtectedRoute.
export const LOADED_BUSINESS = active
let choosing = false
const listeners = new Set()

function paint() {
  globalThis.document?.documentElement.classList.toggle('vip-biz-seaform', active === 'seaform')
}
paint()

export function activeBusiness() {
  return active
}

/** The header value, or null for Tostem (which sends nothing, as before). */
export function businessHeaderValue() {
  return active === 'tostem' ? null : active
}

export function setActiveBusiness(business) {
  active = business
  try {
    globalThis.sessionStorage?.setItem(KEY, business)
    globalThis.localStorage?.setItem(LAST_KEY, business)
  } catch {
    // Storage unavailable: the choice lasts until the next reload.
  }
  paint()
}

export function clearActiveBusiness() {
  active = 'tostem'
  setChoosing(false)
  try {
    globalThis.sessionStorage?.removeItem(KEY)
    globalThis.localStorage?.removeItem(LAST_KEY)
  } catch {
    // Nothing to clear.
  }
  paint()
}

// The choice screen, reopened from the label on Today.
export function setChoosing(value) {
  if (choosing === value) return
  choosing = value
  listeners.forEach((listener) => listener())
}

export function isChoosing() {
  return choosing
}

export function subscribeChoosing(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Filters remembered per screen name people and stages of one business; they
// must not follow into the other.
export function forgetScreenFilters() {
  try {
    Object.keys(globalThis.sessionStorage)
      .filter((k) => k.startsWith('vip-filters'))
      .forEach((k) => globalThis.sessionStorage.removeItem(k))
  } catch {
    // Storage unavailable: nothing remembered anyway.
  }
}
