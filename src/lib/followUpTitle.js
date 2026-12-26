import { leadDisplayName } from './leadName'

// The title a new reminder gets when the box is left blank (FollowUpForm):
// written from what was tapped, so "Call · Sharma" costs no typing.
const WITH_LEAD = {
  site_visit: (name) => `Site visit: ${name}`,
  call: (name) => `Call ${name}`,
  client_meeting: (name) => `Meet ${name}`,
  architect_meeting: (name) => `Architect meeting: ${name}`,
  rfq_raised: (name) => `Raise RFQ: ${name}`,
  design_sheet: (name) => `Design sheet: ${name}`,
  office_day: (name) => `Office day: ${name}`,
  booking_update: (name) => `Booking update: ${name}`,
}

const WITHOUT_LEAD = {
  site_visit: 'Site visit',
  call: 'Call',
  client_meeting: 'Client meeting',
  architect_meeting: 'Architect meeting',
  rfq_raised: 'Raise RFQ',
  design_sheet: 'Design sheet',
  office_day: 'Office day',
  booking_update: 'Booking update',
}

export function defaultFollowUpTitle(lead, activityType) {
  if (!lead) return WITHOUT_LEAD[activityType] ?? 'Follow up'
  const name = leadDisplayName(lead)
  return WITH_LEAD[activityType]?.(name) ?? `Follow up with ${name}`
}
