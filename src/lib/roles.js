import { CONFIG } from './businessConfig'
// Canonical employee-role list, kept in sync with the employees.role CHECK
// constraint (Schema/migration_sales_coordinator.sql STEP 1). Same pattern as
// activityTypes.js / leadStageOptions.js / lossReasonOptions.js: one place
// that owns the values and their human labels, so a screen can't drift into
// its own private copy.
//
// This module exists because adding the third role found the same label table
// hand-rolled in four separate files — Profile.jsx, MyTeam.jsx,
// AddEmployeeForm.jsx and ManageEmployeesSection.jsx — two of which offered
// only owner/sales_executive and would have silently kept a coordinator
// invisible or unselectable.

export const ROLES = {
  OWNER: 'owner',
  SALES_EXECUTIVE: 'sales_executive',
  SALES_COORDINATOR: 'sales_coordinator',
  SALES_MANAGER: 'sales_manager',
  // The architect-relationship role — see BDM.md (repo root). Brings leads in
  // from architects and pushes them to the owner's pool; works few leads
  // personally, so deliberately NOT in CARRIES_OWN_LEADS below.
  BDM: 'business_development_manager',
  // The two back-office roles that sit after a sales exec's RFQ — see
  // RFQ-DESK.md (repo root). The Production Executive checks an RFQ against
  // Lixil's technical limits; the Estimation Executive raises it with Lixil
  // and records the quote. Neither owns leads, so neither is in
  // CARRIES_OWN_LEADS. Their queues aren't built yet (RFQ-DESK.md Steps 4–5):
  // until they are, both get a "being set up" Today, Search, a read-only Lead
  // Detail and Profile, nothing else (isRfqDeskRole).
  PRODUCTION_EXECUTIVE: 'production_executive',
  ESTIMATION_EXECUTIVE: 'estimation_executive',
  // Post-sales (POST-SALES.md, repo root): told when a deal is won, records
  // the booking amount (token). Owns no leads and opens no lead page (P14) —
  // she reads order details only, through accountant_orders(). Until her
  // screens are built she gets a "being set up" Today and Profile, nothing
  // else.
  ACCOUNTANT: 'accountant',
  // The operations coordinator (owner, 2026-12-25). Created empty on purpose:
  // login, Today (a "being set up" card) and Profile, nothing else. It owns no
  // leads, reports to nobody and has no capability below until the owner says
  // what the role does.
  OPS_COORDINATOR: 'ops_coordinator',
  // The head of operations (owner, 2026-12-25). Also created empty: login,
  // Today (a "being set up" card) and Profile, nothing else.
  OPS_HEAD: 'ops_head',
}

// Order is deliberate: it's the order these appear in every dropdown, running
// from the most common assignment to the least. Sales Manager sits next to
// Sales Executive rather than next to Sales Coordinator because that's what
// it is — a rep who also supervises. See CARRIES_OWN_LEADS below.
export const ROLE_OPTIONS = [
  { value: ROLES.SALES_EXECUTIVE, label: 'Sales Executive' },
  { value: ROLES.SALES_MANAGER, label: 'Sales Manager' },
  { value: ROLES.SALES_COORDINATOR, label: 'Sales Coordinator' },
  { value: ROLES.BDM, label: 'Business Development Manager' },
  { value: ROLES.PRODUCTION_EXECUTIVE, label: 'Production Executive' },
  { value: ROLES.ESTIMATION_EXECUTIVE, label: 'Estimation Executive' },
  { value: ROLES.ACCOUNTANT, label: 'Accountant' },
  { value: ROLES.OPS_COORDINATOR, label: 'Ops Coordinator' },
  { value: ROLES.OPS_HEAD, label: 'Ops Head' },
  { value: ROLES.OWNER, label: 'Owner' },
]

// The roles that personally own leads, log their own activities and carry
// personal targets. This is the distinction that actually matters in the UI —
// NOT `role === 'sales_executive'`, and NOT `role !== 'owner'`.
//
// That second shorthand ("anyone who isn't an owner is a rep") is the exact
// bug shape that cost a coordinator their desktop nav and their own dashboard
// scoping — see CLAUDE.md's Sales Coordinator section. A manager breaks the
// first shorthand the same way: they are a rep, and every screen that tested
// for the literal 'sales_executive' would leave them without the rep half of
// their job.
export const CARRIES_OWN_LEADS = [ROLES.SALES_EXECUTIVE, ROLES.SALES_MANAGER]

