import { shippingLabel } from '../lib/docket'
import { orderStamp } from '../lib/orders'

export function Fact({ k, v }) {
  if (v == null || v === '') return null
  return (
    <div className="vip-la-fact">
      <span className="vip-la-fact-k">{k}</span>
      <span className="vip-la-fact-v">{v}</span>
    </div>
  )
}

// What a made production docket says (order.docket from orders_board()).
function DocketFacts({ docket }) {
  if (!docket) return null
  return (
    <div className="vip-la-facts">
      <Fact k="Shipping" v={shippingLabel(docket.shipping_type)} />
      <Fact k="Colours" v={(docket.colours ?? []).join(', ')} />
      <Fact k="Total windows" v={String(docket.total_windows)} />
      <Fact k="MS used" v={docket.ms_used ? 'Yes' : 'No'} />
      <Fact k="Submerge windows" v={String(docket.submerge_windows)} />
      <Fact k="Made" v={docket.made_at ? [docket.maker?.name, orderStamp(docket.made_at)].filter(Boolean).join(' · ') : null} />
      <Fact
        k="Corrected"
        v={docket.corrected_at ? [docket.corrector?.name, orderStamp(docket.corrected_at)].filter(Boolean).join(' · ') : null}
      />
    </div>
  )
}

export default DocketFacts
