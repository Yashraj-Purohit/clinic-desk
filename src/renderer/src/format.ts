export { formatRupees } from '@shared/money'

const IST = 'Asia/Kolkata'

/** "21 Dec 2026" */
export function formatDate(iso: string | null): string {
  if (!iso) return '—'
  const d = iso.length === 10 ? new Date(`${iso}T00:00:00+05:30`) : new Date(iso)
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST })
}

/** "21 Dec 2026, 10:30 am" */
export function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: IST })
}

export const GENDER_LABEL = { female: 'Female', male: 'Male', other: 'Other' } as const

export const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  booked: { label: 'Booked', color: 'blue' },
  checked_in: { label: 'Checked in', color: 'yellow' },
  completed: { label: 'Completed', color: 'emerald' },
  cancelled: { label: 'Cancelled', color: 'gray' },
  no_show: { label: 'No show', color: 'red' }
}

/** "10:30 am" in IST. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: IST })
}

/** "Tuesday, 22 December 2026" for an IST calendar date. */
export function longDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: IST })
}

/** "10:30" (24-hour) → "10:30 am". */
export function slotLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