export function carriesOwnLeads(role) {
  return CARRIES_OWN_LEADS.includes(role)
}

export const ROLE_LABELS = ROLE_OPTIONS.reduce((acc, opt) => {
  acc[opt.value] = opt.label
  return acc
}, {})

// Falls back to the raw stored value rather than rendering nothing, matching
// how stageLabel() handles an unrecognized current_stage.
export function roleLabel(role) {
  return ROLE_LABELS[role] ?? role ?? '—'
}

// ---- Capabilities ----
//
// ONE function per capability, read by every surface that offers it — the
// mobile FAB and the desktop sidebar, a route's allowedRoles and the link that
// leads to it. The bug this exists to prevent shipped once: BottomNav computed
// "can create a lead" twice, the two copies drifted, and a coordinator had no
// New Lead anywhere on desktop (CLAUDE.md, "every change is a role ×
// breakpoint matrix"). Every list here is explicit: a role nobody has thought
// about yet gets nothing, rather than being treated as a rep by default.

export function isBdm(role) {
  return role === ROLES.BDM
}

// Either of the two RFQ-desk roles (RFQ-DESK.md).
export function isRfqDeskRole(role) {
  return role === ROLES.PRODUCTION_EXECUTIVE || role === ROLES.ESTIMATION_EXECUTIVE
}

// The sales screens. They used to be open to EVERY role, which was only true
// while every role was a sales role. The Dashboard stays sales-only by design:
// it would list every exec at zero to the RFQ desk. Lead Detail opened to the
// desk at RFQ-DESK.md Step 2 and is read-only for them (LeadDetail.jsx). Their
// RLS (desk_select → desk_lead_ids()) reaches only the leads IN THEIR OWN
// PROCESS (owner's ruling, 2026-10-06 — migration_rfq_desk_in_process.sql):
// the Production Executive, RFQs waiting at the technical check; the
// Estimation Executive, RFQs waiting for estimation or with Lixil plus open
// leads whose latest desk RFQ is a quote. Search was taken away from them the
// same day — every lead they may open is already listed on their Today.
//   canSeeSalesDashboard — /dashboard: Reports, All Leads, Follow-ups (one
//                          route), and every nav link into it
//   canSearch            — /search and its nav tab
//   canOpenLeads         — /leads/:id
const SALES_ROLES = [ROLES.OWNER, ROLES.SALES_EXECUTIVE, ROLES.SALES_COORDINATOR, ROLES.SALES_MANAGER, ROLES.BDM]
const RFQ_DESK_ROLES = [ROLES.PRODUCTION_EXECUTIVE, ROLES.ESTIMATION_EXECUTIVE]

export function canSeeSalesDashboard(role) {
  return SALES_ROLES.includes(role)
}

export function canSearch(role) {
  return SALES_ROLES.includes(role)
}

export function canOpenLeads(role) {
  return SALES_ROLES.includes(role) || RFQ_DESK_ROLES.includes(role)
}

// The RFQ desk's actions (RFQ-DESK.md §3 "The loop"). Each mirrors the role
// test inside its SQL action function (Schema/migration_rfq_desk.sql STEP 8),
// which is the real boundary — these only decide which controls are offered.
// The owner is in every one: they cover either queue when someone is on leave.
//   canReviewRfqs   — Approve / Send back at the technical check
//                     (rfq_approve, rfq_send_back from with_technical)
//   canEstimateRfqs — Send back / Raised with Lixil / Quote received / Price
//                     revision (rfq_send_back from with_estimation,
//                     rfq_raise_with_lixil, rfq_record_quote,
//                     rfq_start_price_revision)
//   canSeeRfqDesk   — the owner's RFQ Desk screen (Step 7) and its nav link
export function canReviewRfqs(role) {
  if (!CONFIG.rfqDesk) return false
  return role === ROLES.PRODUCTION_EXECUTIVE || role === ROLES.OWNER
}

export function canEstimateRfqs(role) {
  if (!CONFIG.rfqDesk) return false
  return role === ROLES.ESTIMATION_EXECUTIVE || role === ROLES.OWNER
}

export function canSeeRfqDesk(role) {
  return CONFIG.rfqDesk && role === ROLES.OWNER
}

