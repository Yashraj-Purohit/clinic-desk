import type { Database } from '../db/open'
import { AppError } from '@shared/errors'
import type { SessionUser } from '@shared/auth'
import { ageOn, istDate } from '@shared/dates'
import { formatPatientCode } from '@shared/numbering'
import {
  isIndianMobile,
  isSyntheticMobile,
  normalizeMobile,
  normalizeName,
  type DuplicateCandidate,
  type Gender,
  type PatientDetail,
  type PatientInput,
  type PatientSummary,
  type PatientVisit
} from '@shared/patients'
import { audit, getSetting } from './audit'
import { bool, int, obj, oneOf, optionalText, text } from './validate'

const GENDERS = ['female', 'male', 'other'] as const

interface PatientRow {
  id: number
  patient_code: string
  full_name: string
  gender: Gender
  dob: string | null
  age_at_registration: number | null
  mobile: string
  mobile_norm: string
  email: string | null
  registered_at: string
}

interface CleanPatient {
  fullName: string
  nameNorm: string
  gender: Gender
  dob: string | null
  age: number | null
  mobile: string
  mobileNorm: string
  email: string | null
  whatsappConsent: boolean
}

/** Age today: from the date of birth, or the age given at registration plus the years since. */
export function currentAge(row: Pick<PatientRow, 'dob' | 'age_at_registration' | 'registered_at'>, today: string): number | null {
  if (row.dob) return ageOn(row.dob, today)
  if (row.age_at_registration === null) return null
  return row.age_at_registration + Math.max(0, ageOn(istDate(new Date(row.registered_at)), today))
}

