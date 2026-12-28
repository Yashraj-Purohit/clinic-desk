import type { Database } from '../db/open'
import type { SessionUser } from '@shared/auth'
import type { ServiceArea, ServiceItem } from '@shared/appointments'
import { AppError } from '@shared/errors'
import { audit } from './audit'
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

export function taxRateId(db: Database, rateBp: number): number {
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

function cleanAreas(value: unknown): ServiceArea[] {
  if (!Array.isArray(value) || value.length > 50) throw new AppError('INVALID', 'Check the list of types and areas')
  const areas = value.map((raw) => {
    const a = obj(raw, 'area')
    const name = text(a.name, 'Type or area', { max: 60 })
    const hsn = hsnCode(a.hsn, `HSN/SAC number for ${name}`)
    const rated = a.taxRateBp !== undefined && a.taxRateBp !== null
    const unit = optionalText(a.unit, 'What is counted', 30)
    return { name, pricePaise: int(a.pricePaise, `Price for ${name} in paise`, 1, 100_000_000), ...(unit ? { unit } : {}), ...(hsn ? { hsn } : {}), ...(rated ? { taxRateBp: gstRate(a.taxRateBp, `GST for ${name}`) } : {}) }
  })
  if (new Set(areas.map((a) => a.name.toLowerCase())).size < areas.length) throw new AppError('INVALID', 'Two types or areas have the same name')
  return areas
}

export function listServices(db: Database): ServiceItem[] {
  const rows = db
    .prepare(
      `SELECT s.id, s.category, s.name, s.sac_code AS hsn, s.base_price_paise AS pricePaise, t.rate_bp AS taxRateBp, s.active, s.areas, s.unit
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
  const unit = optionalText(i.unit, 'What is counted', 30)
  const pricePaise = areas.length ? Math.min(...areas.map((a) => a.pricePaise)) : int(i.pricePaise, 'Price in paise', 0, 100_000_000)
  const taxRateBp = gstRate(i.taxRateBp)
  const active = bool(i.active ?? true, 'Offered')
  db.transaction(() => {
    const before = serviceId === null ? undefined : listServices(db).find((s) => s.id === serviceId)
    if (serviceId !== null && !before) throw new AppError('NOT_FOUND', 'Service not found')
    if (db.prepare('SELECT 1 FROM services WHERE category = ? AND lower(name) = lower(?) AND id <> ?').get(category, name, serviceId ?? 0)) {
      throw new AppError('CONFLICT', `“${name}” is already in the list`)
    }
    const values = [category, name, hsn, pricePaise, taxRateId(db, taxRateBp), taxRateBp > 0 ? 'cosmetic' : 'therapeutic', active ? 1 : 0, JSON.stringify(areas), unit]
    const id =
      serviceId ??
      (db
        .prepare('INSERT INTO services (category, name, sac_code, base_price_paise, default_tax_rate_id, default_purpose, active, areas, unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(...values).lastInsertRowid as number)
    if (serviceId !== null) {
      db.prepare('UPDATE services SET category = ?, name = ?, sac_code = ?, base_price_paise = ?, default_tax_rate_id = ?, default_purpose = ?, active = ?, areas = ?, unit = ? WHERE id = ?').run(...values, serviceId)
    }
    audit(db, { userId: user.id, action: before ? 'service.update' : 'service.create', entity: 'service', entityId: id, before, after: { category, name, hsn, pricePaise, taxRateBp, active, areas, unit } })
  })()
  return listServices(db)
}
