import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPatient, getPatient, searchPatients, updatePatient } from '../src/main/services/patients'
import { auditActions, makeDb, receptionUser, type TestDb } from './helpers'
import type { SessionUser } from '@shared/auth'
import type { DuplicateCandidate } from '@shared/patients'

let t: TestDb
let desk: SessionUser
const NOW = new Date('2026-12-21T05:00:00Z') // 10:30 IST

const priya = {
  fullName: 'Mrs. Priya Sharma',
  gender: 'female',
  dob: '1990-05-14',
  age: null,
  mobile: '+91 98480 12345',
  whatsappConsent: true
}

beforeEach(() => {
  t = makeDb()
  desk = receptionUser(t.db)
})
afterEach(() => t.close())

function duplicatesOf(fn: () => unknown): DuplicateCandidate[] {
  try {
    fn()
  } catch (error) {
    expect(error).toMatchObject({ code: 'DUPLICATE' })
    return (error as { details: DuplicateCandidate[] }).details
  }
  throw new Error('Expected a DUPLICATE error')
}

describe('registering patients', () => {
  it('saves a clean record with a sequential ID, consent and an audit entry', () => {
    const p = createPatient(t.db, desk, priya, { now: NOW })
    expect(p).toMatchObject({ patientCode: 'DC-000001', fullName: 'Mrs. Priya Sharma', mobile: '98480 12345', age: 36, whatsappConsent: true })
    const q = createPatient(t.db, desk, { ...priya, fullName: 'Ravi Kumar', gender: 'male', mobile: '9000000001', whatsappConsent: false }, { now: NOW })
    expect(q.patientCode).toBe('DC-000002')
    expect(q.whatsappConsent).toBe(false)
    expect(auditActions(t.db)).toEqual(['patient.create', 'patient.create'])
  })

  it('accepts an age when the date of birth is unknown, and ages it over time', () => {
    const p = createPatient(t.db, desk, { ...priya, dob: null, age: 40 }, { now: NOW })
    expect(p.age).toBe(40)
    expect(getPatient(t.db, p.id, new Date('2028-12-22T05:00:00Z')).age).toBe(42)
  })

  it.each([
    [{ fullName: 'Mr.' }, 'not only a title'],
    [{ fullName: '' }, 'Name is required'],
    [{ dob: null, age: null }, 'date of birth, or the age'],
    [{ dob: '2027-01-01' }, 'future'],
    [{ dob: '1990-02-31' }, 'not a real date'],
    [{ mobile: '98480' }, '10 digits'],
    [{ mobile: '5500000001' }, 'start with 6, 7, 8 or 9'],
    [{ gender: 'x' }, 'gender'],
    [{ age: 140, dob: null }, 'Age']
  ])('rejects %o', (change, message) => {
    expect(() => createPatient(t.db, desk, { ...priya, ...change }, { now: NOW })).toThrow(message)
  })

  it('accepts synthetic 5-prefixed numbers only in a test-data database', () => {
    t.db.prepare("INSERT INTO settings (key, value) VALUES ('synthetic_data', 'true')").run()
    expect(createPatient(t.db, desk, { ...priya, mobile: '5500000001' }, { now: NOW }).mobile).toBe('55000 00001')
  })
})

describe('duplicate detection', () => {
  beforeEach(() => {
    createPatient(t.db, desk, priya, { now: NOW })
  })

  it('stops on the same name and date of birth, even with a title and different case', () => {
    const found = duplicatesOf(() => createPatient(t.db, desk, { ...priya, fullName: 'priya  SHARMA', mobile: '9123456789' }, { now: NOW }))
    expect(found).toHaveLength(1)
    expect(found[0].reasons).toEqual(['Same name', 'Same date of birth'])
  })

  it('asks about a shared family mobile, and saves once confirmed', () => {
    const child = { ...priya, fullName: 'Anika Sharma', dob: '2018-03-01' }
    const found = duplicatesOf(() => createPatient(t.db, desk, child, { now: NOW }))
    expect(found[0].reasons).toEqual(['Same mobile number'])
    expect(createPatient(t.db, desk, child, { now: NOW, confirmedNotDuplicate: true }).patientCode).toBe('DC-000002')
    expect(t.db.prepare("SELECT reason FROM audit_logs WHERE action = 'patient.create' ORDER BY id DESC").get()).toEqual({
      reason: 'Registered despite possible duplicate'
    })
  })

  it('lets a different person with no shared details through', () => {
    expect(() => createPatient(t.db, desk, { ...priya, fullName: 'Ravi Kumar', mobile: '9000000001' }, { now: NOW })).not.toThrow()
  })
})

describe('search', () => {
  beforeEach(() => {
    createPatient(t.db, desk, priya, { now: NOW })
    createPatient(t.db, desk, { ...priya, fullName: 'Ravi Kumar', gender: 'male', mobile: '9000000123' }, { now: NOW })
    createPatient(t.db, desk, { ...priya, fullName: 'Kumari Sharmila Rao', mobile: '7000000002' }, { now: NOW })
  })

  const names = (q: string) => searchPatients(t.db, q, NOW).map((p) => p.fullName)

  it.each([
    ['priya', ['Mrs. Priya Sharma']],
    ['sharma priya', ['Mrs. Priya Sharma']],
    ['shar', ['Mrs. Priya Sharma', 'Kumari Sharmila Rao']],
    ['kumar', ['Ravi Kumar']],
    ['12345', ['Mrs. Priya Sharma']],
    ['+91 90000 00123', ['Ravi Kumar']],
    ['DC-000002', ['Ravi Kumar']],
    ['dc2', ['Ravi Kumar']],
    ['3', ['Kumari Sharmila Rao']],
    ['100%_', []]
  ])('“%s” finds %o', (q, expected) => {
    expect(names(q).sort()).toEqual([...expected].sort())
  })

  it('lists everyone for an empty search', () => {
    expect(names('')).toHaveLength(3)
  })
})

describe('editing', () => {
  it('saves changes, records only what changed, and handles consent withdrawal', () => {
    const p = createPatient(t.db, desk, priya, { now: NOW })
    const edited = updatePatient(t.db, desk, p.id, { ...priya, mobile: '9848099999', whatsappConsent: false }, NOW)
    expect(edited).toMatchObject({ mobile: '98480 99999', whatsappConsent: false, patientCode: 'DC-000001' })
    const log = t.db.prepare("SELECT before, after FROM audit_logs WHERE action = 'patient.update'").get() as { before: string; after: string }
    expect(JSON.parse(log.before)).toEqual({ mobile: '98480 12345', mobile_norm: '9848012345' })
    expect(JSON.parse(log.after)).toEqual({ mobile: '98480 99999', mobile_norm: '9848099999', whatsappConsent: false })
    expect(t.db.prepare('SELECT withdrawn_at FROM patient_consents WHERE patient_id = ?').get(p.id)).toEqual({ withdrawn_at: NOW.toISOString() })
  })

  it('keeps an edited age correct without changing the registration date', () => {
    const p = createPatient(t.db, desk, { ...priya, dob: null, age: 30 }, { now: NOW })
    const later = new Date('2028-12-22T05:00:00Z')
    const edited = updatePatient(t.db, desk, p.id, { ...priya, dob: null, age: 35 }, later)
    expect(edited.age).toBe(35)
    expect(edited.registeredAt).toBe(NOW.toISOString())
  })

  it('does not log an edit that changed nothing', () => {
    const p = createPatient(t.db, desk, priya, { now: NOW })
    updatePatient(t.db, desk, p.id, priya, NOW)
    expect(auditActions(t.db)).toEqual(['patient.create'])
  })
})
