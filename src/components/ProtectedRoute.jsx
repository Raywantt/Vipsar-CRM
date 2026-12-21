import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useIsRestoring } from '@tanstack/react-query'
import { useAuth } from '../contexts/AuthContext'
import { isTabRoute } from '../lib/tabRoutes'
import { queryClient } from '../lib/queryClient'
import { SPLASH_FADE_MS, takeSplashStart, holdSplash, hasFirstLoadPending } from '../lib/splashTiming'
import AppNav from './AppNav'
import BottomNav from './BottomNav'
import LoadingScreen from './LoadingScreen'
import BusinessChooser from './BusinessChooser'
import {
  activeBusiness,
  businessesOf,
  forgetScreenFilters,
  isChoosing,
  LOADED_BUSINESS,
  setActiveBusiness,
  setChoosing,
  storedBusiness,
  subscribeChoosing,
} from '../lib/business'

function ProtectedRoute({ allowedRoles, children }) {
  const { session, employee, employeeError, employeeStatus, loading, retryEmployee, signOut } = useAuth()
  const location = useLocation()
  const choosing = useSyncExternalStore(subscribeChoosing, isChoosing)
  const [, setPicked] = useState(null)

  const profileLoading =
    !loading && !!session && !employee && (employeeStatus === 'loading' || employeeStatus === 'idle')
  const isLoading = loading || profileLoading

  // The loading screen outlasts the loading: the app is mounted UNDERNEATH it
  // (so the first screen starts asking for its numbers) and the splash comes
  // off on the end of a bar pass — see splashTiming.js. Only a route that
  // showed the splash does this; moving between screens never does.
  const [splash, setSplash] = useState('off') // 'off' | 'up' | 'leaving'
  const splashStartRef = useRef(null)
  const isRestoring = useIsRestoring()
  const restoringRef = useRef(isRestoring)
  useEffect(() => {
    restoringRef.current = isRestoring
  }, [isRestoring])

  // A layout effect so the app's first frame is already under the splash.
  useLayoutEffect(() => {
    if (!isLoading) return
    splashStartRef.current ??= takeSplashStart()
    setSplash('up')
  }, [isLoading])

  // Runs after the screen's own effects, so its queries are already fetching.
  useEffect(() => {
    if (isLoading || splash !== 'up') return undefined
    return holdSplash(
      splashStartRef.current,
      () => !restoringRef.current && !hasFirstLoadPending(queryClient),
      () => {
        splashStartRef.current = null
        setSplash('leaving')
      }
    )
  }, [isLoading, splash])

  useEffect(() => {
    if (splash !== 'leaving') return undefined
    const timer = setTimeout(() => setSplash('off'), SPLASH_FADE_MS)
    return () => clearTimeout(timer)
  }, [splash])

  if (loading) {
    // Still reading the session. Nothing to sign out of yet, so "Try again"
    // is a full reload.
    // Same fragment shape and key as the return at the bottom, so it stays one
    // element (and the bar never restarts) as the app mounts under it.
    return (
      <>
        {null}
        <LoadingScreen key="splash" stage="session" onRetry={() => window.location.reload()} />
      </>
    )
  }

  if (!session) {
    return <Navigate to="/login" replace />
  }

  if (profileLoading) {
    return (
      <>
        {null}
        <LoadingScreen key="splash" stage="profile" onRetry={retryEmployee} onSignOut={signOut} />
      </>
    )
  }

  // The lookup ERRORED (after AuthContext's own retries) — the server or the
  // connection failed, which says nothing about the account. This used to fall
  // through to "Account not linked", which is how a database hiccup on
  // 2026-09-21 told every employee their login was broken.
  if (!employee && employeeStatus === 'error') {
    return (
      <main style={{ padding: 24 }}>
        <h1>Couldn't load your account</h1>
        <p>
          The CRM couldn't reach its server just now. Your account is fine —
          try again in a moment.
        </p>
        {employeeError && <p style={{ color: 'var(--vip-muted)' }}>{employeeError}</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button type="button" className="vip-btn" style={{ width: 'auto', padding: '0 20px' }} onClick={retryEmployee}>
            Try again
          </button>
          <button type="button" className="vip-btn vip-btn-secondary" style={{ width: 'auto' }} onClick={signOut}>
            Log out
          </button>
        </div>
      </main>
    )
  }

  if (!employee) {
    return (
      <main style={{ padding: 24 }}>
        <h1>Account not linked</h1>
        <p>
          Your login isn't linked to an employee record yet. Contact your
          admin to get your account connected.
        </p>
        {employeeError && <p style={{ color: 'crimson' }}>{employeeError}</p>}
        <button type="button" className="vip-btn vip-btn-secondary" style={{ marginTop: 16, width: 'auto' }} onClick={signOut}>
          Log out
        </button>
      </main>
    )
  }

  // RLS (Schema/rls_policies.sql) already refuses every query for a
  // deactivated employee at the database layer — this is the UI-level
  // mirror, so a rep whose access was pulled sees a clear reason instead
  // of every screen just silently coming back empty.
  if (!employee.is_active) {
    return (
      <main style={{ padding: 24 }}>
        <h1>Account deactivated</h1>
        <p>Your account has been deactivated. Contact your admin if you think this is a mistake.</p>
        <button type="button" className="vip-btn vip-btn-secondary" style={{ marginTop: 16, width: 'auto' }} onClick={signOut}>
          Log out
        </button>
      </main>
    )
  }

  // Which business (SEAFORM.md). Set during render, before the screen below
  // mounts and asks for anything. Someone in one business is simply in it;
  // someone in both is asked when the app is opened.
  const mine = businessesOf(employee)
  if (mine.length === 1) {
    if (activeBusiness() !== mine[0] || mine[0] !== LOADED_BUSINESS) {
      setActiveBusiness(mine[0])
      // The app was loaded with the other business's lists: load it again.
      // (Only if the choice was really kept, or this would never stop.)
      if (mine[0] !== LOADED_BUSINESS && storedBusiness() === mine[0]) {
        window.location.reload()
        return <LoadingScreen key="splash" stage="profile" onRetry={retryEmployee} />
      }
    }
  } else if (choosing || !mine.includes(storedBusiness())) {
    const pick = (business) => {
      const switching = choosing && business !== activeBusiness()
      setActiveBusiness(business)
      if (switching || business !== LOADED_BUSINESS) {
        // A full load: nothing on screen or in memory crosses over, and the
        // stage and source lists are built for the business picked. A first
        // pick keeps the address that was opened.
        if (switching) forgetScreenFilters()
        if (switching) window.location.assign('/')
        else window.location.reload()
        return
      }
      setChoosing(false)
      setPicked(business)
    }
    return (
      <>
        <BusinessChooser onPick={pick} />
        {splash !== 'off' && (
          <LoadingScreen key="splash" stage="profile" leaving={splash === 'leaving'} onRetry={retryEmployee} />
        )}
      </>
    )
  }

  if (allowedRoles && !allowedRoles.includes(employee.role)) {
    return <Navigate to="/" replace />
  }

  const isHome = location.pathname === '/'
  // Every route reached by "drilling in" from a tab (New Lead, Log Activity,
  // Lead Detail, Profile, My Team, Sales Exec Profile — anything not in
  // TAB_ROUTES) hides the mobile tab bar entirely below 1024px, replaced by
  // each page's own sticky action bar or nothing (see vipsar-theme.css's
  // .vip-drilled rules) — the ≥1024px sidebar is unaffected either way.
  const isDrilled = !isTabRoute(location.pathname, employee.role)

  return (
    <>
      {/* inert while the splash covers it: nothing behind it takes focus */}
      <div
        className={isHome ? 'vip-app vip-home' : isDrilled ? 'vip-app vip-drilled' : 'vip-app'}
        inert={splash === 'up'}
      >
        <a href="#vip-main" className="vip-skip-link">Skip to content</a>
        <AppNav />
        <div className="vip-body" id="vip-main" tabIndex={-1}>{children}</div>
        <BottomNav />
      </div>
      {splash !== 'off' && (
        <LoadingScreen key="splash" stage="profile" leaving={splash === 'leaving'} onRetry={retryEmployee} />
      )}
    </>
  )
}

export default ProtectedRoute
