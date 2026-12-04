import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { errorMessage } from '../lib/errorMessage'
import { FROM_LOGIN_KEY } from '../components/LoadingScreen'
import { takeSplashStart } from '../lib/splashTiming'

// Supabase Auth's own wording for a bad email/password pair. Everything else
// still goes through errorMessage(), which already turns network failures
// into "check your connection" wording.
function loginErrorMessage(error) {
  if (/invalid login credentials/i.test(error?.message ?? '')) {
    return 'Wrong email or password. Check both and try again.'
  }
  return errorMessage(error)
}

function EyeIcon({ open }) {
  return open ? (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c6 0 9.5 7 9.5 7a16 16 0 0 1-3 3.8" />
      <path d="M6.6 6.6C4 8.3 2.5 12 2.5 12s3.5 7 9.5 7c1.8 0 3.4-.6 4.7-1.4" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  ) : (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function Login() {
  const { session, loading } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  // The page's own splash ended here, at the form: the loading screen after
  // signing in starts its own clock.
  useEffect(() => {
    takeSplashStart()
  }, [])

  // Signed in → the route guard owns what comes next: the app, the loading
  // screen, "Account not linked" or "Couldn't load your account". Waiting here
  // for the employee row as well used to leave someone whose lookup failed
  // staring at a login form they had already filled in, with no message at all.
  if (!loading && session) {
    return <Navigate to="/" replace />
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    // Stamped before the request, not after: the SIGNED_IN event can re-render
    // into the loading screen before this await resumes.
    try {
      sessionStorage.setItem(FROM_LOGIN_KEY, String(Date.now()))
    } catch {
      // storage unavailable (private mode) — the wordmark just won't slide
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    setSubmitting(false)
    if (error) {
      try {
        sessionStorage.removeItem(FROM_LOGIN_KEY)
      } catch {
        // ignore
      }
      setError(loginErrorMessage(error))
    }
  }

  return (
    <div className="vip-login-page">
      <div className="vip-login">
        <div className="vip-login-brand">
          <img className="vip-login-wordmark" src="/vipsar-wordmark-light.svg" alt="VIPSAR" />
        </div>

        <form className="vip-login-form" onSubmit={handleSubmit}>
          <div className="vip-login-field">
            <label className="vip-login-label" htmlFor="login-email">Email</label>
            <input
              id="login-email"
              className="vip-input"
              type="email"
              name="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              spellCheck="false"
              autoCapitalize="none"
              aria-invalid={error ? 'true' : undefined}
              required
            />
          </div>

          <div className="vip-login-field">
            <label className="vip-login-label" htmlFor="login-password">Password</label>
            <div className="vip-login-password">
              <input
                id="login-password"
                className="vip-input"
                type={showPassword ? 'text' : 'password'}
                name="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                aria-invalid={error ? 'true' : undefined}
                required
              />
              <button
                type="button"
                className="vip-login-eye"
                onClick={() => setShowPassword((shown) => !shown)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                <EyeIcon open={showPassword} />
              </button>
            </div>
          </div>

          {error && <p className="vip-error" role="alert">{error}</p>}

          <button className="vip-btn vip-login-submit" type="submit" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Log in'}
            {submitting && (
              <span className="vip-login-submit-bar" aria-hidden="true">
                <span />
              </span>
            )}
          </button>
        </form>
      </div>
    </div>
  )
}

export default Login
