/**
 * Fills the development database with SYNTHETIC data: invented Indian names, numbers that start
 * with 5 (not issued to Indian mobiles), sample prices. Never point this at clinic data.
 *
 *   npm run seed            # recreate dev-data/clinic-dev.db
 *   npm run seed -- --days=20
 *   npm run seed -- --file=dev-data/sample.db --future=45   # for the test copy
 */
import { existsSync, rmSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { Faker, en_IN, en } from '@faker-js/faker'
import { openDatabase } from '../src/main/db/open'
import { migrate } from '../src/main/db/migrate'
import { DEV_DB_KEY, DEV_DB_RELATIVE_PATH } from '../src/main/dev'
import { issueInvoice } from '../src/main/services/billing'
import type { SessionUser } from '../src/shared/auth'
import { hashSecret } from '../src/main/auth/password'
import { computeLine } from '../src/shared/gst'
import { istDate } from '../src/shared/dates'
import { formatAppointmentRef, formatPatientCode } from '../src/shared/numbering'
import { normalizeName } from '../src/shared/patients'

const faker = new Faker({ locale: [en_IN, en] })
faker.seed(2026)

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')))
const PAST_DAYS = Number(args.days ?? 45)
const FUTURE_DAYS = Number(args.future ?? 10)
const PATIENTS = Number(args.patients ?? 400)

const file = resolve(args.file ?? DEV_DB_RELATIVE_PATH)
if (!file.startsWith(resolve('dev-data') + sep)) throw new Error('Refusing to seed anything outside dev-data/')
for (const suffix of ['', '-wal', '-shm']) if (existsSync(file + suffix)) rmSync(file + suffix)

const db = openDatabase(file, DEV_DB_KEY)
migrate(db)

const IST = 330 * 60 * 1000
/** A UTC instant for an IST wall-clock time on the day `dayOffset` from today. */
function istInstant(dayOffset: number, hour: number, minute: number): Date {
  const today = istDate(new Date())
  const midnightIstUtc = Date.parse(`${today}T00:00:00Z`) - IST
  return new Date(midnightIstUtc + dayOffset * 86400000 + (hour * 60 + minute) * 60000)
}

const now = new Date()
const nowIso = now.toISOString()

const adminHash = await hashSecret('admin-dev-1')
const managerHash = await hashSecret('manager-dev-1')

const insert = db.transaction(() => {
  const setting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
  for (const [k, v] of Object.entries({
    clinic_name: 'Sample Skin Clinic',
    clinic_address: '1-2-3 Sample Complex\nSample Road\nHyderabad, 500 000',
    clinic_phone: '5550001234',
    gstin: '36AAAAA0000A1Z5',
    patient_prefix: 'DC',
    synthetic_data: 'true',
    recovery_key_confirmed: 'true'
  })) setting.run(k, v)

  db.prepare("INSERT INTO users (username, full_name, password_hash, role) VALUES ('admin', 'Sample Admin', ?, 'admin')").run(adminHash)
  db.prepare("INSERT INTO users (username, full_name, password_hash, role) VALUES ('manager', 'Sample Manager', ?, 'reception')").run(managerHash)
  const managerId = 2
  db.prepare("INSERT INTO doctors (full_name, registration_no, qualifications, phone) VALUES ('Dr. Sample Rao', '00000', 'MBBS MD', '5550001234')").run()
  const doctorId = 1

  const rate = db.prepare('INSERT INTO tax_rates (label, rate_bp, effective_from, active) VALUES (?, ?, ?, ?)')
  const exempt = rate.run('Exempt – healthcare', 0, '2017-07-01', 1).lastInsertRowid as number
  const cosmetic = rate.run('Cosmetic 5% (pending CA)', 500, '2025-09-22', 1).lastInsertRowid as number
  rate.run('Standard 18% (if CA advises)', 1800, '2017-07-01', 0)
  const rateBp = new Map([
    [exempt, 0],
    [cosmetic, 500]
  ])

  type Svc = { id: number; category: 'consultation' | 'procedure'; name: string; price: number; taxRateId: number; purpose: 'therapeutic' | 'cosmetic'; sac: string | null }
  const svcInsert = db.prepare(
    'INSERT INTO services (category, name, sac_code, base_price_paise, default_tax_rate_id, default_purpose, is_other, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  )
  const services: Svc[] = []
  const catalog: Array<[Svc['category'], string, number, number, Svc['purpose'], boolean]> = [
    ['consultation', 'New consultation', 80000, exempt, 'therapeutic', false],
    ['consultation', 'Follow-up consultation', 50000, exempt, 'therapeutic', false],
    ['consultation', 'Other', 0, exempt, 'therapeutic', true],
    ['procedure', 'Chemical peeling', 200000, cosmetic, 'cosmetic', false],
    ['procedure', 'Laser hair reduction', 350000, cosmetic, 'cosmetic', false],
    ['procedure', 'Laser toning', 300000, cosmetic, 'cosmetic', false],
    ['procedure', 'Microneedling', 400000, cosmetic, 'cosmetic', false],
    ['procedure', 'PRP therapy', 500000, cosmetic, 'cosmetic', false],
    ['procedure', 'Dermatological surgical procedure', 300000, exempt, 'therapeutic', false],
    ['procedure', 'Other', 0, exempt, 'therapeutic', true]
  ]
  catalog.forEach(([category, name, price, taxRateId, purpose, isOther], i) => {
    const sac = taxRateId === cosmetic ? '999722' : '9993'
    const id = svcInsert.run(category, name, sac, price, taxRateId, purpose, isOther ? 1 : 0, i).lastInsertRowid as number
    services.push({ id, category, name, price, taxRateId, purpose, sac })
  })
  const procedures = services.filter((s) => s.category === 'procedure' && s.price > 0)

  // Patients -----------------------------------------------------------------
  const patientInsert = db.prepare(
    `INSERT INTO patients (patient_code, full_name, name_norm, dob, age_at_registration, gender, mobile, mobile_norm, registered_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const consentInsert = db.prepare(
    "INSERT INTO patient_consents (patient_id, channel, granted_at, method, captured_by) VALUES (?, 'whatsapp', ?, 'verbal', ?)"
  )
  const patientIds: number[] = []
  let familyMobile = ''
  for (let i = 1; i <= PATIENTS; i++) {
    const sex = faker.helpers.arrayElement(['female', 'female', 'male'] as const)
    const fullName = faker.person.fullName({ sex })
    // About 1 in 10 shares a mobile with the previous patient, as families do.
    const mobile = i > 1 && faker.number.int(9) === 0 ? familyMobile : `5${faker.string.numeric(9)}`
    familyMobile = mobile
    const birth = faker.date.birthdate({ mode: 'age', min: 5, max: 75 })
    const knowsDob = faker.number.int(99) < 85
    const registered = faker.date.between({ from: istInstant(-730, 10, 0), to: istInstant(-PAST_DAYS, 19, 0) })
    const age = Math.floor((registered.getTime() - birth.getTime()) / (365.25 * 86400000))
    const id = patientInsert.run(
      formatPatientCode('DC', i),
      fullName,
      normalizeName(fullName),
      knowsDob ? birth.toISOString().slice(0, 10) : null,
      knowsDob ? null : age,
      sex,
      `${mobile.slice(0, 5)} ${mobile.slice(5)}`,
      mobile,
      registered.toISOString(),
      managerId
    ).lastInsertRowid as number
    patientIds.push(id)
    if (faker.number.int(99) < 70) consentInsert.run(id, registered.toISOString(), managerId)
  }

  // Appointments and visit lines ----------------------------------------------
  const apptInsert = db.prepare(
    `INSERT INTO appointments (ref_no, patient_id, doctor_id, starts_at, duration_min, status, remarks, checked_in_at, completed_at, cancelled_at, cancel_reason, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const itemInsert = db.prepare(
    `INSERT INTO appointment_items (appointment_id, service_id, name_snapshot, category, purpose, sac_snapshot, qty, unit_price_paise,
       gross_paise, discount_type, discount_value, discount_paise, taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise, performed, created_by)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const seen = new Set<number>()
  let appointments = 0
  let items = 0
  for (let day = -PAST_DAYS; day <= FUTURE_DAYS; day++) {
    const date = istInstant(day, 12, 0)
    if (new Date(date.getTime() + IST).getUTCDay() === 0) continue // closed on Sundays
    const isPast = day < 0
    const isToday = day === 0
    const count = isPast || isToday ? faker.number.int({ min: 30, max: 70 }) : faker.number.int({ min: 10, max: 40 })
    const slots = faker.helpers.shuffle(Array.from({ length: 36 }, (_, s) => s)).slice(0, Math.min(count, 36))
    let seq = 0
    for (const slot of slots.sort((a, b) => a - b)) {
      for (let k = 0; k < (count > 36 ? 2 : 1); k++) {
        if (seq >= count) break
        seq++
        const startsAt = istInstant(day, 10 + Math.floor(slot / 4), (slot % 4) * 15)
        const patientId = faker.helpers.arrayElement(patientIds)
        const roll = faker.number.int(99)
        let status: string
        if (isPast) status = roll < 85 ? 'completed' : roll < 92 ? 'no_show' : 'cancelled'
        else if (isToday) status = startsAt < now ? (roll < 80 ? 'completed' : 'checked_in') : roll < 95 ? 'booked' : 'cancelled'
        else status = roll < 93 ? 'booked' : 'cancelled'
        const checkedIn = status === 'completed' || status === 'checked_in' ? new Date(startsAt.getTime() - 5 * 60000).toISOString() : null
        const completed = status === 'completed' ? new Date(startsAt.getTime() + 20 * 60000).toISOString() : null
        const cancelled = status === 'cancelled' ? new Date(startsAt.getTime() - 86400000).toISOString() : null
        const apptId = apptInsert.run(
          formatAppointmentRef(istDate(startsAt), seq),
          patientId,
          doctorId,
          startsAt.toISOString(),
          15,
          status,
          faker.number.int(9) === 0 ? 'Prefers evening slots' : null,
          checkedIn,
          completed,
          cancelled,
          cancelled ? 'Patient asked to cancel' : null,
          managerId
        ).lastInsertRowid as number
        appointments++

        const consult = services.find((s) => s.name === (seen.has(patientId) ? 'Follow-up consultation' : 'New consultation'))!
        seen.add(patientId)
        const lines: Svc[] = [consult]
        if (faker.number.int(99) < 30) lines.push(faker.helpers.arrayElement(procedures))
        for (const svc of lines) {
          const discounted = svc.category === 'procedure' && faker.number.int(99) < 15
          const taxRateBp = rateBp.get(svc.taxRateId)!
          const amounts = computeLine({
            unitPricePaise: svc.price,
            qty: 1,
            discount: discounted ? { type: 'pct', bp: 1000 } : null,
            taxRateBp
          })
          itemInsert.run(
            apptId,
            svc.id,
            svc.name,
            svc.category,
            svc.purpose,
            svc.sac,
            svc.price,
            amounts.grossPaise,
            discounted ? 'pct' : null,
            discounted ? 1000 : null,
            amounts.discountPaise,
            amounts.taxablePaise,
            taxRateBp,
            amounts.cgstPaise,
            amounts.sgstPaise,
            amounts.totalPaise,
            status === 'completed' ? 1 : 0,
            managerId
          )
          items++
        }
      }
    }
  }
  // Invoices for past days, in visit order; today's completed visits are left to bill.
  const manager: SessionUser = { id: managerId, username: 'manager', fullName: 'Sample Manager', role: 'reception' }
  const done = db
    .prepare(
      `SELECT a.id, a.completed_at, (SELECT sum(total_paise) FROM appointment_items WHERE appointment_id = a.id) AS total
         FROM appointments a WHERE a.status = 'completed' AND a.starts_at < ? ORDER BY a.completed_at, a.id`
    )
    .all(istInstant(0, 0, 0).toISOString()) as Array<{ id: number; completed_at: string; total: number }>
  for (const v of done) {
    const method = faker.helpers.arrayElement(['cash', 'upi', 'upi', 'card'] as const)
    const payment = faker.number.int(99) < 96 ? { amountPaise: Math.round(v.total / 100) * 100, method } : null
    issueInvoice(db, manager, v.id, payment, new Date(v.completed_at))
  }

  db.prepare("INSERT INTO audit_logs (user_id, action, entity, reason) VALUES (NULL, 'dev.seed', 'database', ?)").run(
    `Synthetic data generated at ${nowIso}`
  )
  return { appointments, items }
})

const { appointments, items } = insert()
db.close()
console.log(`Seeded ${file}
  ${PATIENTS} synthetic patients, ${appointments} appointments, ${items} visit lines
  Dev logins (see scripts/seed.ts): admin, manager`)
