import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { assignLeadOwner } from '../lib/leadOwnerHistory'
import LeadStageSection from './LeadStageSection'
import FollowUpForm from './FollowUpForm'
import { errorMessage } from '../lib/errorMessage'

// The three quick actions from the Lead Profile handoff (README.md §6.1 /
// DATA_CONTRACT.md §5).
//
// This whole component mounts under `canQuickAct` (see LeadDetail.jsx),
// which — since the Sales Manager build (2026-09-03) — is wider than
// `canEdit`: the lead's own sales executive, that exec's sales coordinator,
// the owner, AND a sales manager viewing one of their own team's leads (who
// gets this sheet without getting the detail sections below it — a manager
// supervises without overwriting, see LeadDetail.jsx's canEdit/canQuickAct
// split).
//
// **Change stage is available to all four.** It was owner-only between
// 2026-08-10 and 2026-08-13 — deliberately, then deliberately reversed; the
// rep gets it back, but forward-only. `canMoveStageBackward` (owner and
// coordinator only — a manager is held to the same one-way funnel as their
// reps, by the owner's ruling) is passed straight through to
// LeadStageSection, which greys out any chip that would walk the lead to an
// earlier stage. That is a UI convenience, not the boundary: the
// owner_only_stage_change trigger (Schema/migration_lead_edit_rights.sql /
// migration_sales_manager.sql STEP 8) is what actually refuses the write.
//
// **Reassign owner is owner + coordinator + manager** (`canReassign`) —
// moving a lead between people is an oversight action, and a rep
// reassigning their own lead away isn't a thing they should do
// unilaterally. The database bounds each supervisor's half differently:
// coordinator_team_update's WITH CHECK still keeps the new owner inside the
// coordinator's own team. manager_team_update's WITH CHECK is wider — as of
// 2026-09-07 (Schema/migration_manager_reassign_any_employee.sql) a manager
// may hand a lead they can already reach (their own, or their team's) to
// ANY active exec in the company, not just their own team — the owner's own
// direct request, after the dropdown below had always listed every exec
// while the database silently refused anyone outside the team. This widens
// WHO a reachable lead can be given to; it does NOT widen WHICH leads a
// manager can reach in the first place — `activeSalesExecs` below has
// always been the full company roster regardless (see its own prop
// comment in LeadDetail.jsx), so this dropdown needed no change, only the
// database catching up to what it already offered.
//
// All flags arrive as capabilities rather than as a role, on purpose. An
// `isOwner` prop is what previously made this component un-openable for a
// coordinator who had full database rights the entire time — the same
// "not an owner means a rep" shorthand that cost them the desktop nav. A
// bare `role !== 'owner'` check would have made the identical mistake for a
// manager, who is a rep AND a supervisor at once.
//
// Set follow-up mounts the same FollowUpForm Home's "Add reminder" uses,
// with this lead preset (so it never asks "which lead?") and assigned to the
// lead's *owner* rather than whoever is clicking — an owner setting a
// reminder on a rep's lead is reminding the rep, and it's their device the
// push notification should reach. Same rule LeadStageSection's On Hold flow
// already follows for its own createFollowUp call.
const QA_PATHS = {
  flag: 'M4 22V4M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1',
  cal: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  swap: 'M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
}
function QaIcon({ name }) {
  return (
    <svg className="vip-qa-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={QA_PATHS[name]} />
    </svg>
  )
}