// /my-rfqs — a rep's own RFQs: where each one is, what came back, and the
// history. The two roles that carry their own leads (owner's choice,
// 2026-12-23); the owner has the RFQ Desk. ONE flag: the route, the sidebar
// link and the Dashboard's phone tile read it.
export function canSeeMyRfqs(role) {
  return CONFIG.rfqDesk && carriesOwnLeads(role)
}

// Post-sales Step 1 (POST-SALES.md §4). Each mirrors the role test inside its
// SQL function (Schema/migration_post_sales.sql STEP 6–8), which is the real
// boundary — these only decide which controls a screen offers. Tostem only:
// Seaform has no post-sales flow (CONFIG.postSales).
//   canRecordBooking   — record an order's token (order_record_booking):
//                        the accountant, and an owner covering for her
//   canUndoBooking     — undo a "received" (order_undo_booking): owners only
//                        (P13, reshaped 2026-12-23: the booking step is a yes)
export function isAccountant(role) {
  return role === ROLES.ACCOUNTANT
}

export function canRecordBooking(role) {
  return CONFIG.postSales === true && (role === ROLES.ACCOUNTANT || role === ROLES.OWNER)
}

export function canUndoBooking(role) {
  return CONFIG.postSales === true && role === ROLES.OWNER
}

// Post-sales Step 2 (POST-SALES.md §6): the Won orders page — tick the two
// documents and set up the first site visit. Owners and sales coordinators;
// WHICH orders a coordinator handles (their team's, or a BDM's deals for the
// named coordinator, P9) is order_handler_ok()'s call, in
// Schema/migration_post_sales_step2.sql.
export function canHandleOrders(role) {
  return CONFIG.postSales === true && (role === ROLES.OWNER || role === ROLES.SALES_COORDINATOR)
}

// The one Orders screen (POST-SALES.md section 7, P28): every role that has a
// deal to follow or a job in it. Each sees its own scope — decided by
// orders_board() in the database, not here. The Production Executive has no job
// after a win yet, so no link until a stage gives him one.
export function canSeeOrdersBoard(role) {
  return (
    CONFIG.postSales === true &&
    [
      ROLES.OWNER,
      ROLES.ACCOUNTANT,
      ROLES.SALES_COORDINATOR,
      ROLES.SALES_MANAGER,
      ROLES.SALES_EXECUTIVE,
      ROLES.BDM,
      ROLES.ESTIMATION_EXECUTIVE,
    ].includes(role)
  )
}

// The production docket (owner, 2026-12-24; Schema/migration_production_docket.sql).
//   canSeeDocketQueue — the Production Executive's own "Docket required" screen
//                       (the waiting list) — hers alone, not the owner's
//   canMakeDocket     — make or correct a docket: mirrors order_make_docket() /
//                       order_correct_docket() (production + owner); the owner
//                       does it from the Orders screen's Production tab
export function canSeeDocketQueue(role) {
  return CONFIG.postSales === true && role === ROLES.PRODUCTION_EXECUTIVE
}

export function canMakeDocket(role) {
  return CONFIG.postSales === true && (role === ROLES.PRODUCTION_EXECUTIVE || role === ROLES.OWNER)
}

export function canCreateLead(role) {
  return [ROLES.SALES_EXECUTIVE, ROLES.OWNER, ROLES.SALES_COORDINATOR, ROLES.SALES_MANAGER, ROLES.BDM].includes(role)
}

// What the create action is called, wherever it's offered (sidebar link, FAB
// sheet, header button). A BDM's "+ New" makes a lead OR an architect (BDM.md
// §3 Screens); everyone else's makes a lead. One function so the three
// surfaces can't name the same screen three different ways.
export function createActionLabel(role) {
  return isBdm(role) ? 'New' : 'New Lead'
}

// Owner-excluded deliberately: owners don't log field activity (CLAUDE.md's
// ActivityLog section). A BDM logs their own architect meetings.
export function canLogActivity(role) {
  return [ROLES.SALES_EXECUTIVE, ROLES.SALES_COORDINATOR, ROLES.SALES_MANAGER, ROLES.BDM].includes(role)
}

// Log Activity's "Who is this for?" picker — the one role that logs work in
// someone else's name. A manager logs only their own work.
export function logsActivityOnBehalf(role) {
  return role === ROLES.SALES_COORDINATOR
}

