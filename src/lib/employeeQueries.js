import { supabase } from './supabaseClient'
import { CARRIES_OWN_LEADS } from './roles'
import { fetchAllRows } from './fetchAllRows'
import { cachedQuery } from './queryCache'
import { fetchAccompaniedActivities } from './accompaniedQueries'
import { activeBusiness } from './business'

// The columns every write below reads back. Shared so adding a field doesn't
// mean remembering four separate .select() strings — coordinator_id was
// exactly that kind of addition, and a row returned without it would silently
// blank the "Reports to" dropdown after a save.
const EMPLOYEE_ROW = 'id, name, mobile, role, coordinator_id, manager_id, is_active, can_export_leads'

export function fetchAllEmployees() {
  return fetchAllRows(() => supabase.from('employees').select(EMPLOYEE_ROW, { count: 'exact' }).order('name'))
}

// Active sales coordinators, for the "Reports to" dropdown in Manage
// employees. Deactivated ones are excluded: assigning a team to someone whose
// database access is revoked would leave those execs effectively unsupervised
// while looking assigned.
export function fetchCoordinators() {
  return fetchAllRows(() =>
    supabase
      .from('employees')
      .select('id, name', { count: 'exact' })
      .eq('role', 'sales_coordinator')
      .eq('is_active', true)
      .order('name')
  )
}

// Active sales managers, for the "Reports to (Manager)" dropdown in Manage
// employees. Same shape and same reasoning as fetchCoordinators above:
// deactivated managers are excluded, because assigning a team to someone
// whose database access is revoked leaves those execs unsupervised while
// looking assigned.
export function fetchManagers() {
  return fetchAllRows(() =>
    supabase
      .from('employees')
      .select('id, name', { count: 'exact' })
      .eq('role', 'sales_manager')
      .eq('is_active', true)
      .order('name')
  )
}

// How much data an employee is still holding — used only to warn an owner
// before changing a sales executive's role (a coordinator owns no leads or
// activities of their own, so a demotion leaves that data attributed to
// someone who is no longer a rep). head:true means these are count-only
// requests, no rows transferred.
export async function fetchEmployeeDataCounts(employeeId) {
  const [leads, activities] = await Promise.all([
    supabase.from('leads').select('id', { count: 'exact', head: true }).eq('owner_employee_id', employeeId),
    supabase.from('activities').select('id', { count: 'exact', head: true }).eq('employee_id', employeeId),
  ])
  return {
    leads: leads.count ?? 0,
    activities: activities.count ?? 0,
    error: leads.error ?? activities.error ?? null,
  }
}

// Single employee's full identity fields for EmployeeProfile — office_location
// stands in for "territory" and created_at for "with VIPSAR since" (this app
// doesn't track a real hire date; both are noted as approximations on the
// page itself, not presented as exact).
// coordinator_id is selected so EmployeeProfile.jsx can decide whether a
// viewing sales_coordinator may see this page at all — a coordinator may
// open any exec who reports to them, same as the owner, but nobody else's.
export function fetchEmployeeProfile(id) {
  return supabase
    .from('employees')
    .select('id, name, role, office_location, is_active, created_at, coordinator_id, manager_id')
    .eq('id', id)
    .single()
}

// Every employee — including co-owner accounts — for the My Team screen.
// Used to `.neq('role', 'owner')`, which also hid a co-owner; the viewer's
// own row is excluded client-side instead (MyTeam.jsx), since this query has
// no notion of who's asking. office_location/created_at included for the
// same territory/tenure display EmployeeProfile already uses, is_active so a
// deactivated rep still shows (deactivate, never hide, matches Settings).
export function fetchTeamMembers() {
  return fetchAllRows(() =>
    supabase
      .from('employees')
      .select('id, name, mobile, role, coordinator_id, manager_id, office_location, is_active, created_at', {
        count: 'exact',
      })
      .order('name')
  )
}

