import type { Database } from '../db/open'
import type { SessionUser } from '@shared/auth'
import type { ServiceArea, ServiceItem } from '@shared/appointments'
import { AppError } from '@shared/errors'
import { audit, getSetting, setSetting } from './audit'
import { bool, int, obj, oneOf, optionalText, text } from './validate'

/** HSN (goods) or SAC (services) number: 2 to 8 digits. */
export function hsnCode(value: unknown, label = 'HSN/SAC number'): string | null {
  const code = optionalText(value, label, 20)?.replace(/\s/g, '') ?? null
  if (code && !/^\d{2,8}$/.test(code)) throw new AppError('INVALID', `${label} should be 2 to 8 digits`)
  return code
}

/** GST in basis points (500 = 5%). Even, so it splits into equal CGST and SGST. */
export function gstRate(value: unknown, label = 'GST'): number {
  const bp = int(value, `${label} (in hundredths of a percent)`, 0, 10000)
  if (bp % 2 !== 0) throw new AppError('INVALID', `${label} must split evenly into CGST and SGST`)
  return bp
}

function taxRateId(db: Database, rateBp: number): number {
  const row = db.prepare('SELECT id FROM tax_rates WHERE rate_bp = ? ORDER BY id LIMIT 1').get(rateBp) as { id: number } | undefined
  if (row) return row.id
  return db.prepare("INSERT INTO tax_rates (label, rate_bp, effective_from) VALUES (?, ?, date('now'))").run(rateBp ? `GST ${rateBp / 100}%` : 'No GST', rateBp)
    .lastInsertRowid as number
}

/** A new clinic starts with only "Other" in each group, so the desk can always type a service in. */
export function ensureOtherServices(db: Database): void {
  for (const category of ['consultation', 'procedure']) {
    if (db.prepare('SELECT 1 FROM services WHERE is_other = 1 AND category = ?').get(category)) continue
    db.prepare("INSERT INTO services (category, name, base_price_paise, default_tax_rate_id, default_purpose, is_other, sort_order) VALUES (?, 'Other', 0, ?, 'therapeutic', 1, 9999)").run(
      category,
      taxRateId(db, 0)
    )
  }
}

// The clinic's own list (received 2026-12-23): name, SAC, GST. Null = left blank on it.
const CLINIC_LIST: Array<[name: string, sac: string | null, taxRateBp: number | null]> = [
  ['Skin Peel for Acne', '999312', 0],
  ['Skin Peel for Melasma', '999312', 0],
  ['Skin Peel for Acne Marks', '999312', 0],
  ['Skin Peel for Pigmentation', null, null],
  ['Skin Peel for Neck Pigmentation', null, null],
  ['Skin Peel for Back Pigmentation', null, null],
  ['Skin Peel for Under Arms Pigmentation', null, null],
  ['Hydrafacial', null, null],
  ['LHR for Hirsutism', null, null],
  ['Laser Toning for Lichen Pigmentoses', '999722', 1800],
  ['Laser Toning for Melasma', '999722', 1800],
  ['Laser Toning for Nevus', null, null],
  ['Laser Toning for Pigmentation', null, null],
  ['Laser Toning for Rejuvenation', null, null],
  ['RF Skin / MNRF for Acne Scars', '999722', 1800],
  ['RF Subcision for Acne Scars', '999312', 0],
  ['Skin Punch Biopsy', null, null],
  ['RFC for Skin Tags', null, null],
  ['RFC for Moles', null, null],
  ['RFC for Warts', null, null],
  ['RFC for Milia', null, null],
  ['RFC for Comedones', null, null],
  ['Hair PRP for Alopecia', '999312', 0],
  ['Hair PRP for Hair Loss', '999312', 0],
  ['Face PRP', '999722', 1800],
  ['LED Light for Active Acne', null, null],
  ['LED Cap for Hair Loss', '999312', 0],
  ['QR 678 for Hair Fall', '999312', 0],
  ['Excimer for Vitiligo', '999312', 0],
  ['CO2 Laser for Acne Scars', '999312', 0],
  ['CO2 Laser for Traumatic Scars', '999312', 0],
  ['CO2 Laser for Burn Scars', '999312', 0],
  ['Intralesional Steroid Injection for Alopecia Areata (Scalp)', null, null]
]

