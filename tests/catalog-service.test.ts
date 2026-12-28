import { afterEach, beforeEach, expect, it } from 'vitest'
import { ensureOtherServices, listServices, saveService } from '../src/main/services/catalog'
import { CLINIC_LIST, setClinicList } from '../src/main/services/clinicList'
import { bookAppointment, bookingOptions, changeStatus, getAppointment } from '../src/main/services/appointments'
import { issueInvoice } from '../src/main/services/billing'
import { createPatient } from '../src/main/services/patients'
import { auditActions, makeDb, receptionUser, type TestDb } from './helpers'
import type { SessionUser } from '@shared/auth'

let t: TestDb
let user: SessionUser
const NOW = new Date('2026-12-21T05:00:00Z')
const PEEL = { name: 'Chemical peeling', category: 'procedure', hsn: '999722', pricePaise: 150000, taxRateBp: 500, active: true }

beforeEach(() => {
  t = makeDb()
  user = receptionUser(t.db)
  ensureOtherServices(t.db)
  ensureOtherServices(t.db)
  t.db.exec("INSERT INTO doctors (id, full_name) VALUES (1, 'Dr Test'); INSERT INTO settings VALUES ('clinic_address', 'Test Road')")
  createPatient(t.db, user, { fullName: 'Test Patient', gender: 'male', dob: null, age: 40, mobile: '9000000001', whatsappConsent: false }, { now: NOW })
})
afterEach(() => t.close())

const book = (lines: unknown[]) =>
  bookAppointment(t.db, user, { patientId: 1, doctorId: 1, date: '2026-12-21', time: '11:00', durationMin: 15, remarks: null, lines }, { now: NOW, confirmedSameDay: true })

it('starts a new clinic with one “Other” per group, not shown in the price list', () => {
  expect(bookingOptions(t.db, user).services.map((s) => [s.category, s.isOther])).toEqual([['consultation', true], ['procedure', true]])
  expect(listServices(t.db)).toEqual([])
})

it('carries the HSN number to the visit and invoice, unchanged by later edits', () => {
  const [peel] = saveService(t.db, user, null, PEEL)
  expect(bookingOptions(t.db, user).services.find((s) => s.id === peel.id)).toMatchObject({ hsn: '999722' })
  const visit = book([{ serviceId: peel.id, qty: 1, discount: null }])
  expect(visit.lines[0]).toMatchObject({ hsn: '999722', taxRateBp: 500 })
  saveService(t.db, user, peel.id, { ...PEEL, hsn: '9993', pricePaise: 200000, taxRateBp: 1800 })
  expect(getAppointment(t.db, visit.id, NOW).lines[0]).toMatchObject({ hsn: '999722', unitPricePaise: 150000, taxRateBp: 500 })
  changeStatus(t.db, user, visit.id, 'complete', undefined, NOW)
  expect(issueInvoice(t.db, user, visit.id, null, NOW).lines[0]).toMatchObject({ hsn: '999722', totalPaise: 150000 })
  expect(auditActions(t.db)).toEqual(expect.arrayContaining(['service.create', 'service.update']))
})

it('takes every detail by hand for “Other”', () => {
  const other = bookingOptions(t.db, user).services.find((s) => s.isOther && s.category === 'procedure')!
  const line = { serviceId: other.id, qty: 1, discount: null, name: 'Mole removal', pricePaise: 118000, hsn: '9993 12', taxRateBp: 1800 }
  expect(book([line]).lines[0]).toMatchObject({ name: 'Mole removal', hsn: '999312', taxRateBp: 1800, taxPaise: 18000, totalPaise: 118000 })
  expect(() => book([{ ...line, hsn: 'ABC' }])).toThrow(/2 to 8 digits/)
  expect(() => book([{ ...line, taxRateBp: 10001 }])).toThrow(/GST/)
})

it('ignores typed details on a listed service', () => {
  const [peel] = saveService(t.db, user, null, PEEL)
  expect(book([{ serviceId: peel.id, qty: 1, discount: null, name: 'X', pricePaise: 1, hsn: '11', taxRateBp: 0 }]).lines[0]).toMatchObject({ name: 'Chemical peeling', hsn: '999722', unitPricePaise: 150000, taxRateBp: 500 })
})

it('refuses duplicates and bad values, and hides a service no longer offered', () => {
  const [peel] = saveService(t.db, user, null, PEEL)
  expect(() => saveService(t.db, user, null, { ...PEEL, name: 'chemical PEELING' })).toThrow(/already in the list/)
  expect(() => saveService(t.db, user, null, { ...PEEL, name: 'Y', hsn: '1' })).toThrow(/2 to 8 digits/)
  expect(() => saveService(t.db, user, null, { ...PEEL, name: 'Y', taxRateBp: 501 })).toThrow(/split evenly/)
  expect(() => saveService(t.db, user, 999, PEEL)).toThrow(/not found/)
  saveService(t.db, user, peel.id, { ...PEEL, active: false })
  expect(bookingOptions(t.db, user).services.some((s) => s.id === peel.id)).toBe(false)
})

