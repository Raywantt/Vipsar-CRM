import { useLayoutEffect } from 'react'

// Brand v2 rollout (2026-12): screens move to the new palette, Figtree and
// shapes one at a time. A redesigned screen calls this; while it is mounted
// the <html> element carries `vip-v2`, and section 30 of vipsar-theme.css
// redefines the --vip-* tokens under that class. On <html> rather than the
// screen's own wrapper so the page background, drill-down panels and sheets
// (portalled outside the wrapper) all pick it up too. Removed on unmount, so
// a screen not yet redesigned never inherits it. A layout effect so the
// first painted frame is already in the right palette.
//
// Once every screen is redesigned, fold section 30's tokens into :root and
// delete this hook.
export function useBrandV2Page(enabled = true) {
  useLayoutEffect(() => {
    if (!enabled) return undefined
    const root = document.documentElement
    root.classList.add('vip-v2')
    return () => root.classList.remove('vip-v2')
  }, [enabled])
}
