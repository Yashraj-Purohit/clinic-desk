/** Helpers for matching patients: used for search and duplicate warnings. */

const TITLES = /^(dr|mr|mrs|ms|miss|master|baby|smt|shri|sri|kumari)\.?(\s+|$)/

/** "  Mrs. Priya  SHARMA " → "priya sharma". */
export function normalizeName(name: string): string {
  let n = name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[.,'’`-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  while (n && TITLES.test(n)) n = n.replace(TITLES, '')
  return n
}

/**
 * "+91 98480 12345", "098480-12345" and "9848012345" → "9848012345".
 * Returns null unless exactly 10 digits remain.
 */
export function normalizeMobile(input: string): string | null {
  let digits = input.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  return /^\d{10}$/.test(digits) ? digits : null
}

/** Indian mobile numbers currently start with 6–9. */
export function isIndianMobile(normalized: string): boolean {
  return /^[6-9]\d{9}$/.test(normalized)
}

/**
 * Synthetic test numbers start with 5, a range not issued to Indian mobiles today
 * (assumption to recheck), so a test message can never reach a real person.
 */
export function isSyntheticMobile(normalized: string): boolean {
  return /^5\d{9}$/.test(normalized)
}

export type Gender = 'female' | 'male' | 'other'

/** What the registration and edit forms send. Give a date of birth, or an age if it isn't known. */
export interface PatientInput {
  fullName: string
  gender: Gender
  dob: string | null
  age: number | null
  mobile: string
  /** Optional; printed on invoices. */
  email?: string | null
  whatsappConsent: boolean
}

export interface DuplicateCandidate {
  id: number
  patientCode: string
  fullName: string
  mobile: string
  age: number | null
  reasons: string[]
}

export interface PatientSummary {
  id: number
  patientCode: string
  fullName: string
  gender: Gender
  age: number | null
  mobile: string
  lastVisit: string | null
}

export interface PatientVisit {
  id: number
  refNo: string
  startsAt: string
  status: string
  services: string
  totalPaise: number
}

export interface PatientDetail extends PatientSummary {
  dob: string | null
  ageAtRegistration: number | null
  registeredAt: string
  email: string | null
  whatsappConsent: boolean
  visits: PatientVisit[]
}
