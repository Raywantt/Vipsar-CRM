import { formatTimeRange } from './format'

// What an Office Day entry says beyond its notes: the hours (From/Till) and
// the answer to "What did you do?" (`work_summary`). Log Activity asks all
// three and writes them to their own columns, so a screen that prints only
// `notes` loses two of them — which every activity list did until 2026-12-04.
//
// One reader for every surface that lists activities (the day sheet, the
// Activities logged popup, the activity-log popup, the Sales Exec Profile).
// A query feeding one of them must select `work_summary, start_time,
// end_time`, or this quietly returns nothing. Both fields are null for any
// other type (the insert guards them to Office Day) and for an Office Day
// logged before the field existed.
export function officeDayDetail(row) {
  return {
    hours: formatTimeRange(row?.start_time, row?.end_time),
    whatTheyDid: row?.work_summary?.trim() || null,
  }
}
