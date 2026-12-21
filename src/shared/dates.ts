/**
 * The clinic works in India Standard Time (UTC+5:30, no daylight saving).
 * Timestamps are stored in UTC (ISO strings); a "day" for reports is the IST calendar day.
 */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000

function istShifted(date: Date): Date {
  return new Date(date.getTime() + IST_OFFSET_MS)
}

/** The IST calendar date of an instant, as "YYYY-MM-DD". */
export function istDate(date: Date): string {
  return istShifted(date).toISOString().slice(0, 10)
}

/** Indian financial year (April–March) of an instant, e.g. "2026-27". */
export function financialYear(date: Date): string {
  const shifted = istShifted(date)
  const year = shifted.getUTCFullYear()
  const startYear = shifted.getUTCMonth() >= 3 ? year : year - 1
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`
}

function assertIsoDate(isoDate: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate) || Number.isNaN(Date.parse(`${isoDate}T00:00:00Z`))) {
    throw new Error(`Expected a date like 2026-12-21, got "${isoDate}"`)
  }
}

/** UTC bounds of an IST calendar day: [start, end). Use for "all visits on this date" queries. */
export function istDayBoundsUtc(isoDate: string): { start: string; end: string } {
  assertIsoDate(isoDate)
  const startMs = Date.parse(`${isoDate}T00:00:00Z`) - IST_OFFSET_MS
  return {
    start: new Date(startMs).toISOString(),
    end: new Date(startMs + 24 * 60 * 60 * 1000).toISOString()
  }
}

/** Age in whole years on a given date. */
export function ageOn(dobIsoDate: string, onIsoDate: string): number {
  assertIsoDate(dobIsoDate)
  assertIsoDate(onIsoDate)
  const [by, bm, bd] = dobIsoDate.split('-').map(Number)
  const [oy, om, od] = onIsoDate.split('-').map(Number)
  let age = oy - by
  if (om < bm || (om === bm && od < bd)) age -= 1
  return age
}

/** The UTC instant of an IST wall-clock time: ("2026-12-22", "10:30") → "2026-12-22T05:00:00.000Z". */
export function istToUtc(isoDate: string, time: string): string {
  assertIsoDate(isoDate)
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error(`Expected a time like 10:30, got "${time}"`)
  return new Date(Date.parse(`${isoDate}T${time}:00Z`) - IST_OFFSET_MS).toISOString()
}

/** IST wall-clock time of an instant, "HH:MM". */
export function istTime(date: Date): string {
  return istShifted(date).toISOString().slice(11, 16)
}

/** Adds whole days to an IST calendar date. */
export function addDays(isoDate: string, days: number): string {
  assertIsoDate(isoDate)
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
}