// A manager's own work can be recorded against a TEAM member's lead (owner's
// ruling, 2026-10-07): they step in on a visit or meeting when a rep needs
// help. It is still the manager's activity — employee_id is theirs, it counts
// toward their numbers — so this is NOT entry on behalf. ONE flag: Lead
// Detail's "Log activity" link and Log Activity's lead picker both read it.
export function logsActivityOnTeamLeads(role) {
  return role === ROLES.SALES_MANAGER
}

// Who reads a manager's activity on a lead that is not theirs: the lead's own
// exec, and that exec's coordinator. RLS on `activities` hides it from both (an
// exec reads only their own rows, a coordinator only their team's), so it comes
// through manager_activity_on_team_leads() instead — shown on the lead's
// timeline and counted as a touch, never counted toward their own numbers.
// The manager and the owner already read these rows through ordinary RLS.
export function seesManagerActivityOnLeads(role) {
  return role === ROLES.SALES_EXECUTIVE || role === ROLES.SALES_COORDINATOR
}

// /team — the owner's whole roster, or a manager's own reports.
export function canSeeTeamDirectory(role) {
  return role === ROLES.OWNER || role === ROLES.SALES_MANAGER
}

// /team-report — the Team Report (2026-10-12): the numbers of the people who
// work for the viewer, by week / month / quarter / year, on screen and as an
// Excel download. The three supervising roles, each over their own people
// (TeamReport.jsx scopes the roster; RLS scopes the rows): the owner everyone,
// a coordinator their team, a manager themselves plus their reports. ONE flag:
// the route, the sidebar link and the Dashboard's phone tile all read it.
export function canSeeTeamReport(role) {
  return role === ROLES.OWNER || role === ROLES.SALES_COORDINATOR || role === ROLES.SALES_MANAGER
}

// /employees/:id (the Sales Exec Profile). Everyone but a BDM: the page is
// exec-shaped (targets, rank, site visits), none of which applies to them —
// the owner's ruling, 2026-09-15. EmployeeProfile itself still decides whose
// page each allowed role may open.
export function canOpenEmployeeProfiles(role) {
  return [ROLES.OWNER, ROLES.SALES_EXECUTIVE, ROLES.SALES_COORDINATOR, ROLES.SALES_MANAGER].includes(role)
}

// /architects — "My Architects", the BDM's own portfolio (BDM.md §7). The
// owner's company-wide view of architects is the separate Architect Network
// (Step 6), so this stays BDM-only.
export function canSeeMyArchitects(role) {
  return role === ROLES.BDM
}

// /network — Architect Network (BDM.md Step 6): every BDM's numbers and
// targets, the company-wide architect directory, and moving an architect
// between portfolios. Owner only; its mobile path is a tile on the owner's
// Dashboard, which reads this same function.
export function canSeeArchitectNetwork(role) {
  return CONFIG.architectNetwork && role === ROLES.OWNER
}

// The Follow-ups page's per-person table also lists every active BDM — owner
// only, for the same reason /network is: the owner's RLS is the only one that
// can read a BDM's reminders (nobody reports to a BDM, so no coordinator or
// manager reaches them). A coordinator's table with a BDM row would say "no
// reminders" about work they simply cannot see.
export function canSeeBdmFollowUps(role) {
  return role === ROLES.OWNER
}

// All Leads' "Download Excel". The file carries every client's and architect's
// phone number, and once it is downloaded the CRM can't take it back — so the
// owner has it by role and anyone else only when the owner has switched it on
// for that one person (employees.can_export_leads, set in Profile -> Manage
// employees; first granted to Aanchal Tripathi, 2026-10-05). No ROLE gets it
// by role alone: `granted` is that per-person switch, passed in by
// useCanExportLeads(). The same flag drives the button at both widths — the
// earlier desktop-only rule was lifted in the same ruling.
export function canExportLeads(role, granted = false) {
  return role === ROLES.OWNER || granted === true
}

// All Leads' "BDM" filter — which business development manager brought a lead
// in. Every sales role except the BDM: the BdmChip already shows on their rows,
// so the filter matches what they can see. A BDM's own My Leads is nothing but
// their tagged leads, so a filter there would only ever answer "all of them".
// ONE flag, read by the desktop filter bar and the mobile panel alike (they
// render the same field), and by the card to ignore a stale saved pick.
export function canFilterLeadsByBdm(role) {
  return [ROLES.OWNER, ROLES.SALES_EXECUTIVE, ROLES.SALES_COORDINATOR, ROLES.SALES_MANAGER].includes(role)
}

