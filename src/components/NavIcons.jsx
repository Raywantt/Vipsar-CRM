// Hand-authored line icons for BottomNav — not a library dependency (no
// lucide/feather import), just plain inline SVG, matching this project's
// "no icon library" convention while still giving each nav destination a
// glyph (see CLAUDE.md's Design system section).
function baseProps(className) {
  return {
    className,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }
}

export function IconHome({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <path d="M3 9.5 10 3l7 6.5" />
      <path d="M5 8.5v8a1 1 0 0 0 1 1h3v-4.5h2V17.5h3a1 1 0 0 0 1-1v-8" />
    </svg>
  )
}

export function IconPlus({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <circle cx="10" cy="10" r="7.2" />
      <path d="M10 6.5v7M6.5 10h7" />
    </svg>
  )
}

export function IconActivity({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <path d="M7.5 3.5V3a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v.5" />
      <rect x="4.5" y="3.5" width="11" height="14" rx="1.5" />
      <path d="M7 8h6M7 11h6M7 14h3.5" />
    </svg>
  )
}

export function IconGrid({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <rect x="3.5" y="3.5" width="6" height="6" rx="1.2" />
      <rect x="10.5" y="3.5" width="6" height="6" rx="1.2" />
      <rect x="3.5" y="10.5" width="6" height="6" rx="1.2" />
      <rect x="10.5" y="10.5" width="6" height="6" rx="1.2" />
    </svg>
  )
}

export function IconSearch({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <circle cx="8.5" cy="8.5" r="5.5" />
      <path d="M16.5 16.5l-3.8-3.8" />
    </svg>
  )
}

export function IconList({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <path d="M7.5 6h9M7.5 10h9M7.5 14h9" />
      <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="14" r="1" fill="currentColor" stroke="none" />
    </svg>
  )
}

// Three-person roster glyph for My Team — deliberately distinct from a
// plain two-person icon so it doesn't read as some other contacts/list
// destination in the sidebar.
export function IconTeam({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <circle cx="10" cy="6.2" r="2.6" />
      <path d="M5.3 15.5c.7-2.7 2.4-4.2 4.7-4.2s4 1.5 4.7 4.2" />
      <circle cx="3.6" cy="8.3" r="1.7" />
      <path d="M1.3 14.8c.5-1.7 1.5-2.7 2.5-2.9" />
      <circle cx="16.4" cy="8.3" r="1.7" />
      <path d="M18.7 14.8c-.5-1.7-1.5-2.7-2.5-2.9" />
    </svg>
  )
}

// Follow-ups (Dashboard's ?tab=followups sidebar link). A bell rather than a
// clock or calendar: those already read as "date" elsewhere in this app, and a
// reminder is something that goes off at you, not a date you look up.
export function IconBell({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d="M18 8a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7" />
      <path d="M10.3 20a2 2 0 0 0 3.4 0" />
    </svg>
  )
}

// RFQ Desk (owner only) — a clipboard with a tick: an RFQ being checked.
export function IconRfqDesk({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <rect x="4.5" y="3.5" width="11" height="14" rx="1.6" />
      <path d="M7.5 3.5V2.6h5v.9" />
      <path d="m7.4 10.6 1.9 1.9 3.4-3.6" />
    </svg>
  )
}

// Orders (owner — the accountant's screen, POST-SALES.md) — a receipt with a
// rupee line: a booking amount being recorded.
export function IconOrders({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <path d="M5 2.5h10v15l-2-1.3-1.7 1.3-1.3-1.3-1.3 1.3L7 16.2 5 17.5Z" />
      <path d="M7.8 6.5h4.4M7.8 9h4.4M9.4 6.5c1.6 0 1.6 2.5 0 2.5H7.8l3.2 3.4" />
    </svg>
  )
}

// Won orders (coordinator, owner — post-sales Step 2): a clipboard with a tick,
// the documents collected before the first site visit.
export function IconWonOrders({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <path d="M7 3.5H5.5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-12a1 1 0 0 0-1-1H13" />
      <path d="M7.5 2.5h5v2.5h-5Z" />
      <path d="m7.3 11 1.9 1.9 3.6-3.8" />
    </svg>
  )
}

// Booked orders (Estimation Executive, owner) — a box with a tick: an order
// confirmed by its booking amount.
export function IconBooked({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <path d="M3.5 6.5 10 3l6.5 3.5v7L10 17l-6.5-3.5Z" />
      <path d="M3.5 6.5 10 10l6.5-3.5M10 10v7" />
    </svg>
  )
}

// Team Report (owner, coordinator, manager) — a sheet with a small bar chart
// on it: figures you take away, distinct from the Dashboard's grid of tiles.
export function IconReport({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <path d="M5.5 2.5h6.5l3 3v11a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1Z" />
      <path d="M11.5 2.5v3.5h3.5" />
      <path d="M7.5 15v-3M10 15v-5.5M12.5 15v-2" />
    </svg>
  )
}

// My Architects (BDM only) — a drafting compass: an architect's tool, and
// nothing else in the sidebar reads like it.
export function IconArchitect({ className = 'vip-nav-icon', ...rest }) {
  return (
    <svg {...baseProps(className)} {...rest}>
      <circle cx="10" cy="4.2" r="1.6" />
      <path d="M9.2 5.7 4.5 17M10.8 5.7 15.5 17" />
      <path d="M6.2 12.8c2.4 1 5.2 1 7.6 0" />
    </svg>
  )
}
