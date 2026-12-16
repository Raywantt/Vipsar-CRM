import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { LaIcon } from '../components/LogActivityIcons'
import { usePersistedFilterState } from '../hooks/usePersistedFilterState'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { useAuth } from '../contexts/AuthContext'
import { fetchTeamMembers } from '../lib/employeeQueries'
import { roleLabel } from '../lib/roles'
import { errorMessage } from '../lib/errorMessage'

// The desktop Role dropdown: one choice at a time, "All roles" clears it. A
// button that reads like the All leads filters, opening a short list under it.
function RoleMenu({ roles, value, onChange }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const listId = useId()
  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])
  const pick = (r) => {
    onChange(r)
    setOpen(false)
  }
  return (
    <div className="vip-ll-field vip-tm-rolefield" ref={rootRef}>
      <span className="vip-ll-label">Role</span>
      <button
        type="button"
        className={value ? 'vip-ll-dd vip-ll-on' : 'vip-ll-dd'}
        aria-label="Role"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="vip-ll-dd-text">{value ? roleLabel(value) : 'All roles'}</span>
        <LaIcon name="down" size={15} />
      </button>
      {open && (
        <div className="vip-tm-menu" id={listId} role="listbox" aria-label="Role">
          {['', ...roles].map((r) => (
            <button
              key={r || 'all'}
              type="button"
              role="option"
              aria-selected={value === r}
              className={value === r ? 'vip-tm-menu-opt vip-tm-menu-on' : 'vip-tm-menu-opt'}
              onClick={() => pick(r)}
            >
              <span>{r ? roleLabel(r) : 'All roles'}</span>
              {value === r && <LaIcon name="check" size={16} strokeWidth={2.6} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// A column's sort value, compared as text. Ties keep the order they came in
// (the query's own, by name).
const SORTERS = {
  name: (e) => e.name ?? '',
  role: (e) => roleLabel(e.role),
  office: (e) => e.office_location ?? '',
  mobile: (e) => e.mobile ?? '',
}
const COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'role', label: 'Role' },
  { key: 'office', label: 'Office' },
  { key: 'mobile', label: 'Mobile' },
]

// Labels come from src/lib/roles.js now. This file used to hold its own map
// containing only sales_executive, on the assumption that was the only role
// fetchTeamMembers could return — Phase 8's sales_coordinator broke that, and
// coordinators would have rendered here with the raw column value as their
// label (and as their filter chip). The role filter below is built from the
// data, so they appear as their own chip automatically.

// Persisted across a "click into an exec's profile, then Back" round trip,
// reset on a fresh nav-link visit — see usePersistedFilterState's own
// header comment.
const FILTERS_STORAGE_KEY = 'vip-filters:my-team'

function MyTeam() {
  // Owner-only until 2026-09-03; a sales manager gets the same directory
  // narrowed to their own reports. The narrowing is client-side because
  // `employees` SELECT is deliberately open to every active employee (name
  // lookups, "Accompanied by"), so the database will hand back the whole
  // roster no matter who asks — same reason fetchMyManagedExecs filters in
  // JS. Nothing sensitive rides on it: the per-card stats below come from
  // fetchLeadsForBreakdown(), which IS RLS-scoped, so a manager could not
  // see another team's numbers even if this filter were removed.
  //
  // fetchTeamMembers() used to `.neq('role', 'owner')` server-side, which
  // meant a co-owner account never appeared here at all (reported
  // 2026-09-09 — "show other owners also in my team"). The only row that
  // must never appear is the viewer's own, so that exclusion now happens
  // here, by id, rather than by role — a second owner shows up like any
  // other employee.
  useBrandV2Page()
  const { employee } = useAuth()
  const isManager = employee?.role === 'sales_manager'
  const [roleFilterRaw, setRoleFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'roleFilter', '')
  const [search, setSearch] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'search', '')
  // The desktop table's sort. Not remembered: it opens by name, as before.
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' })
  // The phone's Role sheet.
  const [roleSheet, setRoleSheet] = useState(false)

  // INSTANT OPEN — remembered on the device. The page now reads only the team
  // list: the per-person lead numbers (open leads, open pipeline, needs
  // attention) were dropped on 2026-12-16 because they only apply to salespeople.
  const teamQuery = useCachedQuery(['team', 'members'], fetchTeamMembers)
  const loading = teamQuery.result === undefined
  const error = teamQuery.result?.error ? errorMessage(teamQuery.result.error) : null

  const employees = useMemo(() => {
    const res = teamQuery.result
    if (!res || res.error) return []
    const roster = (res.data ?? []).filter((e) => e.id !== employee?.id)
    return isManager ? roster.filter((e) => e.manager_id === employee?.id) : roster
  }, [teamQuery.result, isManager, employee?.id])

  const roles = useMemo(() => [...new Set(employees.map((e) => e.role))].sort(), [employees])
  // The Role filter needs at least two roles to mean anything (a manager's
  // reports are all one), and a remembered choice whose role is no longer on
  // the team must not hide everyone with nothing left to clear it.
  const showRoleFilter = roles.length > 1
  const roleFilter = showRoleFilter && roles.includes(roleFilterRaw) ? roleFilterRaw : ''

  const term = search.trim().toLowerCase()
  const filtered = employees.filter((e) => {
    if (roleFilter && e.role !== roleFilter) return false
    if (term && !e.name.toLowerCase().includes(term)) return false
    return true
  })

  // Desktop only: the same people, in the order the headings ask for. Array.sort
  // is stable, so equal rows stay in name order.
  const get = SORTERS[sort.key]
  const sortedAsc = [...filtered].sort((a, b) => {
    return String(get(a)).localeCompare(String(get(b)), undefined, { sensitivity: 'base' })
  })
  const sorted = sort.dir === 'desc' ? sortedAsc.reverse() : sortedAsc

  // A first click sorts A to Z; a second click flips it.
  const toggleSort = (key) =>
    setSort((cur) => (cur.key === key ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }))

  // Phone Role sheet: Escape closes, and the page behind doesn't scroll.
  useEffect(() => {
    if (!roleSheet) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setRoleSheet(false)
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [roleSheet])
  const pickRole = (r) => {
    setRoleFilter(r)
    setRoleSheet(false)
  }

  const emptyText = employees.length === 0 ? 'No team members yet — add one from Settings.' : 'No team members found.'

  const inactiveTag = (emp) => (!emp.is_active ? <span className="vip-ll-tag">Inactive</span> : null)

  const roleSheetNode = !roleSheet
    ? null
    : createPortal(
        <>
          <div className="vip-ll-backdrop" onClick={() => setRoleSheet(false)} />
          <div className="vip-ll-sheet" role="dialog" aria-modal="true" aria-label="Role">
            <div className="vip-ll-sheet-handle" aria-hidden="true" />
            <div className="vip-ll-sheet-head">
              <h3 className="vip-ll-sheet-title">Role</h3>
            </div>
            <div className="vip-ll-sheet-body vip-tm-sheet-body" role="radiogroup" aria-label="Role">
              {['', ...roles].map((r) => (
                <button
                  key={r || 'all'}
                  type="button"
                  role="radio"
                  aria-checked={roleFilter === r}
                  className={roleFilter === r ? 'vip-tm-opt vip-tm-opt-on' : 'vip-tm-opt'}
                  onClick={() => pickRole(r)}
                >
                  <span>{r ? roleLabel(r) : 'All roles'}</span>
                  {roleFilter === r && <LaIcon name="check" size={18} strokeWidth={2.6} />}
                </button>
              ))}
            </div>
          </div>
        </>,
        document.body
      )

  return (
    <div className="vip-wide vip-wide-team vip-ll vip-tm">
      {employees.length > 0 && (
        <>
          <div className="vip-ll-toolbar">
            <div className="vip-ll-box">
              <span className="vip-ll-box-ic">
                <LaIcon name="search" size={18} />
              </span>
              <input
                className="vip-ll-input"
                type="search"
                name="team-search"
                autoComplete="off"
                aria-label="Search team members"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search team members…"
              />
              {search && (
                <button type="button" className="vip-ll-clear" aria-label="Clear search" onClick={() => setSearch('')}>
                  <LaIcon name="x" size={16} />
                </button>
              )}
            </div>
            {showRoleFilter && (
              <div className="vip-only-desktop vip-tm-rolebar">
                <RoleMenu roles={roles} value={roleFilter} onChange={setRoleFilter} />
                {roleFilter && (
                  <button type="button" className="vip-ll-link vip-tm-clear" onClick={() => setRoleFilter('')}>
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>

          {showRoleFilter && (
            <div className="vip-only-mobile vip-ll-chips">
              <button type="button" className={roleFilter ? 'vip-ll-chip vip-ll-on' : 'vip-ll-chip'} onClick={() => setRoleSheet(true)}>
                {roleFilter ? `Role: ${roleLabel(roleFilter)}` : 'Role'}
                <LaIcon name="down" size={13} />
              </button>
              {roleFilter && (
                <button type="button" className="vip-ll-link" onClick={() => setRoleFilter('')}>
                  Clear
                </button>
              )}
            </div>
          )}

          <p className="vip-tm-count">
            {filtered.length} of {employees.length} team member{employees.length === 1 ? '' : 's'}
          </p>
        </>
      )}

      {error && <p className="vip-error" role="alert">{error}</p>}

      {loading ? (
        <div className="vip-ll-card"><p className="vip-ll-empty">Loading…</p></div>
      ) : filtered.length === 0 ? (
        <div className="vip-ll-card"><p className="vip-ll-empty">{emptyText}</p></div>
      ) : (
        <>
          {/* Phone: one card, a row per person. */}
          <div className="vip-only-mobile vip-ll-card vip-tm-list">
            {filtered.map((emp) => (
              <div key={emp.id} className="vip-tm-row">
                {/* The whole row opens the profile (the link's ::after covers it);
                    the number sits above that to be tapped on its own. */}
                <Link to={`/employees/${emp.id}`} className="vip-tm-rowlink">
                  <span className="vip-tm-name-row">
                    <span className="vip-tm-name">{emp.name}</span>
                    {inactiveTag(emp)}
                  </span>
                  <span className="vip-tm-sub">{[roleLabel(emp.role), emp.office_location].filter(Boolean).join(' · ')}</span>
                </Link>
                {emp.mobile && (
                  <a className="vip-tm-tel" href={`tel:${emp.mobile.replace(/[^\d+]/g, '')}`}>
                    {emp.mobile}
                  </a>
                )}
              </div>
            ))}
          </div>

          {/* Desktop: a table; the headings sort it. */}
          <div className="vip-only-desktop vip-ll-card vip-tm-table" role="table" aria-label="Team">
            <div className="vip-tm-thead" role="row">
              {COLUMNS.map((c) => {
                const on = sort.key === c.key
                return (
                  <span
                    key={c.key}
                    role="columnheader"
                    aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  >
                    <button type="button" className={on ? 'vip-tm-th vip-tm-th-on' : 'vip-tm-th'} onClick={() => toggleSort(c.key)}>
                      {c.label}
                      {on && (
                        <span className={sort.dir === 'asc' ? 'vip-tm-arrow vip-tm-arrow-up' : 'vip-tm-arrow'} aria-hidden="true">
                          <LaIcon name="down" size={13} />
                        </span>
                      )}
                    </button>
                  </span>
                )
              })}
              <span aria-hidden="true" />
            </div>
            {sorted.map((emp) => (
              <Link key={emp.id} to={`/employees/${emp.id}`} className="vip-tm-trow" role="row">
                <span role="cell" className="vip-tm-cell vip-tm-name-row">
                  <span className="vip-tm-name">{emp.name}</span>
                  {inactiveTag(emp)}
                </span>
                <span role="cell" className="vip-tm-cell">{roleLabel(emp.role)}</span>
                <span role="cell" className="vip-tm-cell">{emp.office_location || '—'}</span>
                <span role="cell" className="vip-tm-cell vip-tm-mobile">{emp.mobile || '—'}</span>
                <span className="vip-tm-go" aria-hidden="true"><LaIcon name="chev" size={16} /></span>
              </Link>
            ))}
          </div>
        </>
      )}
      {roleSheetNode}
    </div>
  )
}

export default MyTeam
