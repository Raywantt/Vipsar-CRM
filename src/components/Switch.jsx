// Brand v2, screen 11 — the on/off switch the Profile boards draw (Notifications,
// Test accounts, "Can download leads as Excel"). A real checkbox underneath, so
// the keyboard, a screen reader and `disabled` all behave as the checkbox it
// replaces did; only the look changes (see section 43 of vipsar-theme.css).
function Switch({ checked, disabled, onChange, label }) {
  return (
    <label className="vip-sw">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={onChange} aria-label={label} />
      <span className="vip-sw-track" aria-hidden="true" />
    </label>
  )
}

export default Switch
