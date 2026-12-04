// How long the loading screen stays up when the app starts (owner's ruling,
// 2026-12): the bar always completes at least one pass; if the first screen's
// numbers are in by then the app opens, otherwise it runs one more pass and
// opens anyway, with the rest filling in.

// One crossing of the bar — must match vip-loading-slide's 1.4s in
// vipsar-theme.css section 29 and index.html's vip-boot-slide.
export const SPLASH_PASS_MS = 1400
export const SPLASH_MAX_MS = SPLASH_PASS_MS * 2
// The fade off the app — matches .vip-loading-leaving.
export const SPLASH_FADE_MS = 450

// When this splash started, for the pass count. On a fresh page load that is
// when index.html's static splash appeared (so time spent downloading the app
// counts towards the passes); taken once, so a later splash — after logging
// in — starts its own clock.
export function takeSplashStart(win = window, now = performance.now()) {
  const bootAt = win.__vipSplashAt
  win.__vipSplashAt = null
  return bootAt ?? now
}

// Calls `open` at the right moment, once the account is loaded and the screen
// is mounted under the splash. Only opens on the end of a pass; a start
// already past the maximum (a slow account lookup) opens at once. Returns a
// cleanup that cancels the pending timer.
export function holdSplash(startedAt, isReady, open, now = () => performance.now()) {
  let timer = null
  const elapsed = now() - startedAt
  const at = (ms, run) => {
    timer = setTimeout(run, Math.max(0, ms - (now() - startedAt)))
  }
  const finish = () => at(SPLASH_MAX_MS, open)

  if (elapsed < SPLASH_PASS_MS) at(SPLASH_PASS_MS, () => (isReady() ? open() : finish()))
  else finish()

  return () => clearTimeout(timer)
}

// Is anything on screen still waiting for its FIRST answer? A remembered
// result being refreshed doesn't count — its numbers are already showing —
// and neither does a paused query (offline), which no wait would finish.
export function hasFirstLoadPending(queryClient) {
  return queryClient
    .getQueryCache()
    .findAll()
    .some((q) => q.getObserversCount() > 0 && q.state.data === undefined && q.state.fetchStatus === 'fetching')
}
