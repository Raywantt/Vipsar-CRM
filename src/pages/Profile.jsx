import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { getPushPermissionState, hasActiveSubscription, subscribeToPush, unsubscribeFromPush } from '../lib/pushSubscription'
import { fetchAllEmployees, fetchCoordinators, fetchManagers } from '../lib/employeeQueries'
import { roleLabel } from '../lib/roles'
import AddEmployeeForm from '../components/AddEmployeeForm'
import ManageEmployeesSection from '../components/ManageEmployeesSection'
import DeletePartySection from '../components/DeletePartySection'
import ChangePasswordForm from '../components/ChangePasswordForm'
import { errorMessage } from '../lib/errorMessage'
import { getStoredTheme, setTheme, fetchAccountTheme, saveAccountTheme } from '../lib/theme'
import { fetchShowTestAccounts, saveShowTestAccounts } from '../lib/testAccounts'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { LaIcon } from '../components/LogActivityIcons'
import Switch from '../components/Switch'
import { getInitials } from '../lib/initials'

const THEME_OPTIONS = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

function Profile() {
  // Brand v2, screen 11 (the "Profile · phone / desktop" boards).
  useBrandV2Page()
  const { employee, user, signOut } = useAuth()
  const isOwner = employee?.role === 'owner'

  const [permission, setPermission] = useState('default')
  const [subscribed, setSubscribed] = useState(false)
  const [notifBusy, setNotifBusy] = useState(false)
  const [notifError, setNotifError] = useState(null)

  const [employees, setEmployees] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [managers, setManagers] = useState([])
  const [employeesLoading, setEmployeesLoading] = useState(isOwner)
  const [addingEmployee, setAddingEmployee] = useState(false)

  const [changingPassword, setChangingPassword] = useState(false)

  const [theme, setThemeChoice] = useState(getStoredTheme)
  const [themeSaveWarning, setThemeSaveWarning] = useState(null)

  // Owner only: whether test accounts and their data are visible to them.
  // null while loading. Changing it bumps employeesVersion so Manage
  // employees below refetches under the new visibility.
  const [showTest, setShowTest] = useState(null)
  const [showTestBusy, setShowTestBusy] = useState(false)
  const [showTestError, setShowTestError] = useState(null)
  const [employeesVersion, setEmployeesVersion] = useState(0)

  useEffect(() => {
    if (!isOwner || !employee?.id) return
    let active = true
    fetchShowTestAccounts(employee.id).then(({ data, error }) => {
      if (!active) return
      if (error) setShowTestError(errorMessage(error))
      setShowTest(data)
    })
    return () => {
      active = false
    }
  }, [isOwner, employee?.id])

  async function handleShowTestChange(next) {
    setShowTestBusy(true)
    setShowTestError(null)
    const { data, error } = await saveShowTestAccounts(employee.id, next)
    setShowTestBusy(false)
    if (error) return setShowTestError(errorMessage(error))
    setShowTest(Boolean(data?.show_test_accounts))
    setEmployeesVersion((v) => v + 1)
  }

  function handleThemeChange(value) {
    setTheme(value)
    setThemeChoice(value)
    setThemeSaveWarning(null)
    if (!employee) return
    saveAccountTheme(employee.id, value).then(({ error }) => {
      if (error) setThemeSaveWarning("Saved on this device, but couldn't sync to your account.")
    })
  }

  useEffect(() => {
    setPermission(getPushPermissionState())
    hasActiveSubscription().then(setSubscribed)
  }, [])

  // Converges to whatever's actually saved on the account, in case this
  // page rendered before AuthContext's own post-login sync (see
  // AuthContext.jsx) had a chance to resolve — e.g. the very first visit to
  // Profile right after logging in on a new device. A no-op re-application
  // if the two already agree.
  useEffect(() => {
    if (!employee) return
    let active = true
    fetchAccountTheme(employee.id).then((accountTheme) => {
      if (!active || !accountTheme) return
      setTheme(accountTheme)
      setThemeChoice(accountTheme)
    })
    return () => {
      active = false
    }
  }, [employee])

  useEffect(() => {
    if (!isOwner) return
    let active = true
    Promise.all([fetchAllEmployees(), fetchCoordinators(), fetchManagers()]).then(
      ([all, coords, mgrs]) => {
        if (!active) return
        setEmployeesLoading(false)
        if (!all.error) setEmployees(all.data ?? [])
        if (!coords.error) setCoordinators(coords.data ?? [])
        if (!mgrs.error) setManagers(mgrs.data ?? [])
      }
    )
    return () => {
      active = false
    }
  }, [isOwner, employeesVersion])

  function upsertEmployee(row) {
    setEmployees((prev) => {
      const exists = prev.some((e) => e.id === row.id)
      return exists ? prev.map((e) => (e.id === row.id ? row : e)) : [...prev, row].sort((a, b) => a.name.localeCompare(b.name))
    })
    // Keep the "Reports to" options in step with the role just saved, without
    // a refetch: promoting someone to coordinator has to make them selectable
    // immediately, and demoting them has to stop other execs being assignable
    // to a person who is no longer a coordinator.
    setCoordinators((prev) => {
      const eligible = row.role === 'sales_coordinator' && row.is_active
      const listed = prev.some((c) => c.id === row.id)
      if (eligible && !listed) {
        return [...prev, { id: row.id, name: row.name }].sort((a, b) => a.name.localeCompare(b.name))
      }
      if (!eligible && listed) return prev.filter((c) => c.id !== row.id)
      return listed ? prev.map((c) => (c.id === row.id ? { id: row.id, name: row.name } : c)) : prev
    })
    // Same treatment for the manager list, for the same reason: promoting
    // someone to Sales Manager has to make them selectable in the "Reports to
    // (Manager)" dropdown immediately, without a refetch.
    setManagers((prev) => {
      const eligible = row.role === 'sales_manager' && row.is_active
      const listed = prev.some((m) => m.id === row.id)
      if (eligible && !listed) {
        return [...prev, { id: row.id, name: row.name }].sort((a, b) => a.name.localeCompare(b.name))
      }
      if (!eligible && listed) return prev.filter((m) => m.id !== row.id)
      return listed ? prev.map((m) => (m.id === row.id ? { id: row.id, name: row.name } : m)) : prev
    })
  }

  async function handleToggleNotifications() {
    setNotifBusy(true)
    setNotifError(null)

    if (subscribed) {
      const { error } = await unsubscribeFromPush(employee.id)
      setNotifBusy(false)
      if (error) {
        setNotifError(errorMessage(error))
        return
      }
      setSubscribed(false)
      return
    }

    const { error } = await subscribeToPush(employee.id)
    setNotifBusy(false)
    if (error) {
      setNotifError(errorMessage(error))
      return
    }
    setSubscribed(true)
    setPermission(getPushPermissionState())
  }

  const notifUnavailable = permission === 'unsupported' || permission === 'denied'

  return (
    <div className={isOwner ? 'vip-wide vip-pf vip-pf-owner' : 'vip-narrow vip-pf'}>
      <div className="vip-pf-me">
        <div className="vip-card vip-pf-hdr">
          <div className="vip-pf-hdr-top">
            <span className="vip-pf-av" aria-hidden="true">{getInitials(employee?.name)}</span>
            <div className="vip-pf-who">
              <div className="vip-pf-name">{employee?.name}</div>
              <span className="vip-pf-role">{roleLabel(employee?.role)}</span>
            </div>
          </div>
          <dl className="vip-pf-facts">
            <div>
              <dt>Mobile</dt>
              <dd>{employee?.mobile || 'Not set'}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{user?.email}</dd>
            </div>
          </dl>
        </div>

        <div className="vip-pf-group">
          <div className="vip-pf-row">
            <span className="vip-pf-ico"><LaIcon name="bell" size={19} /></span>
            <div className="vip-pf-txt">
              <div className="vip-pf-t1">Notifications</div>
              {!notifUnavailable && (
                <div className="vip-pf-t2">
                  {subscribed ? 'Reminders are on for this device' : 'Get follow-up reminders on this device'}
                </div>
              )}
            </div>
            <Switch
              checked={notifUnavailable ? false : subscribed}
              disabled={notifUnavailable || notifBusy}
              onChange={handleToggleNotifications}
              label="Follow-up reminders on this device"
            />
            {permission === 'unsupported' && (
              <p className="vip-pf-note">Push notifications aren't supported on this browser or device.</p>
            )}
            {permission === 'denied' && (
              <p className="vip-pf-note">
                Notifications are blocked for this site. Enable them in your browser's site settings to get follow-up reminders.
              </p>
            )}
            {notifError && <p className="vip-error vip-pf-full" role="alert">{notifError}</p>}
          </div>

          <div className="vip-pf-row vip-pf-row-app">
            <span className="vip-pf-ico"><LaIcon name="sun" size={19} /></span>
            <div className="vip-pf-txt">
              <div className="vip-pf-t1">Appearance</div>
              <div className="vip-pf-t2 vip-only-desktop">System follows your device's own setting</div>
            </div>
            <div className="vip-pf-seg" role="group" aria-label="Appearance">
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={theme === opt.value ? 'vip-pf-seg-btn vip-pf-seg-on' : 'vip-pf-seg-btn'}
                  aria-pressed={theme === opt.value}
                  onClick={() => handleThemeChange(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="vip-pf-note vip-only-mobile">System matches your phone or browser's own light or dark setting.</p>
            {themeSaveWarning && <p className="vip-error vip-pf-full" role="alert">{themeSaveWarning}</p>}
          </div>

          {changingPassword ? (
            <div className="vip-pf-row vip-pf-row-open">
              <span className="vip-pf-ico"><LaIcon name="lock" size={19} /></span>
              <div className="vip-pf-txt">
                <div className="vip-pf-t1">Change password</div>
              </div>
              <button type="button" className="vip-btn-link" onClick={() => setChangingPassword(false)}>
                Close
              </button>
              <div className="vip-pf-full">
                <ChangePasswordForm email={user?.email} onCancel={() => setChangingPassword(false)} />
              </div>
            </div>
          ) : (
            <button type="button" className="vip-pf-row vip-pf-row-btn" onClick={() => setChangingPassword(true)}>
              <span className="vip-pf-ico"><LaIcon name="lock" size={19} /></span>
              <div className="vip-pf-txt">
                <div className="vip-pf-t1">Change password</div>
              </div>
              <span className="vip-pf-chev" aria-hidden="true"><LaIcon name="chev" size={18} /></span>
            </button>
          )}
        </div>
      </div>

      {/* Owner only, both widths. Off (the default) keeps the CRM showing
          real work only; the hiding is a database rule, so this switch is
          the one control — see Schema/migration_hide_test_accounts.sql.

          Owner-only admin tooling lives together under one Admin heading.
          Add employee and Delete a party stay desktop-only
          (design_handoff_vipsar_mobile: "not shown on mobile") — both are
          sit-down tasks needing a UUID pasted from the Supabase dashboard, or
          a deliberate destructive confirm.

          Manage employees is deliberately NOT in that wrapper as of Phase 8:
          it now owns coordinator assignment, which is a normal
          "reshuffle who reports to whom" action an owner may well do from a
          phone. Keeping it desktop-only would have meant the only route to it
          was a laptop. */}
      {isOwner && (
        <div className="vip-pf-admin">
          <div className="vip-pf-sec">
            <span className="vip-pf-sec-t">Admin</span>
            <span className="vip-pf-sec-s">only you see this</span>
          </div>

          <div className="vip-pf-group">
            <div className="vip-pf-row">
              <span className="vip-pf-ico"><LaIcon name="flask" size={19} /></span>
              <div className="vip-pf-txt">
                <div className="vip-pf-t1">Test accounts</div>
                <div className="vip-pf-t2">
                  Only for you. When off, the test logins and everything they created are hidden from every screen and
                  figure. Turn on only while testing.
                </div>
              </div>
              <Switch
                checked={Boolean(showTest)}
                disabled={showTest === null || showTestBusy}
                onChange={(e) => handleShowTestChange(e.target.checked)}
                label="Show test accounts and their data"
              />
              {showTestError && (
                <p className="vip-error vip-pf-full" role="alert">
                  {showTestError}
                </p>
              )}
            </div>
          </div>

          {employeesLoading ? (
            <p className="vip-empty">Loading employees…</p>
          ) : (
            <ManageEmployeesSection
              employees={employees}
              coordinators={coordinators}
              managers={managers}
              currentEmployeeId={employee?.id}
              onUpdated={upsertEmployee}
            />
          )}

          <div className="vip-only-desktop">
            <div className="vip-card">
              <div className="vip-card-head">
                <h2 className="vip-card-title">Add employee</h2>
                {!addingEmployee && (
                  <button type="button" className="vip-btn-link" onClick={() => setAddingEmployee(true)}>
                    + Add
                  </button>
                )}
              </div>
              {addingEmployee && (
                <AddEmployeeForm
                  onCreated={(row) => {
                    upsertEmployee(row)
                    setAddingEmployee(false)
                  }}
                  onCancel={() => setAddingEmployee(false)}
                />
              )}
            </div>
          </div>

          <div className="vip-only-desktop">
            <DeletePartySection />
          </div>
        </div>
      )}

      <button type="button" className="vip-btn vip-btn-secondary vip-pf-out" onClick={signOut}>
        <LaIcon name="out" size={18} />
        Log out
      </button>
    </div>
  )
}

export default Profile
