import { IconSearch } from './NavIcons'
import { Link } from 'react-router-dom'
import { getInitials } from '../lib/initials'
import { canSearch } from '../lib/roles'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { useSyncState } from '../hooks/useCachedQuery'
import AssignedLeadsCard from './AssignedLeadsCard'
import BdmUpdatesLine from './BdmUpdatesLine'
import RfqUpdatesCard from './RfqUpdatesCard'
import BusinessLabel from './BusinessLabel'

// The greeting bar shared by every role's Today screen (Home.jsx for
// owner/sales_executive, CoordinatorToday.jsx for sales_coordinator) — was
// two byte-identical copies until the Today Briefing redesign touched both
// files heavily enough that keeping them in sync by hand stopped being
// reasonable. This markup itself is unchanged from before the redesign.
function greetingForTime(hour, minute) {
  const minutesSinceMidnight = hour * 60 + minute
  if (minutesSinceMidnight >= 5 * 60 && minutesSinceMidnight < 12 * 60) return 'Good morning'
  if (minutesSinceMidnight >= 12 * 60 && minutesSinceMidnight < 17 * 60) return 'Good afternoon'
  if (minutesSinceMidnight >= 17 * 60 && minutesSinceMidnight < 19 * 60 + 30) return 'Good evening'
  return 'Hello'
}

// The pill: Offline beats everything; otherwise it tracks the screen's
// remembered data (src/lib/queryClient.js). "Updating…" while numbers shown
// from the last visit are being refreshed — the owner's choice over a silent
// swap — and "Not updated" if that refresh failed, so saved numbers are never
// passed off as current.
function pillFor(isOnline, sync) {
  if (!isOnline) return { className: 'vip-sync-pill vip-sync-pill-offline', text: 'Offline' }
  if (sync === 'updating') return { className: 'vip-sync-pill vip-sync-pill-updating', text: 'Updating…' }
  if (sync === 'stale') return { className: 'vip-sync-pill vip-sync-pill-offline', text: 'Not updated' }
  return { className: 'vip-sync-pill', text: 'Synced' }
}

// `hideBdmUpdates` is set only by BdmToday, which mounts BdmUpdatesLine
// itself inside its own "about your leads" card (brand v2, 2026-12). Every
// other screen keeps the one-mount rule below.
function TodayGreetingHeader({ employee, hideBdmUpdates = false }) {
  const isOnline = useOnlineStatus()
  const pill = pillFor(isOnline, useSyncState())
  const now = new Date()
  const greeting = greetingForTime(now.getHours(), now.getMinutes())
  const firstName = employee?.name?.trim().split(/\s+/)[0] ?? ''
  const longDate = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    // A fragment, not a wrapper div: every Today screen renders this straight
    // into its own vertical stack, so an extra box here would change four
    // layouts at once.
    <>
    <div className="vip-today-head">
      <div>
        <h1 className="vip-greeting">
          {greeting}
          {firstName ? `, ${firstName}` : ''}
        </h1>
        <div className="vip-today-date">
          {longDate}
          {/* Phone only: at >=1024px the label sits under the logo. */}
          <BusinessLabel className="vip-biz-onphone" />
        </div>
      </div>
      <div className="vip-today-head-actions">
        <span className={pill.className} role="status" aria-live="polite">
          <span className="vip-sync-dot" />
          {pill.text}
        </span>
        {/* Phone only — Search's way in after it left the phone bar
            (2026-12). Hidden at >=1024px, where the sidebar has it. */}
        {canSearch(employee?.role) && (
          <Link to="/search" className="vip-today-search" aria-label="Search leads, parties, sites" title="Search">
            <IconSearch className="vip-header-search-icon" />
          </Link>
        )}
        <Link to="/profile" className="vip-avatar" aria-label="Profile">
          {getInitials(employee?.name)}
        </Link>
      </div>
    </div>

    {/* AssignedLeadsCard lives HERE, inside the shared greeting bar, rather
        than being mounted separately by Home / OwnerToday / CoordinatorToday /
        ManagerToday. Four call sites is exactly the drift this codebase keeps
        paying for — a fifth Today screen (or a re-ordered existing one) would
        silently ship without the card, and a rep would stop being told they
        had been handed a lead with nothing failing to say so. One mount, on
        the one component all four already render. It returns null when there
        is nothing to show, so no screen pays for it otherwise. */}
    <AssignedLeadsCard />
    {/* Same one-mount rule, for the RFQ desk's sent-back and quote-ready
        alerts to whoever raised the RFQ (RFQ-DESK.md Step 3). */}
    <RfqUpdatesCard />
    {/* Same one-mount rule, for a business development manager's lead
        updates (assigned / won / lost). Renders nothing for any other role. */}
    {!hideBdmUpdates && <BdmUpdatesLine />}
    </>
  )
}

export default TodayGreetingHeader