// Every active sales exec, for the profile page's ranking (blended
// attainment among peers) and for the "Reassign owner" action's option list.
// coordinator_id is selected so Dashboard can narrow this to one coordinator's
// own team. It has to be filtered client-side rather than in the query: RLS on
// `employees` is open to every active employee (needed for name lookups and the
// "Accompanied by" dropdown), so the database will happily return every rep
// regardless of who is asking.
export function fetchActiveSalesExecs() {
  // Cached: this is called on nearly every screen (Dashboard, all four Today
  // variants, My Team, the exec profile) and indirectly by fetchMyTeamExecs /
  // fetchMyManagedExecs below, so it was one of the most-repeated requests in
  // the app. The roster also changes far less often than anything else here.
  return cachedQuery('employees:active-sales-execs', () =>
    fetchAllRows(() =>
      supabase
        .from('employees')
        .select('id, name, role, coordinator_id, manager_id, office_location, created_at', { count: 'exact' })
        // CARRIES_OWN_LEADS, not the literal 'sales_executive'. A sales manager
        // works their own pipeline and carries their own targets (the owner's
        // ruling, 2026-09-03: managers are ranked among execs and appear mixed
        // in with them, distinguished by a role badge). Filtering on the literal
        // role left them out of every screen that answers "who are our reps" —
        // the owner's heatmap and Day Review table, the attainment ranking, the
        // Set-a-target employee list and All Leads' owner filter — so a manager
        // could log work that no owner-facing report ever showed.
        //
        // fetchMyManagedExecs below still returns executives only — a manager
        // can never carry a manager_id of their own, so that filter can't pick
        // up another manager. fetchMyTeamExecs (coordinator_id) is different:
        // since 2026-09-10 a manager MAY carry a coordinator_id (the owner can
        // place a manager under a coordinator's oversight, same column, same
        // is_my_team_member() rule an exec already used), so a coordinator's
        // roster can now include a manager row alongside their execs — every
        // consumer (TeamTodayPanel, Dashboard's coordinator scoping) already
        // renders a mixed roster correctly via DayReviewCard's role badge.
        .in('role', CARRIES_OWN_LEADS)
        .eq('is_active', true)
        .order('name')
    )
  )
}

// Last ~N activities for one exec across every activity type, newest first
// — powers the Sales Exec Profile's own "Activity log" section (distinct
// from fetchActivityLogForExec in dashboardQueries.js, which is scoped to
// one activity type at a time for the heatmap's per-cell drill-down).
// Capped at 60 days back, same window fetchActivityLogForExec uses.
// logged_by_employee_id is selected (aliased so it doesn't collide with the
// row's own employee_id embed) so the card can show "Logged by {name}
// (Sales Coordinator)" whenever a coordinator entered it on this exec's
// behalf — see migration_coordinator_entry.sql.
export function fetchActivityLogForEmployee(employeeId, limit = 20) {
  const since = new Date()
  since.setDate(since.getDate() - 60)
  return supabase
    .from('activities')
    .select(
      'id, activity_type, notes, work_summary, start_time, end_time, created_at, lead_id, logged_by_employee_id, logged_by:employees!logged_by_employee_id(name, role), leads(parties!party_id(name), sites(nickname, locality, house_no))'
    )
    .eq('employee_id', employeeId)
    .gte('created_at', since.toISOString())
    .order('created_at', { ascending: false })
    .limit(limit)
}

// The meetings this person went ALONG to on a colleague's lead, over the same
// 60-day window as fetchActivityLogForEmployee — for that card's list (the
// counts add their own, see fetchActivityCounts) (see accompaniedQueries.js). Fails soft to
// an empty list, like every caller of that RPC.
export function fetchAccompaniedLogForEmployee(employeeId) {
  const since = new Date()
  since.setDate(since.getDate() - 60)
  return fetchAccompaniedActivities({
    startISO: since.toISOString(),
    endISO: new Date().toISOString(),
    companionId: employeeId,
  })
}

// A sales_coordinator's own assigned team, for the "Who is this for?" picker
// on New Lead / Log Activity (see BottomNav's FAB — a coordinator owns no
// leads or activities of their own, so both forms need an explicit exec to
// act on behalf of). Wraps fetchActiveSalesExecs rather than a fresh query:
// employees SELECT is open to every active employee (needed for name
// lookups elsewhere), so the database can't narrow this server-side — same
// client-side coordinator_id filter Dashboard already applies, centralized
// here so a third call site doesn't reinvent it. See the Sales Coordinator
// section's "isOwner ? … : …" bug note in CLAUDE.md for why this scoping
// belongs at the fetch, not repeated per consumer.
export async function fetchMyTeamExecs(coordinatorId) {
  const { data, error } = await fetchActiveSalesExecs()
  return { data: (data ?? []).filter((e) => e.coordinator_id === coordinatorId), error }
}

// A sales_manager's own reporting execs. Same client-side filter and the same
// reason as fetchMyTeamExecs above — `employees` SELECT is open to every
// active employee (name lookups, the "Accompanied by" dropdown), so the
// database will not narrow this for us and a role check in the query would be
// security theatre. The real boundary is is_my_managed_member() in RLS, which
// scopes the leads/activities this roster is then used to fetch.
//
// Scoped once, here, rather than per consumer: CLAUDE.md's Sales Coordinator
// section records what happened the last time an `isOwner ? all : just-me`
// check was repeated across four screens.
export async function fetchMyManagedExecs(managerId) {
  const { data, error } = await fetchActiveSalesExecs()
  return { data: (data ?? []).filter((e) => e.manager_id === managerId), error }
}

