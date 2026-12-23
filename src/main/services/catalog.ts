import type { Database } from '../db/open'
import type { SessionUser } from '@shared/auth'
import type { ServiceItem } from '@shared/appointments'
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

export function listServices(db: Database): ServiceItem[] {
  const rows = db
    .prepare(
      `SELECT s.id, s.category, s.name, s.sac_code AS hsn, s.base_price_paise AS pricePaise, t.rate_bp AS taxRateBp, s.active
         FROM services s JOIN tax_rates t ON t.id = s.default_tax_rate_id
        WHERE s.is_other = 0 ORDER BY s.active DESC, s.category, s.sort_order, s.name`
    )
    .all() as Array<Omit<ServiceItem, 'active'> & { active: number }>
  return rows.map((r) => ({ ...r, active: r.active === 1 }))
}

/** Adds a service, or changes one. Visits already booked and invoices keep what they were made with. */
export function saveService(db: Database, user: SessionUser, serviceId: number | null, input: unknown): ServiceItem[] {
  const i = obj(input, 'service')
  const name = text(i.name, 'Name', { max: 80 })
  const category = oneOf(i.category, 'type', ['consultation', 'procedure'] as const)
  const hsn = hsnCode(i.hsn)
  const pricePaise = int(i.pricePaise, 'Price in paise', 0, 100_000_000)
  const taxRateBp = gstRate(i.taxRateBp)
  const active = bool(i.active ?? true, 'Offered')
  db.transaction(() => {
    const before = serviceId === null ? undefined : listServices(db).find((s) => s.id === serviceId)
    if (serviceId !== null && !before) throw new AppError('NOT_FOUND', 'Service not found')
    if (db.prepare('SELECT 1 FROM services WHERE category = ? AND lower(name) = lower(?) AND id <> ?').get(category, name, serviceId ?? 0)) {
      throw new AppError('CONFLICT', `“${name}” is already in the list`)
    }
    const values = [category, name, hsn, pricePaise, taxRateId(db, taxRateBp), taxRateBp > 0 ? 'cosmetic' : 'therapeutic', active ? 1 : 0]
    const id =
      serviceId ??
      (db
        .prepare('INSERT INTO services (category, name, sac_code, base_price_paise, default_tax_rate_id, default_purpose, active) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(...values).lastInsertRowid as number)
    if (serviceId !== null) {
      db.prepare('UPDATE services SET category = ?, name = ?, sac_code = ?, base_price_paise = ?, default_tax_rate_id = ?, default_purpose = ?, active = ? WHERE id = ?').run(...values, serviceId)
    }
    audit(db, { userId: user.id, action: before ? 'service.update' : 'service.create', entity: 'service', entityId: id, before, after: { category, name, hsn, pricePaise, taxRateBp, active } })
  })()
  return listServices(db)
}
