import { useEffect, useState } from 'react'
import { useHeaderOverride } from '../contexts/HeaderContext'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import LeadQuickCapture from './LeadQuickCapture'
import NewArchitectForm from '../components/NewArchitectForm'

const KINDS = [
  { value: 'lead', label: 'Lead' },
  { value: 'architect', label: 'Architect' },
]

// A business development manager's "+ New" (BDM.md §3 Screens) — one screen,
// a Lead / Architect toggle on top. BDM only: every other role's /leads/new is
// the plain New Lead form, unchanged (NewRoute.jsx picks).
//
// Both forms stay MOUNTED and the toggle only hides one ([hidden]). Switching
// to Architect to add the architect a lead came through, then back, must not
// wipe the half-filled lead — both forms keep their state in component state,
// so unmounting would. Each form's own sticky Save footer sits inside its
// hidden wrapper, so only the visible one shows.
//
// Drawn in the canvas as screen 8 ("New lead · phone 2"): the page title "New",
// then the two-way switch, then the form's own cards (LeadQuickCapture takes
// `embedded` so it doesn't draw its "New lead" title a second time).
function BdmNew() {
  useBrandV2Page()
  const [kind, setKind] = useState('lead')
  const { setOverride } = useHeaderOverride()

  useEffect(() => {
    setOverride({ title: 'New', sub: 'Required fields are marked *' })
    return () => setOverride(null)
  }, [setOverride])

  return (
    <div className="vip-nl">
      <div className="vip-nl-titleblock">
        <h1 className="vip-nl-title">New</h1>
      </div>
      <div className="vip-nl-seg" role="tablist" aria-label="What are you adding?">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            role="tab"
            id={`vip-new-tab-${k.value}`}
            aria-selected={kind === k.value}
            aria-controls={`vip-new-panel-${k.value}`}
            className={kind === k.value ? 'vip-nl-seg-btn vip-nl-seg-on' : 'vip-nl-seg-btn'}
            onClick={() => setKind(k.value)}
          >
            {k.label}
          </button>
        ))}
      </div>

      <div id="vip-new-panel-lead" role="tabpanel" aria-labelledby="vip-new-tab-lead" hidden={kind !== 'lead'}>
        <LeadQuickCapture embedded />
      </div>
      <div
        id="vip-new-panel-architect"
        role="tabpanel"
        aria-labelledby="vip-new-tab-architect"
        hidden={kind !== 'architect'}
      >
        <NewArchitectForm />
      </div>
    </div>
  )
}

export default BdmNew