it('refuses areas with no price or the same name', () => {
  const area = { name: 'Chin', pricePaise: 200000 }
  expect(() => saveService(t.db, user, null, { ...PEEL, areas: [{ ...area, pricePaise: 0 }] })).toThrow(/Price for Chin/)
  expect(() => saveService(t.db, user, null, { ...PEEL, areas: [area, { ...area, name: 'chin' }] })).toThrow(/same name/)
  expect(saveService(t.db, user, null, { ...PEEL, areas: [area, { name: 'Lip', pricePaise: 100000 }] })[0].pricePaise).toBe(100000)
})

const find = (name: string) => listServices(t.db).find((s) => s.name === name)!

it('sets up the clinic’s list, every service priced and bookable, and never undoes a later change', () => {
  setClinicList(t.db)
  const list = listServices(t.db)
  expect(list.map((s) => s.name)).toEqual(CLINIC_LIST.map((s) => s.name))
  expect(list.every((s) => s.active && s.pricePaise > 0)).toBe(true)
  expect(bookingOptions(t.db, user).services.filter((s) => !s.isOther)).toHaveLength(list.length)
  const toning = find('Laser toning')
  saveService(t.db, user, toning.id, { ...toning, areas: toning.areas.slice(0, 1) })
  setClinicList(t.db)
  expect(find('Laser toning').areas).toEqual([{ name: 'Full face', pricePaise: 800000 }])
})

it('brings an earlier test copy to the final list without losing anything in use', () => {
  const [prp] = saveService(t.db, user, null, { ...PEEL, name: 'PRP therapy' })
  const own = saveService(t.db, user, null, { ...PEEL, name: 'Manager’s own' }).find((s) => s.name === 'Manager’s own')!
  const used = saveService(t.db, user, null, { ...PEEL, name: 'RFC for Moles' }).find((s) => s.name === 'RFC for Moles')!
  const visit = book([{ serviceId: used.id, qty: 1, discount: null }])
  saveService(t.db, user, used.id, { ...used, pricePaise: 0, active: false })
  saveService(t.db, user, null, { ...PEEL, name: 'RFC for Warts', pricePaise: 0, active: false })
  setClinicList(t.db)
  expect(find('PRP GFC therapy')).toMatchObject({ id: prp.id, areas: { length: 3 } })
  expect(find('Manager’s own')).toMatchObject({ id: own.id, active: true, pricePaise: 150000 })
  expect(find('RFC for Moles')).toMatchObject({ active: false })
  expect(getAppointment(t.db, visit.id, NOW).lines[0]).toMatchObject({ name: 'RFC for Moles', totalPaise: 150000 })
  expect(find('RFC for Warts')).toBeUndefined()
})

it('bills the chosen type at its own price, code and GST', () => {
  setClinicList(t.db)
  const peel = { serviceId: find('Chemical peeling').id, qty: 1, discount: null }
  expect(() => book([peel])).toThrow(/choose the type or area/)
  expect(() => book([{ ...peel, area: 'Nose' }])).toThrow(/choose the type or area/)
  const visit = book([{ ...peel, area: 'Acne', pricePaise: 1 }, { ...peel, area: 'Pumpkin peel (face)' }])
  expect(visit.lines).toMatchObject([
    { name: 'Chemical peeling – Acne', area: 'Acne', hsn: '999312', taxRateBp: 0, taxPaise: 0, totalPaise: 300000 },
    { name: 'Chemical peeling – Pumpkin peel (face)', hsn: '999729', taxRateBp: 1800, taxPaise: 91526, totalPaise: 600000 }
  ])
  const service = find('Chemical peeling')
  saveService(t.db, user, service.id, { ...service, areas: [{ name: 'Acne', pricePaise: 900000 }] })
  changeStatus(t.db, user, visit.id, 'complete', undefined, NOW)
  expect(issueInvoice(t.db, user, visit.id, null, NOW).lines).toMatchObject([{ hsn: '999312', totalPaise: 300000 }, { hsn: '999729', totalPaise: 600000 }])
  expect(() => saveService(t.db, user, service.id, { ...service, areas: [{ ...service.areas[0], hsn: 'X' }] })).toThrow(/2 to 8 digits/)
})

it('multiplies a price per piece, and keeps what is counted after an edit', () => {
  setClinicList(t.db)
  const surgery = find('Dermatological surgical procedure')
  saveService(t.db, user, surgery.id, surgery)
  expect(find(surgery.name).areas).toEqual(surgery.areas)
  const excimer = find('Excimer for Vitiligo (single patch)')
  expect(bookingOptions(t.db, user).services.find((s) => s.id === excimer.id)).toMatchObject({ unit: 'patches' })
  expect(book([{ serviceId: surgery.id, qty: 4, discount: null, area: 'Removal of warts' }, { serviceId: excimer.id, qty: 7, discount: null }]).lines).toMatchObject([
    { qty: 4, unitPricePaise: 300000, totalPaise: 1200000 },
    { qty: 7, unitPricePaise: 100000, totalPaise: 700000 }
  ])
  saveService(t.db, user, excimer.id, { ...excimer, unit: '' })
  expect(find(excimer.name).unit).toBeNull()
})