// Only handles the employees-row half of "add an employee" — the Supabase
// Auth user (login credentials) still has to be created manually in the
// Supabase dashboard first, and its UUID pasted in here as authUserId.
// Creating an Auth user from the browser would need either the service_role
// key (must never be exposed client-side) or a server-side Edge Function,
// neither of which this project has — see Settings.jsx for the explanation
// shown to the owner.
export function insertEmployee({ name, mobile, role, authUserId }) {
  const row = { name, mobile: mobile || null, role, auth_user_id: authUserId || null }
  // A new person joins the business on screen. Tostem is the column's default;
  // any other business must be named, or the database refuses the row.
  if (activeBusiness() !== 'tostem') row.businesses = [activeBusiness()]
  return supabase
    .from('employees')
    .insert(row)
    .select(EMPLOYEE_ROW)
    .single()
}

// Promoting an exec MUST clear BOTH reporting lines in the same statement.
// validate_employee_role_assignment() rejects any non-exec that still carries
// a coordinator_id or a manager_id, so `update({ role })` alone fails with
// "Only a sales executive can be assigned to a coordinator/manager" — a
// confusing error for what looks like a plain role change, and doubly so when
// it names a line the owner never touched. Clearing them is correct on its own
// terms too: a manager, coordinator or owner has nobody to report to.
//
// Note this is the one place promoting an exec to sales_manager is handled,
// and it has to clear the manager line as well as the coordinator one — an
// exec being promoted may well have had a manager themselves.
export function updateEmployeeRole(id, role) {
  // coordinator_id is legal on a sales_executive OR a sales_manager row
  // (canHaveCoordinator in roles.js) — preserve it for both instead of only
  // 'sales_executive', so promoting an exec who already reports to a
  // coordinator up to manager doesn't silently drop that link. manager_id
  // stays exec-only regardless of role (a manager cannot also report to
  // another manager), so it's still cleared whenever the new role isn't
  // 'sales_executive'.
  const patch =
    role === 'sales_executive'
      ? { role }
      : role === 'sales_manager'
        ? { role, manager_id: null }
        : { role, coordinator_id: null, manager_id: null }
  return supabase.from('employees').update(patch).eq('id', id).select(EMPLOYEE_ROW).single()
}

// coordinatorId of null unassigns. The database still has the final say on
// whether the target is really a coordinator and whether this employee is
// allowed one — see validate_employee_role_assignment().
export function updateEmployeeCoordinator(id, coordinatorId) {
  return supabase
    .from('employees')
    .update({ coordinator_id: coordinatorId || null })
    .eq('id', id)
    .select(EMPLOYEE_ROW)
    .single()
}

// The second, independent reporting line. managerId of null unassigns.
// Written as its own statement rather than merged with the coordinator one so
// that setting a manager never disturbs an exec's coordinator, or vice versa —
// they are separate authorities and a save on one must not be able to clear
// the other. Same trigger has the final say on both.
export function updateEmployeeManager(id, managerId) {
  return supabase
    .from('employees')
    .update({ manager_id: managerId || null })
    .eq('id', id)
    .select(EMPLOYEE_ROW)
    .single()
}

export function updateEmployeeActive(id, isActive) {
  return supabase.from('employees').update({ is_active: isActive }).eq('id', id).select(EMPLOYEE_ROW).single()
}

// The per-person switch behind All Leads' "Download Excel" (roles.js's
// canExportLeads). Only an owner can write it — employees UPDATE is owner-only
// with no self-update exception, which is exactly why it lives here and not in
// employee_preferences.
export function updateEmployeeCanExportLeads(id, canExport) {
  return supabase.from('employees').update({ can_export_leads: canExport }).eq('id', id).select(EMPLOYEE_ROW).single()
}

// Whether the signed-in employee has been granted Download Excel. Its own tiny
// read rather than a column on AuthContext's account lookup: that lookup runs
// for every user on every app open, and a column that doesn't exist yet fails
// the WHOLE select — so it must never carry a flag only one screen reads. Here
// a missing column or a failed read just resolves to "no button". Resolves a
// plain boolean in `data`, so the remembered copy is as small as it can be.
export async function fetchMyExportGrant(employeeId) {
  const { data, error } = await supabase.from('employees').select('can_export_leads').eq('id', employeeId).maybeSingle()
  if (error) return { data: null, error }
  return { data: data?.can_export_leads === true, error: null }
}

export function updateEmployeeMobile(id, mobile) {
  return supabase.from('employees').update({ mobile: mobile || null }).eq('id', id).select(EMPLOYEE_ROW).single()
}
