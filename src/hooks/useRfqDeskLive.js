import { useCachedQuery } from './useCachedQuery'
import { fetchRfqDeskSettings } from '../lib/rfqQueries'
import { isDeskLive } from '../lib/rfqDesk'

// Is the RFQ desk on (rfq_desk_settings.live_from)? One small remembered read,
// shared by every screen that asks. Until the answer arrives — or if it can't
// be read — this says LIVE: the desk has been on since 2026-10-06, and the
// stage gate it drives is enforced by the database either way, so guessing
// "off" would only offer chips the database then refuses.
export function useRfqDeskLive() {
  const query = useCachedQuery(['rfq', 'desk-settings'], fetchRfqDeskSettings)
  const settings = query.result && !query.result.error ? query.result.data : null
  return settings ? isDeskLive(settings) : true
}