// Typing a lead's quote value by hand. The RFQ desk records it per product from
// Lixil's quote (owner's ruling, 2026-10-06), so for most roles it is read-only;
// on 2026-10-09 the owner reopened it for the owner and sales managers — a
// manager on their own leads AND their team's (enforce_manager_lock permits the
// column; migration_manager_quote_value.sql). Once the desk has recorded a Lixil
// quote, only the owner may replace its figure (canOverrideDeskQuote).
// ONE flag per capability: Sales progress (owner, a manager's own lead) and the
// manager's quote card on a team lead both read these through quoteControl().
export function canSetQuoteValue(role) {
  // Seaform has no estimation desk, so whoever works the lead records its
  // quote (owner's ruling, 2026-12-16). RLS decides which leads that is.
  if (!CONFIG.rfqDesk) return SALES_ROLES.includes(role)
  return role === ROLES.OWNER || role === ROLES.SALES_MANAGER
}

export function canOverrideDeskQuote(role) {
  return role === ROLES.OWNER
}

// Moving a lead to RFQ Raised (or past it) by hand while the RFQ desk is live
// — owner only (owner's ruling, 2026-10-31), for corrections such as a lead
// whose RFQ went out before the desk existed. Everyone else's lead gets there
// through an approved RFQ. Read by LeadStageSection's chips; the database copy
// is enforce_owner_only_stage_change() (migration_rfq_desk_stage_gate.sql).
export function canSkipRfqDesk(role) {
  return role === ROLES.OWNER
}

// Lead Detail's "Reassign owner" list offers the active business development
// managers beside the execs — owner only (2026-10-24). A coordinator's policy
// keeps the new owner inside their own team and a manager's hands leads to
// execs, so for them a BDM option would be one the database refuses. The BDM
// then owns the lead like a rep (own-data policies key on the id, not the
// role); a BDM can never do this to themselves (bdm_leads_before_write).
export function canReassignToBdm(role) {
  return role === ROLES.OWNER
}

// /architects/:id — every role (owner's ruling at Step 4: architects are
// visible company-wide, so the page is too; each role sees only the leads and
// meetings its own RLS returns). Listed explicitly, like every list here.
export function canOpenArchitectProfiles(role) {
  return [ROLES.OWNER, ROLES.SALES_EXECUTIVE, ROLES.SALES_COORDINATOR, ROLES.SALES_MANAGER, ROLES.BDM].includes(role)
}

// A route's allowedRoles, derived from the same capability function the nav
// link reads — so the link and the route can't disagree about who gets in.
export function rolesWith(capability) {
  return ROLE_OPTIONS.map((o) => o.value).filter(capability)
}

// A sales_executive OR a sales_manager may carry a coordinator_id —
// enforced by the validate_employee_role_assignment() trigger, mirrored here
// so the UI doesn't offer a control whose save is guaranteed to fail.
// Widened 2026-09-10 (the owner's request) to let a coordinator also
// supervise a manager, not just execs — the two roles were already
// independent peers in the hierarchy by default; this is a per-employee,
// opt-in admin choice, not a structural change to how managers work.
// coordinator_id being the SAME column, and is_my_team_member() never
// filtering by the target's role, is what makes this "just like sales
// exec": every coordinator_team_* RLS policy (leads/activities/targets/
// follow_ups/stage_history/site_contacts/parties/sites) and every UI
// consumer of fetchMyTeamExecs() (TeamTodayPanel, Dashboard's coordinator
// scoping) picks up an assigned manager automatically, with no separate
// code path. See Schema/migration_coordinator_can_manage_manager.sql.
export function canHaveCoordinator(role) {
  return role === ROLES.SALES_EXECUTIVE || role === ROLES.SALES_MANAGER
}

// Same rule, second reporting line: only a sales_executive may carry a
// manager_id (migration_sales_manager.sql STEP 3). Deliberately its own
// function rather than an alias of canHaveCoordinator — the two lines are
// independent, and an exec may have either, both, or neither. If one rule
// ever changes, the other shouldn't silently follow it.
export function canHaveManager(role) {
  return role === ROLES.SALES_EXECUTIVE
}
