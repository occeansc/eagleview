// Earnings dates are US-market calendar dates ("2026-12-21"). Every comparison here is on those
// strings in New York time, so the viewer's device zone can never move a report to another day.

const NY = 'America/New_York'

/** Today's calendar date in New York ("2026-12-21"): earnings dates are US-market dates. */
export function newYorkToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: NY, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

// Date-only values are read at UTC noon and formatted in UTC, so no device zone can move the day.
const asDate = (iso: string) => new Date(`${iso}T12:00:00Z`)

function addDays(iso: string, n: number): string {
  const d = asDate(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function formatDateHeader(iso: string, today: string): string {
  if (iso === today) return 'Today'
  if (iso === addDays(today, 1)) return 'Tomorrow'
  return asDate(iso).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
}

export function formatDateSub(iso: string): string {
  return asDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