function cleanInput(db: Database, input: unknown, today: string): CleanPatient {
  const i = obj(input, 'patient details')
  const fullName = text(i.fullName, 'Name', { max: 100 })
  const nameNorm = normalizeName(fullName)
  if (!nameNorm) throw new AppError('INVALID', 'Enter the patient’s name, not only a title')
  const gender = oneOf(i.gender, 'Gender', GENDERS)

  let dob: string | null = null
  let age: number | null = null
  if (i.dob !== null && i.dob !== undefined && i.dob !== '') {
    dob = text(i.dob, 'Date of birth', { max: 10 })
    const parsed = new Date(`${dob}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dob) {
      throw new AppError('INVALID', 'Date of birth is not a real date')
    }
    if (dob > today) throw new AppError('INVALID', 'Date of birth can’t be in the future')
    if (ageOn(dob, today) > 130) throw new AppError('INVALID', 'Check the date of birth: that’s over 130 years ago')
  } else if (i.age !== null && i.age !== undefined && i.age !== '') {
    age = int(i.age, 'Age', 0, 130)
  } else {
    throw new AppError('INVALID', 'Enter a date of birth, or the age if the date isn’t known')
  }

  const mobile = text(i.mobile, 'Mobile number', { max: 20 })
  const mobileNorm = normalizeMobile(mobile)
  if (!mobileNorm) throw new AppError('INVALID', 'Mobile number must have 10 digits')
  const synthetic = getSetting(db, 'synthetic_data') === 'true'
  if (!isIndianMobile(mobileNorm) && !(synthetic && isSyntheticMobile(mobileNorm))) {
    throw new AppError('INVALID', 'Mobile number should start with 6, 7, 8 or 9')
  }

  const email = optionalText(i.email, 'Email', 120)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError('INVALID', 'Check the email address')

  return {
    fullName,
    nameNorm,
    gender,
    dob,
    age,
    mobile: `${mobileNorm.slice(0, 5)} ${mobileNorm.slice(5)}`,
    mobileNorm,
    email,
    whatsappConsent: bool(i.whatsappConsent ?? false, 'WhatsApp consent')
  }
}

/**
 * Possible duplicates: anyone with the same mobile (families often share one, so this is a
 * question, not an error), or the same name with a matching date of birth or age.
 */
export function findDuplicates(db: Database, p: Pick<CleanPatient, 'nameNorm' | 'mobileNorm' | 'dob' | 'age'>, today: string, excludeId = 0): DuplicateCandidate[] {
  const rows = db
    .prepare(
      `SELECT * FROM patients
        WHERE merged_into_id IS NULL AND id <> ? AND (mobile_norm = ? OR name_norm = ?)
        ORDER BY id LIMIT 20`
    )
    .all(excludeId, p.mobileNorm, p.nameNorm) as PatientRow[]

  return rows.map((r) => {
    const reasons: string[] = []
    const age = currentAge(r, today)
    if (r.mobile_norm === p.mobileNorm) reasons.push('Same mobile number')
    if (normalizeName(r.full_name) === p.nameNorm) {
      reasons.push('Same name')
      if (p.dob && r.dob === p.dob) reasons.push('Same date of birth')
      const newAge = p.dob ? ageOn(p.dob, today) : p.age
      if (!(p.dob && r.dob) && newAge !== null && age !== null && Math.abs(newAge - age) <= 1) reasons.push('Same age')
    }
    return { id: r.id, patientCode: r.patient_code, fullName: r.full_name, mobile: r.mobile, age, reasons }
  })
}

function setWhatsappConsent(db: Database, patientId: number, consent: boolean, userId: number, at: string): boolean {
  const active = db
    .prepare("SELECT id FROM patient_consents WHERE patient_id = ? AND channel = 'whatsapp' AND withdrawn_at IS NULL")
    .all(patientId) as Array<{ id: number }>
  if (consent && active.length === 0) {
    db.prepare("INSERT INTO patient_consents (patient_id, channel, granted_at, method, captured_by) VALUES (?, 'whatsapp', ?, 'verbal', ?)").run(
      patientId,
      at,
      userId
    )
    return true
  }
  if (!consent && active.length > 0) {
    db.prepare("UPDATE patient_consents SET withdrawn_at = ? WHERE patient_id = ? AND channel = 'whatsapp' AND withdrawn_at IS NULL").run(
      at,
      patientId
    )
    return true
  }
  return false
}

/**
 * Registers a patient. If anyone looks like a duplicate, nothing is saved and the candidates
 * come back (code DUPLICATE) so the desk can open the existing record or confirm a new one.
 */
export function createPatient(db: Database, user: SessionUser, input: unknown, opts: { confirmedNotDuplicate?: boolean; now?: Date } = {}): PatientDetail {
  const now = opts.now ?? new Date()
  const today = istDate(now)
  const p = cleanInput(db, input, today)
  const prefix = getSetting(db, 'patient_prefix') ?? 'DC'

  const id = db.transaction(() => {
    if (!opts.confirmedNotDuplicate) {
      const candidates = findDuplicates(db, p, today)
      if (candidates.length) throw new AppError('DUPLICATE', 'This patient may already be registered', candidates)
    }
    // Patients are never deleted, so the next id is also the next number in sequence.
    const nextId = (db.prepare('SELECT coalesce(max(id), 0) + 1 AS n FROM patients').get() as { n: number }).n
    const code = formatPatientCode(prefix, nextId)
    db.prepare(
      `INSERT INTO patients (id, patient_code, full_name, name_norm, dob, age_at_registration, gender, mobile, mobile_norm, email, registered_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(nextId, code, p.fullName, p.nameNorm, p.dob, p.age, p.gender, p.mobile, p.mobileNorm, p.email, now.toISOString(), user.id)
    if (p.whatsappConsent) setWhatsappConsent(db, nextId, true, user.id, now.toISOString())
    audit(db, {
      userId: user.id,
      action: 'patient.create',
      entity: 'patient',
      entityId: nextId,
      after: { code, ...p, nameNorm: undefined, mobileNorm: undefined },
      reason: opts.confirmedNotDuplicate ? 'Registered despite possible duplicate' : null
    })
    return nextId
  })()
  return getPatient(db, id, now)
}

export function updatePatient(db: Database, user: SessionUser, id: number, input: unknown, now = new Date()): PatientDetail {
  const today = istDate(now)
  const p = cleanInput(db, input, today)
  db.transaction(() => {
    const before = db.prepare('SELECT * FROM patients WHERE id = ? AND merged_into_id IS NULL').get(id) as PatientRow | undefined
    if (!before) throw new AppError('NOT_FOUND', 'Patient not found')
    // Age is stored as "age at registration"; turn the age typed today back into that.
    const yearsSinceRegistration = Math.max(0, ageOn(istDate(new Date(before.registered_at)), today))
    const ageAtRegistration = p.dob ? null : Math.max(0, (p.age as number) - yearsSinceRegistration)
    db.prepare(
      `UPDATE patients SET full_name = ?, name_norm = ?, dob = ?, age_at_registration = ?, gender = ?, mobile = ?, mobile_norm = ?, email = ?
       WHERE id = ?`
    ).run(p.fullName, p.nameNorm, p.dob, ageAtRegistration, p.gender, p.mobile, p.mobileNorm, p.email, id)
    const consentChanged = setWhatsappConsent(db, id, p.whatsappConsent, user.id, now.toISOString())
    const after = db.prepare('SELECT * FROM patients WHERE id = ?').get(id) as PatientRow
    const changed = (Object.keys(after) as Array<keyof PatientRow>).filter((k) => after[k] !== before[k])
    if (changed.length || consentChanged) {
      audit(db, {
        userId: user.id,
        action: 'patient.update',
        entity: 'patient',
        entityId: id,
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: { ...Object.fromEntries(changed.map((k) => [k, after[k]])), ...(consentChanged ? { whatsappConsent: p.whatsappConsent } : {}) }
      })
    }
  })()
  return getPatient(db, id, now)
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/**
 * One search box for everything: a name (any part, any order), a mobile number (4+ digits),
 * or a patient ID ("DC-000123", "123"). Empty: the most recently seen patients.
 */
export function searchPatients(db: Database, query: unknown, now = new Date()): PatientSummary[] {
  const q = typeof query === 'string' ? query.normalize('NFKC').trim().slice(0, 100) : ''
  const today = istDate(now)
  const lastVisit = `(SELECT max(a.starts_at) FROM appointments a WHERE a.patient_id = p.id AND a.status IN ('checked_in', 'completed'))`
  let where = 'p.merged_into_id IS NULL'
  const params: unknown[] = []
  let order = `coalesce(${lastVisit}, p.registered_at) DESC`

  const digits = q.replace(/[\s+()-]/g, '')
  const codeMatch = /^[A-Za-z]{1,4}[-/ ]?0*(\d{1,9})$/.exec(q)
  if (codeMatch) {
    where += ` AND CAST(substr(p.patient_code, instr(p.patient_code, '-') + 1) AS INTEGER) = ?`
    params.push(Number(codeMatch[1]))
  } else if (/^\d{1,3}$/.test(digits)) {
    // Too short to be part of a mobile number: a patient number.
    where += ` AND CAST(substr(p.patient_code, instr(p.patient_code, '-') + 1) AS INTEGER) = ?`
    params.push(Number(digits))
  } else if (/^\d+$/.test(digits)) {
    const mobileDigits = digits.length > 10 ? (normalizeMobile(digits) ?? digits) : digits
    where += ` AND (p.mobile_norm LIKE ? ESCAPE '\\' OR CAST(substr(p.patient_code, instr(p.patient_code, '-') + 1) AS INTEGER) = ?)`
    params.push(`%${escapeLike(mobileDigits)}%`, Number(digits.slice(0, 9)))
    order = `(CAST(substr(p.patient_code, instr(p.patient_code, '-') + 1) AS INTEGER) = ${Number(digits.slice(0, 9))}) DESC, ${order}`
  } else if (q) {
    const tokens = normalizeName(q).split(' ').filter(Boolean).slice(0, 5)
    if (tokens.length === 0) return []
    for (const t of tokens) {
      where += ` AND (' ' || p.name_norm) LIKE ? ESCAPE '\\'`
      params.push(`% ${escapeLike(t)}%`)
    }
  }

  const rows = db
    .prepare(`SELECT p.*, ${lastVisit} AS last_visit FROM patients p WHERE ${where} ORDER BY ${order} LIMIT 50`)
    .all(...params) as Array<PatientRow & { last_visit: string | null }>
  return rows.map((r) => ({
    id: r.id,
    patientCode: r.patient_code,
    fullName: r.full_name,
    gender: r.gender,
    age: currentAge(r, today),
    mobile: r.mobile,
    lastVisit: r.last_visit
  }))
}

export function getPatient(db: Database, id: number, now = new Date()): PatientDetail {
  const r = db.prepare('SELECT * FROM patients WHERE id = ?').get(id) as (PatientRow & { merged_into_id: number | null }) | undefined
  if (!r) throw new AppError('NOT_FOUND', 'Patient not found')
  const today = istDate(now)
  const consent = db
    .prepare("SELECT 1 FROM patient_consents WHERE patient_id = ? AND channel = 'whatsapp' AND withdrawn_at IS NULL")
    .get(id)
  const visits = db
    .prepare(
      `SELECT a.id, a.ref_no, a.starts_at, a.status,
              coalesce(group_concat(i.name_snapshot, ', '), '') AS services,
              coalesce(sum(i.total_paise), 0) AS total
         FROM appointments a LEFT JOIN appointment_items i ON i.appointment_id = a.id
        WHERE a.patient_id = ?
        GROUP BY a.id ORDER BY a.starts_at DESC LIMIT 200`
    )
    .all(id) as Array<{ id: number; ref_no: string; starts_at: string; status: string; services: string; total: number }>
  const visitList: PatientVisit[] = visits.map((v) => ({
    id: v.id,
    refNo: v.ref_no,
    startsAt: v.starts_at,
    status: v.status,
    services: v.services,
    totalPaise: v.total
  }))
  return {
    id: r.id,
    patientCode: r.patient_code,
    fullName: r.full_name,
    gender: r.gender,
    age: currentAge(r, today),
    mobile: r.mobile,
    lastVisit: visitList.find((v) => v.status === 'completed' || v.status === 'checked_in')?.startsAt ?? null,
    dob: r.dob,
    ageAtRegistration: r.age_at_registration,
    registeredAt: r.registered_at,
    email: r.email,
    whatsappConsent: Boolean(consent),
    visits: visitList
  }
}

export type { PatientInput }
