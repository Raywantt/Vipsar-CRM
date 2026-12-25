import { useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { activeBusiness, businessesOf, setChoosing, BUSINESS_LABELS } from '../lib/business'

// The coloured "Tostem" / "Seaform" tag, shown only to people who work in both
// businesses. A plain label everywhere; on Today they can tap it to change.
function BusinessLabel({ className = '' }) {
  const { employee } = useAuth()
  const { pathname } = useLocation()
  if (!employee || businessesOf(employee).length < 2) return null

  const business = activeBusiness()
  const classes = `vip-biz-label vip-biz-${business} ${className}`.trim()

  if (pathname !== '/') return <span className={classes}>{BUSINESS_LABELS[business]}</span>

  return (
    <button type="button" className={classes} onClick={() => setChoosing(true)} aria-label={`${BUSINESS_LABELS[business]}, change business`}>
      {BUSINESS_LABELS[business]} ▾
    </button>
  )
}

export default BusinessLabel
