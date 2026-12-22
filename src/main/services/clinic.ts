import type { Database } from '../db/open'
import type { SessionUser } from '@shared/auth'
import type { ClinicProfile, ClinicSettings } from '@shared/billing'
import { AppError } from '@shared/errors'
import { audit, getSetting, setSetting } from './audit'
import { int, obj, optionalText, text } from './validate'

interface DoctorRow {
  id: number
  full_name: string
  qualifications: string | null
  registration_no: string | null
  phone: string | null
}

function doctorRow(db: Database, doctorId?: number): DoctorRow | undefined {
  return doctorId === undefined
    ? (db.prepare('SELECT * FROM doctors WHERE active = 1 ORDER BY id LIMIT 1').get() as DoctorRow | undefined)
    : (db.prepare('SELECT * FROM doctors WHERE id = ?').get(doctorId) as DoctorRow | undefined)
}

export function clinicProfile(db: Database, doctorId?: number): ClinicProfile {
  const d = doctorRow(db, doctorId)
  return {
    clinicName: getSetting(db, 'clinic_name') ?? '',
    addressLines: (getSetting(db, 'clinic_address') ?? '').split('\n').filter(Boolean),
    gstin: getSetting(db, 'gstin') || null,
    doctorName: d?.full_name ?? '',
    qualifications: d?.qualifications ?? null,
    registrationNo: d?.registration_no ?? null,
    doctorPhone: d?.phone ?? null
  }
}

export function getClinicSettings(db: Database): ClinicSettings {
  return {
    ...clinicProfile(db),
    logo: getSetting(db, 'clinic_logo') || null,
    firstInvoiceNo: Number(getSetting(db, 'first_invoice_no') ?? 1),
    numberingStarted: db.prepare('SELECT 1 FROM invoices LIMIT 1').get() !== undefined
  }
}

/** shortcut: edits the clinic's one doctor; add a doctors list when a second one joins. */
export function saveClinicSettings(db: Database, user: SessionUser, input: unknown): ClinicSettings {
  const i = obj(input, 'clinic details')
  const clinicName = text(i.clinicName, 'Clinic name', { max: 80 })
  if (!Array.isArray(i.addressLines)) throw new AppError('INVALID', 'Address is required')
  const addressLines = i.addressLines.map((l) => text(l, 'Address', { max: 80, required: false })).filter(Boolean)
  if (addressLines.length === 0) throw new AppError('INVALID', 'Address is required')
  if (addressLines.length > 5) throw new AppError('INVALID', 'The address can have at most 5 lines')
  const gstin = optionalText(i.gstin, 'GSTIN', 20)?.toUpperCase() ?? null
  if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(gstin)) throw new AppError('INVALID', 'Check the GSTIN: it should have 15 characters, like 36ABCDE1234F1Z5')
  const doctorName = text(i.doctorName, 'Doctor’s name', { max: 80 })
  const qualifications = optionalText(i.qualifications, 'Qualifications', 80)
  const registrationNo = optionalText(i.registrationNo, 'Registration number', 40)
  const phone = optionalText(i.doctorPhone, 'Phone', 20)
  const logo = i.logo === null || i.logo === undefined || i.logo === '' ? '' : i.logo
  if (typeof logo !== 'string' || (logo && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo))) {
    throw new AppError('INVALID', 'The logo must be a PNG or JPG picture')
  }
  if (logo.length > 1_400_000) throw new AppError('INVALID', 'The logo is too large. Use a picture under 1 MB.')
  const firstInvoiceNo = int(i.firstInvoiceNo, 'First invoice number', 1, 99_999_999)

  db.transaction(() => {
    const before = getClinicSettings(db)
    if (before.numberingStarted && firstInvoiceNo !== before.firstInvoiceNo) {
      throw new AppError('CONFLICT', 'Invoice numbers have already started, so the first number can’t change')
    }
    setSetting(db, 'clinic_name', clinicName)
    setSetting(db, 'clinic_address', addressLines.join('\n'))
    setSetting(db, 'gstin', gstin ?? '')
    setSetting(db, 'clinic_logo', logo)
    setSetting(db, 'first_invoice_no', String(firstInvoiceNo))
    const doctor = doctorRow(db)
    if (doctor) {
      db.prepare('UPDATE doctors SET full_name = ?, qualifications = ?, registration_no = ?, phone = ? WHERE id = ?').run(doctorName, qualifications, registrationNo, phone, doctor.id)
    } else {
      db.prepare('INSERT INTO doctors (full_name, qualifications, registration_no, phone) VALUES (?, ?, ?, ?)').run(doctorName, qualifications, registrationNo, phone)
    }
    const { logo: oldLogo, ...old } = before
    const { logo: newLogo, ...now } = getClinicSettings(db)
    audit(db, { userId: user.id, action: 'settings.clinic', entity: 'settings', before: old, after: { ...now, logoChanged: oldLogo !== newLogo } })
  })()
  return getClinicSettings(db)
}
