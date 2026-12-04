import { useMemo } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { fetchMyTeamExecs } from '../lib/employeeQueries'
import TeamTodayPanel from '../components/TeamTodayPanel'
import TodayGreetingHeader from '../components/TodayGreetingHeader'
import { errorMessage } from '../lib/errorMessage'

// The sales coordinator's Today screen.
//
// Its body moved into TeamTodayPanel (2026-09-03) when the sales manager
// arrived needing the same screen with a different roster and a wider set of
// red flags. Nothing about what a coordinator sees changed in that move: the
// panel's defaults ARE this screen's old behaviour — the same two attention
// buckets ('stale', 'followups_overdue'), in the same order, with the same
// copy. What is left here is the only part that was ever coordinator-specific:
// which execs make up "my team".
//
// The two-bucket default is the Phase 4 spec's own scope, not an oversight —
// this is an oversight view of a whole team, not one rep's actionable list.
// A manager passes all five explicitly.
function CoordinatorToday() {
  const { employee } = useAuth()

  // Brand v2 (2026-12): the coordinator's Today restyled together with the
  // manager's "My team" tab, since both are TeamTodayPanel (owner's choice).
  useBrandV2Page()

  // Remembered on the device (instant open — src/lib/queryClient.js).
  const rosterQuery = useCachedQuery(['today', 'my-team-execs', employee?.id], () => fetchMyTeamExecs(employee.id), {
    enabled: Boolean(employee?.id),
  })
  const employees = rosterQuery.result?.data ?? []
  const employeesLoaded = rosterQuery.result !== undefined
  const loadError = useMemo(
    () => (rosterQuery.result?.error ? errorMessage(rosterQuery.result.error) : null),
    [rosterQuery.result]
  )

  return (
    <div className="vip-wide vip-pad-fab-overhang vip-t2 vip-o2">
      <TodayGreetingHeader employee={employee} />

      {!employeesLoaded ? (
        <p className="vip-empty">Loading your team…</p>
      ) : loadError ? (
        <p className="vip-error" role="alert">{loadError}</p>
      ) : employees.length === 0 ? (
        <div className="vip-card">
          <h2 className="vip-card-title">No one is assigned to you yet</h2>
          <p className="vip-form-note" style={{ marginTop: 0 }}>
            Ask the owner to set up your team in Profile → Manage employees, then check back here.
          </p>
        </div>
      ) : (
        <TeamTodayPanel employee={employee} execs={employees} />
      )}
    </div>
  )
}

export default CoordinatorToday