/** Adds the clinic's list once. Nothing on it has a price yet, so none is offered until the administrator sets one. */
export function addClinicList(db: Database): void {
  if (getSetting(db, 'clinic_list_added')) return
  db.transaction(() => {
    const insert = db.prepare(
      "INSERT OR IGNORE INTO services (category, name, sac_code, base_price_paise, default_tax_rate_id, default_purpose, active, sort_order) VALUES ('procedure', ?, ?, 0, ?, ?, 0, ?)"
    )
    CLINIC_LIST.forEach(([name, sac, bp], i) => insert.run(name, sac, taxRateId(db, bp ?? 0), bp ? 'cosmetic' : 'therapeutic', 100 + i))
    setSetting(db, 'clinic_list_added', 'true')
  })()
}

// The clinic's prices by type or area, in rupees (received 2026-12-28). Each list is added once, under its flag.
const AREA_PRICES: Array<{ service: string; oldName?: string; flag: string; areas: Array<[name: string, rupees: number, unit?: string]> }> = [
  {
    service: 'Laser hair reduction',
    flag: 'laser_areas_added',
    areas: [
      ['Full face', 8000],
      ['Upper lip', 1500],
      ['Small chin', 2000],
      ['Large chin', 4000],
      ['Side locks', 4000],
      ['Underarms', 4000],
      ['Full hands (including underarms)', 8000],
      ['Full legs (below knee)', 8000],
      ['Beard shaping', 4000]
    ]
  },
  {
    service: 'Chemical peeling',
    flag: 'peel_types_added',
    areas: [
      ['Acne', 3000],
      ['Melasma', 4000],
      ['Spot peel (cheeks)', 1000],
      ['Hand peel', 4000],
      ['Upper back peel', 2000],
      ['Lower back peel', 4000],
      ['Full back peel', 6000],
      ['Neck peel', 2000],
      ['LPP (face and neck)', 10000],
      ['Pumpkin peel (face)', 6000]
    ]
  },
  {
    service: 'Laser toning',
    flag: 'toning_types_added',
    areas: [
      ['Full face', 8000],
      ['Carbon peeling', 10000],
      ['Spot toning (cheeks)', 4000],
      ['Nevus of Ota', 4000],
      ['LPP (face and neck)', 10000]
    ]
  },
  {
    service: 'PRP GFC therapy',
    oldName: 'PRP therapy',
    flag: 'prp_types_added',
    areas: [
      ['Face', 8000],
      ['Hair', 8000],
      ['PRP Exosomes', 15000]
    ]
  },
  {
    service: 'Dermatological surgical procedure',
    flag: 'surgical_types_added',
    areas: [
      ['Removal of mole (small)', 3000],
      ['Removal of mole (medium)', 5000],
      ['Removal of mole (large)', 7000],
      ['Removal of sebaceous cyst (small)', 5000],
      ['Removal of sebaceous cyst (large)', 10000],
      ['Removal of warts', 3000, 'warts'],
      ['Removal of skin tags (less than 10)', 4000],
      ['Removal of skin tags (10–30)', 8000],
      ['Removal of skin tags (more than 30)', 15000],
      ['Removal of seborrheic keratosis', 5000],
      ['Removal of comedones (face)', 3000]
    ]
  }
]

/** Adds the lists above once. A service that is new here is not offered until its GST is set. */
export function addAreaPrices(db: Database): void {
  db.transaction(() => {
    for (const { service, oldName, flag, areas } of AREA_PRICES) {
      if (getSetting(db, flag)) continue
      if (oldName) db.prepare("UPDATE OR IGNORE services SET name = ? WHERE category = 'procedure' AND name = ?").run(service, oldName)
      db.prepare(
        `INSERT OR IGNORE INTO services (category, name, base_price_paise, default_tax_rate_id, default_purpose, active, sort_order)
         VALUES ('procedure', ?, 0, ?, 'therapeutic', 0, 99)`
      ).run(service, taxRateId(db, 0))
      // A price of 0 marks it as not set up yet; one already priced now starts from its cheapest area.
      db.prepare(
        `UPDATE services SET areas = ?, base_price_paise = CASE base_price_paise WHEN 0 THEN 0 ELSE ? END
          WHERE category = 'procedure' AND name = ?`
      ).run(JSON.stringify(areas.map(([name, rupees, unit]) => ({ name, pricePaise: rupees * 100, unit }))), Math.min(...areas.map(([, rupees]) => rupees)) * 100, service)
      setSetting(db, flag, 'true')
    }
  })()
}

