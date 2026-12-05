import { useEffect, useState } from 'react'
import { createRemark, fetchRemarksForLead } from '../lib/leadRemarksQueries'
import { errorMessage } from '../lib/errorMessage'

// A lead's remarks, read once per lead and shared by Lead Detail's desktop
// Remarks card and the phone's merged Activity feed (brand v2, screen 6), so
// a remark added in one shows in the other without a second read.
// leadId null = don't read (the RFQ desk: RLS can't reach remarks, so an
// empty list would claim none exist).
export function useLeadRemarks(leadId, employeeId) {
  const [remarks, setRemarks] = useState(null)

  useEffect(() => {
    if (leadId == null) {
      setRemarks([])
      return undefined
    }
    let active = true
    setRemarks(null)
    fetchRemarksForLead(leadId).then(({ data }) => {
      if (active) setRemarks(data ?? [])
    })
    return () => {
      active = false
    }
  }, [leadId])

  // Resolves to an error message, or null once saved.
  async function addRemark(body) {
    const text = body.trim()
    if (!text) return null
    const { data, error } = await createRemark({ leadId, employeeId, body: text })
    if (error) return errorMessage(error)
    setRemarks((prev) => [data, ...(prev ?? [])])
    return null
  }

  return { remarks, addRemark }
}
