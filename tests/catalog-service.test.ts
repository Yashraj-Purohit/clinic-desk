import { afterEach, beforeEach, expect, it } from 'vitest'
import { addAreaPrices, addClinicList, ensureOtherServices, listServices, saveService } from '../src/main/services/catalog'
import { bookAppointment, bookingOptions, changeStatus, getAppointment } from '../src/main/services/appointments'
import { setSetting } from '../src/main/services/audit'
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

it('adds the clinic’s list once, not bookable until priced', () => {
  addClinicList(t.db)
  const list = listServices(t.db)
  expect(list).toHaveLength(33)
  expect(list.filter((s) => s.hsn)).toHaveLength(16)
  expect(list.every((s) => !s.active && s.pricePaise === 0 && (s.hsn === '999722') === (s.taxRateBp === 1800))).toBe(true)
  expect(bookingOptions(t.db, user).services.every((s) => s.isOther)).toBe(true)
  const { id, ...face } = list.find((s) => s.name === 'Face PRP')!
  saveService(t.db, user, id, { ...face, name: 'Face PRP session', pricePaise: 500000, active: true })
  addClinicList(t.db)
  expect(listServices(t.db)).toHaveLength(33)
  expect(bookingOptions(t.db, user).services.find((s) => s.id === id)).toMatchObject({ name: 'Face PRP session', hsn: '999722', taxRateBp: 1800 })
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

it('prices laser hair reduction by area, on the visit and the invoice', () => {
  addAreaPrices(t.db)
  const laser = listServices(t.db).find((s) => s.name === 'Laser hair reduction')!
  expect(laser.active).toBe(false)
  expect(laser.areas).toHaveLength(9)
  saveService(t.db, user, laser.id, { ...laser, hsn: '999722', taxRateBp: 500, active: true })
  addAreaPrices(t.db)
  const line = { serviceId: laser.id, qty: 1, discount: null }
  expect(() => book([line])).toThrow(/choose the type or area/)
  expect(() => book([{ ...line, area: 'Back' }])).toThrow(/choose the type or area/)
  const visit = book([{ ...line, area: 'Upper lip', pricePaise: 1 }, { ...line, area: 'Full face' }])
  expect(visit.lines.map((l) => [l.name, l.area, l.totalPaise])).toEqual([
    ['Laser hair reduction – Upper lip', 'Upper lip', 150000],
    ['Laser hair reduction – Full face', 'Full face', 800000]
  ])
  saveService(t.db, user, laser.id, { ...laser, active: true, areas: [{ name: 'Upper lip', pricePaise: 200000 }] })
  changeStatus(t.db, user, visit.id, 'complete', undefined, NOW)
  expect(issueInvoice(t.db, user, visit.id, null, NOW).lines[0]).toMatchObject({ name: 'Laser hair reduction – Upper lip', totalPaise: 150000 })
})

it('refuses areas with no price or the same name', () => {
  const area = { name: 'Chin', pricePaise: 200000 }
  expect(() => saveService(t.db, user, null, { ...PEEL, areas: [{ ...area, pricePaise: 0 }] })).toThrow(/Price for Chin/)
  expect(() => saveService(t.db, user, null, { ...PEEL, areas: [area, { ...area, name: 'chin' }] })).toThrow(/same name/)
  expect(saveService(t.db, user, null, { ...PEEL, areas: [area, { name: 'Lip', pricePaise: 100000 }] })[0].pricePaise).toBe(100000)
})

it('adds the laser areas to a service that already had one price', () => {
  saveService(t.db, user, null, { ...PEEL, name: 'Laser hair reduction', pricePaise: 350000 })
  addAreaPrices(t.db)
  expect(listServices(t.db).filter((s) => s.name === 'Laser hair reduction')).toMatchObject([{ active: true, hsn: '999722', taxRateBp: 500, pricePaise: 150000, areas: { length: 9 } }])
})

it('prices chemical peeling by type, without undoing what the administrator changed', () => {
  setSetting(t.db, 'laser_areas_added', 'true') // a copy that already has the laser prices
  addAreaPrices(t.db)
  expect(listServices(t.db).map((s) => [s.name, s.areas.length])).toEqual([['Chemical peeling', 10], ['Dermatological surgical procedure', 11], ['Laser toning', 5], ['PRP GFC therapy', 3]])
  const peel = listServices(t.db)[0]
  expect(peel).toMatchObject({ name: 'Chemical peeling', active: false, areas: { length: 10 } })
  saveService(t.db, user, peel.id, { ...peel, hsn: '999722', taxRateBp: 500, active: true, areas: peel.areas.slice(0, 2) })
  addAreaPrices(t.db)
  expect(listServices(t.db).find((s) => s.id === peel.id)!.areas).toEqual([{ name: 'Acne', pricePaise: 300000 }, { name: 'Melasma', pricePaise: 400000 }])
  expect(book([{ serviceId: peel.id, qty: 1, discount: null, area: 'Melasma' }]).lines[0]).toMatchObject({ name: 'Chemical peeling – Melasma', totalPaise: 400000 })
})

it('renames PRP therapy instead of adding it twice', () => {
  const [prp] = saveService(t.db, user, null, { ...PEEL, name: 'PRP therapy' })
  addAreaPrices(t.db)
  expect(listServices(t.db).filter((s) => s.name.startsWith('PRP'))).toMatchObject([
    { id: prp.id, name: 'PRP GFC therapy', active: true, pricePaise: 800000, areas: [{ name: 'Face' }, { name: 'Hair' }, { name: 'PRP Exosomes', pricePaise: 1500000 }] }
  ])
})

it('charges warts by number, and still does after an edit', () => {
  addAreaPrices(t.db)
  const surgery = listServices(t.db).find((s) => s.name === 'Dermatological surgical procedure')!
  saveService(t.db, user, surgery.id, { ...surgery, hsn: '9993', active: true })
  const saved = listServices(t.db).find((s) => s.id === surgery.id)!
  expect(saved.areas.filter((a) => a.unit)).toEqual([{ name: 'Removal of warts', pricePaise: 300000, unit: 'warts' }])
  expect(book([{ serviceId: surgery.id, qty: 4, discount: null, area: 'Removal of warts' }]).lines[0]).toMatchObject({ qty: 4, unitPricePaise: 300000, totalPaise: 1200000 })
})