function cleanAreas(value: unknown): ServiceArea[] {
  if (!Array.isArray(value) || value.length > 50) throw new AppError('INVALID', 'Check the list of types and areas')
  const areas = value.map((raw) => {
    const a = obj(raw, 'area')
    const name = text(a.name, 'Type or area', { max: 60 })
    const unit = optionalText(a.unit, 'What is counted', 30)
    return { name, pricePaise: int(a.pricePaise, `Price for ${name} in paise`, 1, 100_000_000), ...(unit ? { unit } : {}) }
  })
  if (new Set(areas.map((a) => a.name.toLowerCase())).size < areas.length) throw new AppError('INVALID', 'Two types or areas have the same name')
  return areas
}

export function listServices(db: Database): ServiceItem[] {
  const rows = db
    .prepare(
      `SELECT s.id, s.category, s.name, s.sac_code AS hsn, s.base_price_paise AS pricePaise, t.rate_bp AS taxRateBp, s.active, s.areas
         FROM services s JOIN tax_rates t ON t.id = s.default_tax_rate_id
        WHERE s.is_other = 0 ORDER BY s.active DESC, s.category, s.sort_order, s.name`
    )
    .all() as Array<Omit<ServiceItem, 'active' | 'areas'> & { active: number; areas: string }>
  return rows.map((r) => ({ ...r, active: r.active === 1, areas: JSON.parse(r.areas) as ServiceArea[] }))
}

/** Adds a service, or changes one. Visits already booked and invoices keep what they were made with. */
export function saveService(db: Database, user: SessionUser, serviceId: number | null, input: unknown): ServiceItem[] {
  const i = obj(input, 'service')
  const name = text(i.name, 'Name', { max: 80 })
  const category = oneOf(i.category, 'type', ['consultation', 'procedure'] as const)
  const hsn = hsnCode(i.hsn)
  const areas = cleanAreas(i.areas ?? [])
  const pricePaise = areas.length ? Math.min(...areas.map((a) => a.pricePaise)) : int(i.pricePaise, 'Price in paise', 0, 100_000_000)
  const taxRateBp = gstRate(i.taxRateBp)
  const active = bool(i.active ?? true, 'Offered')
  db.transaction(() => {
    const before = serviceId === null ? undefined : listServices(db).find((s) => s.id === serviceId)
    if (serviceId !== null && !before) throw new AppError('NOT_FOUND', 'Service not found')
    if (db.prepare('SELECT 1 FROM services WHERE category = ? AND lower(name) = lower(?) AND id <> ?').get(category, name, serviceId ?? 0)) {
      throw new AppError('CONFLICT', `“${name}” is already in the list`)
    }
    const values = [category, name, hsn, pricePaise, taxRateId(db, taxRateBp), taxRateBp > 0 ? 'cosmetic' : 'therapeutic', active ? 1 : 0, JSON.stringify(areas)]
    const id =
      serviceId ??
      (db
        .prepare('INSERT INTO services (category, name, sac_code, base_price_paise, default_tax_rate_id, default_purpose, active, areas) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(...values).lastInsertRowid as number)
    if (serviceId !== null) {
      db.prepare('UPDATE services SET category = ?, name = ?, sac_code = ?, base_price_paise = ?, default_tax_rate_id = ?, default_purpose = ?, active = ?, areas = ? WHERE id = ?').run(...values, serviceId)
    }
    audit(db, { userId: user.id, action: before ? 'service.update' : 'service.create', entity: 'service', entityId: id, before, after: { category, name, hsn, pricePaise, taxRateBp, active, areas } })
  })()
  return listServices(db)
}
