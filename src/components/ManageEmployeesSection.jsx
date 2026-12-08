import { useState } from 'react'
import NumPadInput from './NumPadInput'
import Switch from './Switch'
import { LaIcon } from './LogActivityIcons'
import {
  updateEmployeeRole,
  updateEmployeeActive,
  updateEmployeeMobile,
  updateEmployeeCoordinator,
  updateEmployeeManager,
  updateEmployeeCanExportLeads,
  fetchEmployeeDataCounts,
} from '../lib/employeeQueries'
import { resetEmployeePassword } from '../lib/authQueries'
import { ROLES, ROLE_OPTIONS, canHaveCoordinator, canHaveManager, canSeeSalesDashboard, carriesOwnLeads, roleLabel } from '../lib/roles'
import { errorMessage } from '../lib/errorMessage'

const MIN_RESET_PASSWORD_LENGTH = 6 // mirrors ChangePasswordForm.jsx's own rule

function EmployeeRow({ emp, isSelf, coordinators, managers, onUpdated }) {
  const [role, setRole] = useState(emp.role)
  const [coordinatorId, setCoordinatorId] = useState(emp.coordinator_id ?? '')
  const [managerId, setManagerId] = useState(emp.manager_id ?? '')
  const [mobile, setMobile] = useState(emp.mobile ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  // Set when a role change would strand data — holds the counts so the
  // confirmation can state them, rather than warning in the abstract.
  const [pendingRoleChange, setPendingRoleChange] = useState(null)

  // Owner-set password reset. Its own state, separate from the row's main
  // `saving`/`error`, so typing a new password for someone can't be
  // clobbered by (or clobber) an in-flight role/mobile save.
  const [resettingPassword, setResettingPassword] = useState(false)
  const [newPasswordValue, setNewPasswordValue] = useState('')
  const [resetSaving, setResetSaving] = useState(false)
  const [resetError, setResetError] = useState(null)
  const [resetDone, setResetDone] = useState(false)

  const roleDirty = role !== emp.role
  const mobileDirty = mobile.trim() !== (emp.mobile ?? '')
  const coordinatorDirty = String(coordinatorId) !== String(emp.coordinator_id ?? '')
  const managerDirty = String(managerId) !== String(emp.manager_id ?? '')

  // Gated on the SAVED role, not the dropdown's current value: a coordinator
  // can only be attached to someone who is actually a sales executive or
  // sales manager right now, so offering the field mid-way through an
  // unsaved promotion would just produce a rejected write.
  const showCoordinator = canHaveCoordinator(emp.role)
  // The second, independent reporting line. Same gate, same reasoning — and
  // deliberately its own flag rather than reusing showCoordinator, so the two
  // lines stay independent if either rule ever changes.
  const showManager = canHaveManager(emp.role)

  async function commitRole() {
    setPendingRoleChange(null)
    setSaving(true)
    setError(null)
    const { data, error } = await updateEmployeeRole(emp.id, role)
    setSaving(false)
    if (error) {
      setError(errorMessage(error))
      return
    }
    setCoordinatorId(data.coordinator_id ?? '')
    // updateEmployeeRole may clear either or both reporting lines depending
    // on the new role (coordinator_id survives a move to sales_manager,
    // manager_id never does), so the local state for both has to follow the
    // row that came back or a dropdown could keep showing a link the
    // database has just dropped.
    setManagerId(data.manager_id ?? '')
    onUpdated(data)
  }

  async function handleSaveRole() {
    // Warn, don't block (product decision 2026-08-10). A coordinator or owner
    // holds no leads of their own, so moving someone out of the sales_executive
    // role leaves whatever they carry attributed to a non-rep. The owner may
    // well want that — they just shouldn't find out afterwards.
    //
    // carriesOwnLeads(), not `role !== 'sales_executive'`: a sales MANAGER
    // does carry their own leads, so promoting an exec to manager strands
    // nothing and must not raise this warning. Testing the literal role here
    // would tell the owner that a manager "carries no leads of their own",
    // which is the opposite of true.
    if (carriesOwnLeads(emp.role) && !carriesOwnLeads(role)) {
      setSaving(true)
      setError(null)
      const counts = await fetchEmployeeDataCounts(emp.id)
      setSaving(false)
      if (counts.error) {
        setError(errorMessage(counts.error))
        return
      }
      if (counts.leads + counts.activities > 0) {
        setPendingRoleChange(counts)
        return
      }
    }
    await commitRole()
  }

  async function handleSaveCoordinator() {
    setSaving(true)
    setError(null)
    const { data, error } = await updateEmployeeCoordinator(emp.id, coordinatorId)
    setSaving(false)
    if (error) {
      setError(errorMessage(error))
      return
    }
    onUpdated(data)
  }

  async function handleSaveManager() {
    setSaving(true)
    setError(null)
    const { data, error } = await updateEmployeeManager(emp.id, managerId)
    setSaving(false)
    if (error) {
      setError(errorMessage(error))
      return
    }
    onUpdated(data)
  }

  async function handleSaveMobile() {
    setSaving(true)
    setError(null)
    const { data, error } = await updateEmployeeMobile(emp.id, mobile.trim())
    setSaving(false)
    if (error) {
      setError(errorMessage(error))
      return
    }
    setMobile(data.mobile ?? '')
    onUpdated(data)
  }

  // Written the moment it's ticked, like Activate / Deactivate above — a
  // checkbox that needed a separate Save would be one more thing to forget.
  async function handleToggleExport(next) {
    setSaving(true)
    setError(null)
    const { data, error } = await updateEmployeeCanExportLeads(emp.id, next)
    setSaving(false)
    if (error) {
      setError(errorMessage(error))
      return
    }
    onUpdated(data)
  }

  async function handleToggleActive() {
    setSaving(true)
    setError(null)
    const { data, error } = await updateEmployeeActive(emp.id, !emp.is_active)
    setSaving(false)
    if (error) {
      setError(errorMessage(error))
      return
    }
    onUpdated(data)
  }

  async function handleResetPassword() {
    if (newPasswordValue.length < MIN_RESET_PASSWORD_LENGTH) {
      setResetError(`New password must be at least ${MIN_RESET_PASSWORD_LENGTH} characters.`)
      return
    }
    setResetSaving(true)
    setResetError(null)
    const { error } = await resetEmployeePassword(emp.id, newPasswordValue)
    setResetSaving(false)
    if (error) {
      setResetError(errorMessage(error))
      return
    }
    setNewPasswordValue('')
    setResetDone(true)
  }

  function closeResetPassword() {
    setResettingPassword(false)
    setNewPasswordValue('')
    setResetError(null)
    setResetDone(false)
  }

  return (
    <div className="vip-row vip-pf-emp">
      <div className="vip-pf-e-head">
        <div className="vip-row-title">{emp.name}</div>
        <div className="vip-row-meta">{emp.is_active ? 'Active' : 'Inactive'}</div>
      </div>

      <div className="vip-pf-e-line vip-pf-e-mobile">
        <NumPadInput
          variant="integer"
          label={`Mobile number for ${emp.name}`}
          type="text"
          maxLength={10}
          style={{ flex: 1 }}
          value={mobile}
          onChange={(e) => setMobile(e.target.value)}
          disabled={saving}
          aria-label={`Mobile number for ${emp.name}`}
        />
        {mobileDirty && (
          <button type="button" className="vip-btn-link" onClick={handleSaveMobile} disabled={saving}>
            Save
          </button>
        )}
      </div>

      <div className="vip-pf-e-line vip-pf-e-role">
        <select
          className="vip-select"
          style={{ flex: 1 }}
          value={role}
          onChange={(e) => setRole(e.target.value)}
          disabled={isSelf || saving}
          aria-label={`Role for ${emp.name}`}
        >
          {ROLE_OPTIONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        {roleDirty && !isSelf && (
          <button type="button" className="vip-btn-link" onClick={handleSaveRole} disabled={saving}>
            Save
          </button>
        )}
        <button
          type="button"
          className="vip-btn vip-btn-secondary vip-btn-sm"
          style={{ width: 'auto', flex: '0 0 auto' }}
          onClick={handleToggleActive}
          disabled={isSelf || saving}
        >
          {emp.is_active ? 'Deactivate' : 'Activate'}
        </button>
      </div>

      {!isSelf && (
        <div className="vip-pf-e-reset">
          {!resettingPassword ? (
            <button type="button" className="vip-btn-link" onClick={() => setResettingPassword(true)}>
              Reset password
            </button>
          ) : (
            <div className="vip-action-panel">
              {resetDone ? (
                <>
                  <p className="vip-success" role="status" aria-live="polite" style={{ marginTop: 0 }}>
                    Password changed for {emp.name}.
                  </p>
                  <p className="vip-form-note">Share it with them directly — it won't be shown again here.</p>
                  <div className="vip-btn-row">
                    <button type="button" className="vip-btn vip-btn-secondary vip-btn-sm" onClick={closeResetPassword}>
                      Done
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <label className="vip-field">
                    New password for {emp.name}
                    <input
                      className="vip-input"
                      type="password"
                      autoComplete="new-password"
                      value={newPasswordValue}
                      onChange={(e) => {
                        setNewPasswordValue(e.target.value)
                        setResetError(null)
                      }}
                      disabled={resetSaving}
                    />
                  </label>
                  <p className="vip-form-note">
                    This sets {emp.name}'s password directly — there's no way to see their current one (Supabase
                    never stores it in a readable form). Share the new password with them yourself once it's saved.
                  </p>
                  {resetError && <p className="vip-error" role="alert">{resetError}</p>}
                  <div className="vip-btn-row">
                    <button
                      type="button"
                      className="vip-btn vip-btn-dark vip-btn-sm"
                      onClick={handleResetPassword}
                      disabled={resetSaving || !newPasswordValue}
                    >
                      {resetSaving ? 'Saving…' : 'Save password'}
                    </button>
                    <button
                      type="button"
                      className="vip-btn vip-btn-secondary vip-btn-sm"
                      onClick={closeResetPassword}
                      disabled={resetSaving}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* An owner has it by role, so there is nothing to switch. Gated on the
          SAVED role, like the reporting-line fields below. Only a role that
          reaches All Leads (canSeeSalesDashboard) — the RFQ-desk roles have
          no list to put the button on. */}
      {emp.role !== ROLES.OWNER && canSeeSalesDashboard(emp.role) && (
        <div className="vip-pf-e-xl">
          <div className="vip-pf-e-xl-top">
            <span>Can download leads as Excel</span>
            <Switch
              checked={emp.can_export_leads === true}
              disabled={saving}
              onChange={(e) => handleToggleExport(e.target.checked)}
              label={`Can download leads as Excel, for ${emp.name}`}
            />
          </div>
          <p className="vip-form-note">
            Adds Download Excel to their All Leads: the leads they can see there, and a manager's team too.
          </p>
        </div>
      )}

      {showCoordinator && (
        <div className="vip-pf-e-line vip-pf-e-coord">
          <select
            className="vip-select"
            style={{ flex: 1 }}
            value={coordinatorId}
            onChange={(e) => setCoordinatorId(e.target.value)}
            disabled={saving}
            aria-label={`Reports to, for ${emp.name}`}
          >
            <option value="">— No coordinator —</option>
            {coordinators
              .filter((c) => c.id !== emp.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  Coordinator: {c.name}
                </option>
              ))}
          </select>
          {coordinatorDirty && (
            <button type="button" className="vip-btn-link" onClick={handleSaveCoordinator} disabled={saving}>
              Save
            </button>
          )}
        </div>
      )}

      {showManager && (
        <div className="vip-pf-e-line vip-pf-e-mgr">
          <select
            className="vip-select"
            style={{ flex: 1 }}
            value={managerId}
            onChange={(e) => setManagerId(e.target.value)}
            disabled={saving}
            aria-label={`Reports to which manager, for ${emp.name}`}
          >
            <option value="">— No manager —</option>
            {managers
              .filter((m) => m.id !== emp.id)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  Manager: {m.name}
                </option>
              ))}
          </select>
          {managerDirty && (
            <button type="button" className="vip-btn-link" onClick={handleSaveManager} disabled={saving}>
              Save
            </button>
          )}
        </div>
      )}

      {pendingRoleChange && (
        <div className="vip-action-panel vip-pf-e-panel">
          <p className="vip-form-note" style={{ marginTop: 0 }}>
            {emp.name} still holds{' '}
            <strong>
              {pendingRoleChange.leads} lead{pendingRoleChange.leads === 1 ? '' : 's'}
            </strong>{' '}
            and{' '}
            <strong>
              {pendingRoleChange.activities} activit{pendingRoleChange.activities === 1 ? 'y' : 'ies'}
            </strong>
            . A {roleLabel(role)} carries no leads of their own, so these stay on their name but they'll no longer
            work them. Reassign the leads first if that's not what you want.
          </p>
          <div className="vip-btn-row">
            <button type="button" className="vip-btn vip-btn-dark vip-btn-sm" onClick={commitRole} disabled={saving}>
              Change anyway
            </button>
            <button
              type="button"
              className="vip-btn vip-btn-secondary vip-btn-sm"
              onClick={() => {
                setPendingRoleChange(null)
                setRole(emp.role)
              }}
              disabled={saving}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && <p className="vip-error vip-pf-e-err" role="alert">{error}</p>}
    </div>
  )
}

// Same cap + note LeadsListCard/Search.jsx already use for their own
// search-result lists — a broad query (a single common letter) had no
// ceiling here before, unlike those two.
const MATCH_CAP = 50

function ManageEmployeesSection({ employees, coordinators, managers, currentEmployeeId, onUpdated }) {
  const [search, setSearch] = useState('')

  const term = search.trim().toLowerCase()
  const allMatches = term ? employees.filter((emp) => emp.name?.toLowerCase().includes(term)) : []
  const matches = allMatches.slice(0, MATCH_CAP)

  return (
    <div className="vip-card vip-pf-manage">
      <h2 className="vip-card-title">Manage employees</h2>

      <div className="vip-pf-search">
        <span className="vip-pf-search-ic" aria-hidden="true"><LaIcon name="search" size={18} /></span>
        <input
          className="vip-pf-search-in"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name…"
          aria-label="Search employees by name"
        />
        {search && (
          <button type="button" className="vip-pf-search-x" aria-label="Clear search" onClick={() => setSearch('')}>
            <LaIcon name="x" size={16} />
          </button>
        )}
      </div>

      {employees.length === 0 ? (
        <p className="vip-empty">No employees yet.</p>
      ) : !term ? (
        <p className="vip-empty">Type a name to search.</p>
      ) : matches.length === 0 ? (
        <p className="vip-empty">No employees found.</p>
      ) : (
        <>
          {allMatches.length > MATCH_CAP && (
            <p className="vip-form-note">
              Showing the first {MATCH_CAP} matches — refine your search for a complete list.
            </p>
          )}
          {matches.map((emp) => (
            <EmployeeRow
              key={emp.id}
              emp={emp}
              isSelf={emp.id === currentEmployeeId}
              coordinators={coordinators}
              managers={managers}
              onUpdated={onUpdated}
            />
          ))}
        </>
      )}

      <p className="vip-form-note">
        You can't change your own role or deactivate your own account here, to avoid accidentally locking yourself
        out — that needs another owner, or a direct edit in Supabase.
      </p>
      {coordinators.length === 0 && (
        <p className="vip-form-note">
          No sales coordinators yet. Set someone's role to Sales Coordinator first, then you can assign executives —
          or sales managers — to report to them.
        </p>
      )}
      {managers.length === 0 && (
        <p className="vip-form-note">
          No sales managers yet. Set someone's role to Sales Manager first, then you can assign executives to report to
          them. A manager keeps working their own leads — the two reporting lines are independent, so an executive can
          have a coordinator, a manager, both, or neither.
        </p>
      )}
    </div>
  )
}

export default ManageEmployeesSection