function LeadQuickActions({
  lead,
  leadTitle,
  canReassign,
  canMoveStageBackward,
  canDeleteLead,
  pausedAtStage,
  activeSalesExecs,
  activeBdms = [],
  onStageChanged,
  onFollowUpSaved,
  onOwnerReassigned,
  openRequest = null,
  onOpenRequestHandled = null,
}) {
  const { employee } = useAuth()
  const rootRef = useRef(null)
  const navigate = useNavigate()
  const [open, setOpen] = useState(null) // 'stage' | 'followup' | 'owner' | 'delete' | null
  const [followupSaved, setFollowupSaved] = useState(false)

  const [ownerChoice, setOwnerChoice] = useState(lead.owner_employee_id ?? '')
  const [savingOwner, setSavingOwner] = useState(false)
  const [ownerError, setOwnerError] = useState(null)
  const [ownerHistoryWarning, setOwnerHistoryWarning] = useState(null)
  const [ownerSaved, setOwnerSaved] = useState(false)

  // Permanent, no undo — see delete_lead_totally() in
  // Schema/migration_delete_lead_totally.sql for why this has to be an RPC
  // rather than a plain `.from('leads').delete()`: several of this lead's
  // child tables (stage_history, lead_owner_history, loss_reasons) have no
  // DELETE grant for anyone, even the owner, by design. The function's own
  // SECURITY DEFINER bypasses that the same way the notification triggers
  // already bypass RLS to write into `notifications`.
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deletingLead, setDeletingLead] = useState(false)
  const [deleteError, setDeleteError] = useState(null)

  function toggle(key) {
    setOpen((prev) => (prev === key ? null : key))
    setFollowupSaved(false)
  }

  // A panel opened from elsewhere on Lead Detail (brand v2, screen 6): the
  // Follow-ups card's "+ Set follow-up" and People's "Reassign" open the same
  // panel the button here would, and bring it into view. { panel, seq } —
  // seq changes on every request, so asking twice still opens it; the page
  // clears it once handled (onOpenRequestHandled).
  useEffect(() => {
    if (!openRequest?.panel) return
    setOpen(openRequest.panel)
    setFollowupSaved(false)
    rootRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    // Spent: a later remount (a refreshed lead, the sheet opened again from
    // More) mustn't reopen it.
    onOpenRequestHandled?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest?.seq, openRequest?.panel])

  async function handleReassignOwner(newOwnerId) {
    if (newOwnerId === lead.owner_employee_id || savingOwner) return
    setSavingOwner(true)
    setOwnerError(null)
    setOwnerHistoryWarning(null)
    setOwnerSaved(false)
    setOwnerChoice(newOwnerId)

    const oldOwnerId = lead.owner_employee_id
    // The update, the instant push and the history row — see assignLeadOwner
    // for why they run in that order and why a history failure doesn't undo
    // the reassignment. The owner's BDM pool card calls the same function.
    const {
      data: updatedLead,
      error: leadError,
      historyRow,
      historyError,
    } = await assignLeadOwner({
      leadId: lead.id,
      oldOwnerId,
      newOwnerId,
      changedBy: employee?.id ?? null,
      select: '*, employees!owner_employee_id(name)',
    })

    if (leadError) {
      setSavingOwner(false)
      setOwnerError(errorMessage(leadError))
      setOwnerChoice(oldOwnerId ?? '')
      return
    }

    setSavingOwner(false)

    // The reassignment itself already succeeded — a history-logging failure
    // (e.g. lead_owner_history not migrated live yet, see CLAUDE.md) surfaces
    // as a warning rather than rolling back the actual reassignment, same
    // pattern ActivityLog uses for its own lead-side-effect writes.
    if (historyError) {
      setOwnerHistoryWarning(`Owner reassigned, but logging the change failed: ${errorMessage(historyError)}`)
    } else {
      setOwnerSaved(true)
    }

    onOwnerReassigned(updatedLead, historyError ? null : historyRow)
  }

  async function handleDeleteLead() {
    setDeletingLead(true)
    setDeleteError(null)
    const { error } = await supabase.rpc('delete_lead_totally', { target_lead_id: lead.id })
    setDeletingLead(false)
    if (error) {
      setDeleteError(errorMessage(error))
      return
    }
    navigate('/dashboard?tab=leads')
  }

  return (
    <div className="vip-stack-s" ref={rootRef}>
      <div className="vip-btn-row" style={{ flexWrap: 'wrap' }}>
        <button
          type="button"
          className={open === 'stage' ? 'vip-btn vip-btn-dark vip-btn-sm' : 'vip-btn vip-btn-secondary vip-btn-sm'}
          style={{ width: 'auto', flex: '0 0 auto' }}
          onClick={() => toggle('stage')}
        >
          <QaIcon name="flag" />
          Change stage
        </button>
        <button
          type="button"
          className={open === 'followup' ? 'vip-btn vip-btn-dark vip-btn-sm' : 'vip-btn vip-btn-secondary vip-btn-sm'}
          style={{ width: 'auto', flex: '0 0 auto' }}
          onClick={() => toggle('followup')}
        >
          <QaIcon name="cal" />
          Set follow-up
        </button>
        {canReassign && (
          <button
            type="button"
            className={open === 'owner' ? 'vip-btn vip-btn-dark vip-btn-sm vip-qa-owner' : 'vip-btn vip-btn-secondary vip-btn-sm vip-qa-owner'}
            style={{ width: 'auto', flex: '0 0 auto' }}
            onClick={() => toggle('owner')}
          >
            <QaIcon name="swap" />
            Reassign owner
          </button>
        )}
        {canDeleteLead && (
          <button
            type="button"
            className={open === 'delete' ? 'vip-btn vip-btn-dark vip-btn-sm' : 'vip-btn vip-btn-secondary vip-btn-sm'}
            style={{ width: 'auto', flex: '0 0 auto' }}
            onClick={() => toggle('delete')}
          >
            <QaIcon name="trash" />
            Delete lead
          </button>
        )}
      </div>

      {open === 'stage' && (
        <LeadStageSection
          lead={lead}
          leadTitle={leadTitle}
          canMoveStageBackward={canMoveStageBackward}
          pausedAtStage={pausedAtStage}
          onStageChanged={onStageChanged}
        />
      )}

      {open === 'followup' && (
        <FollowUpForm
          lead={lead}
          assignedTo={lead.owner_employee_id ?? employee?.id}
          createdBy={employee?.id}
          onSaved={(row) => {
            setFollowupSaved(true)
            setOpen(null)
            onFollowUpSaved(row)
          }}
          onCancel={() => setOpen(null)}
        />
      )}

      {open === 'owner' && (
        <div className="vip-action-panel">
          <span className="vip-action-panel-title">Reassign owner</span>
          <div className="vip-action-panel-opts" role="group" aria-label="Choose new owner">
            {activeSalesExecs.map((e) => (
              <button
                key={e.id}
                type="button"
                className={ownerChoice === e.id ? 'vip-action-opt vip-active' : 'vip-action-opt'}
                disabled={savingOwner}
                onClick={() => handleReassignOwner(e.id)}
              >
                {e.name}
              </button>
            ))}
            {activeBdms.map((b) => (
              <button
                key={`bdm-${b.id}`}
                type="button"
                className={ownerChoice === b.id ? 'vip-action-opt vip-active' : 'vip-action-opt'}
                disabled={savingOwner}
                onClick={() => handleReassignOwner(b.id)}
              >
                {b.name} <span className="vip-role-tag">BDM</span>
              </button>
            ))}
          </div>
          <button type="button" className="vip-action-close" onClick={() => setOpen(null)}>
            Close
          </button>
        </div>
      )}

      {open === 'delete' && (
        <div className="vip-action-panel">
          <span className="vip-action-panel-title">Delete this lead</span>
          <p className="vip-form-note">
            Permanent — there's no undo. Removes the lead and everything on it: activities, stage history,
            ownership history, loss reason, follow-ups and remarks. The linked site goes too, if no other lead
            still uses it.
          </p>
          {deleteError && (
            <p className="vip-error" role="alert">
              {deleteError}
            </p>
          )}
          {confirmingDelete ? (
            <div className="vip-btn-row" style={{ alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: 'var(--vip-body)', flex: 1 }}>Delete {leadTitle} permanently?</span>
              <button
                type="button"
                className="vip-btn vip-btn-danger vip-btn-sm"
                style={{ width: 'auto', flex: '0 0 auto' }}
                onClick={handleDeleteLead}
                disabled={deletingLead}
              >
                {deletingLead ? 'Deleting…' : 'Confirm'}
              </button>
              <button
                type="button"
                className="vip-btn vip-btn-secondary vip-btn-sm"
                style={{ width: 'auto', flex: '0 0 auto' }}
                onClick={() => setConfirmingDelete(false)}
                disabled={deletingLead}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="vip-btn-row">
              <button
                type="button"
                className="vip-btn vip-btn-danger vip-btn-sm"
                style={{ width: 'auto', flex: '0 0 auto' }}
                onClick={() => setConfirmingDelete(true)}
              >
                Delete lead
              </button>
              <button type="button" className="vip-action-close" onClick={() => setOpen(null)}>
                Close
              </button>
            </div>
          )}
        </div>
      )}

      {/* FollowUpForm surfaces its own save error inline, so there's no
          followupError to mirror here — only the confirmation, which has to
          outlive the panel since onSaved closes it. */}
      {followupSaved && open !== 'followup' && <p className="vip-success" role="status" aria-live="polite">Reminder set.</p>}
      {ownerError && <p className="vip-error" role="alert">{ownerError}</p>}
      {ownerHistoryWarning && <p className="vip-error" role="alert">{ownerHistoryWarning}</p>}
      {ownerSaved && !ownerError && open === 'owner' && <p className="vip-success" role="status" aria-live="polite">Owner reassigned.</p>}
    </div>
  )
}

export default LeadQuickActions
