import { useEffect, useState } from 'react'

// The full-screen dark splash shown while the app works out who is signed in
// (stage "session": AuthContext's `loading`) and then loads their employee row
// (stage "profile"). Designed on the "VIPSAR CRM – Loading screen" Claude
// Design canvas, direction A; index.html carries a static copy of the same
// layout so the very first paint, before any JS has loaded, already matches.
//
// ProtectedRoute keeps it up over the loaded app for one or two passes of the
// bar (src/lib/splashTiming.js), then sets `leaving` to fade it off, so the
// app appears from under the splash instead of replacing it in one frame.

// Login.jsx stamps this just before it submits. A loading screen that mounts
// within the window slides the wordmark down from where the login form had
// it, so login → loading reads as one screen. Never removed on read: under
// StrictMode the state initializer runs twice, and a removing read would hand
// the second call nothing. The time window is what expires it.
export const FROM_LOGIN_KEY = 'vip-from-login'
const FROM_LOGIN_WINDOW_MS = 5000

// After this long without finishing, offer a way out instead of a splash
// that just keeps going on a bad signal.
const SLOW_AFTER_MS = 8000

function cameFromLogin() {
  try {
    const at = Number(sessionStorage.getItem(FROM_LOGIN_KEY))
    return at > 0 && Date.now() - at < FROM_LOGIN_WINDOW_MS
  } catch {
    return false
  }
}

// On a fresh page load, how long index.html's static splash has been up, so
// this copy of the bar carries on from the same place instead of restarting.
function sincePageSplash() {
  const at = window.__vipSplashAt
  return at == null ? 0 : Math.round(performance.now() - at)
}

function LoadingScreen({ stage = 'session', leaving = false, onRetry, onSignOut }) {
  const [fromLogin] = useState(cameFromLogin)
  const [elapsed] = useState(sincePageSplash)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (leaving) return undefined
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS)
    return () => clearTimeout(timer)
  }, [leaving, attempt])

  const className = [
    'vip-loading',
    fromLogin ? 'vip-loading-from-login' : '',
    leaving ? 'vip-loading-leaving' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const status = stage === 'profile' ? 'Loading your profile…' : 'Signing you in…'

  function retry() {
    setSlow(false)
    setAttempt((n) => n + 1)
    if (onRetry) onRetry()
  }

  return (
    <div
      className={className}
      style={elapsed ? { '--vip-loading-elapsed': `${elapsed}ms` } : undefined}
      role={leaving ? undefined : 'status'}
      aria-live={leaving ? undefined : 'polite'}
      aria-hidden={leaving ? 'true' : undefined}
    >
      <img className="vip-loading-wordmark" src="/vipsar-wordmark-light.svg" alt="VIPSAR" />
      <div className="vip-loading-track" aria-hidden="true">
        <div className="vip-loading-bar" />
      </div>

      {slow && !leaving ? (
        <div className="vip-loading-slow" role="alert">
          <p className="vip-loading-slow-title">This is taking longer than usual</p>
          <p className="vip-loading-slow-text">
            Your connection may be slow. You can keep waiting or try again.
          </p>
          <div className="vip-loading-slow-actions">
            <button type="button" className="vip-btn vip-loading-retry" onClick={retry}>
              Try again
            </button>
            {onSignOut && (
              <button type="button" className="vip-loading-signout" onClick={onSignOut}>
                Sign out
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="vip-loading-status">{status}</p>
      )}
    </div>
  )
}

export default LoadingScreen
