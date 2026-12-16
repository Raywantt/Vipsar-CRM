import { useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { activeBusiness, businessesOf, setChoosing, BUSINESS_LABELS } from '../lib/business'

// The coloured "Tostem" / "Seaform" tag. A plain label everywhere and for
// everyone; on Today, someone who works in both can tap it to change.
function BusinessLabel({ className = '' }) {
  const { employee } = useAuth()
  const { pathname } = useLocation()
  if (!employee) return null

  const business = activeBusiness()
  const classes = `vip-biz-label vip-biz-${business} ${className}`.trim()
  const canSwitch = pathname === '/' && businessesOf(employee).length > 1

  if (!canSwitch) return <span className={classes}>{BUSINESS_LABELS[business]}</span>

  return (
    <button type="button" className={classes} onClick={() => setChoosing(true)} aria-label={`${BUSINESS_LABELS[business]}, change business`}>
      {BUSINESS_LABELS[business]} ▾
    </button>
  )
}

export default BusinessLabel
