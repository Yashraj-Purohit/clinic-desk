import type { Database } from '../db/open'
import type { ServiceArea } from '@shared/appointments'
import { getSetting, setSetting } from './audit'
import { taxRateId } from './catalog'

interface Priced {
  name: string
  rupees: number
  /** What is counted, for a price per piece. */
  unit?: string
  hsn?: string | null
  gst?: number
}
type ListedService = { category: 'consultation' | 'procedure'; name: string; hsn: string | null; gst: number; unit?: string } & ({ rupees: number } | { types: Priced[] })

/** The clinic's services, prices (GST included), codes and GST, as the user finalised them on 2026-12-28. */
export const CLINIC_LIST: ListedService[] = [
  { category: 'consultation', name: 'New consultation', hsn: '9993', gst: 0, rupees: 800 },
  { category: 'consultation', name: 'Follow-up consultation', hsn: '9993', gst: 0, rupees: 800 },
  { category: 'procedure', name: 'Chemical peeling', hsn: '999729', gst: 18, types: [
    { name: 'Acne', rupees: 3000, hsn: '999312', gst: 0 },
    { name: 'Melasma', rupees: 4000, hsn: '999312', gst: 0 },
    { name: 'Spot peel (cheeks)', rupees: 1000 },
    { name: 'Hand peel', rupees: 4000 },
    { name: 'Upper back peel', rupees: 2000 },
    { name: 'Lower back peel', rupees: 4000 },
    { name: 'Full back peel', rupees: 6000 },
    { name: 'Neck peel', rupees: 2000 },
    { name: 'LPP (face and neck)', rupees: 10000, hsn: '999312', gst: 0 },
    { name: 'Pumpkin peel (face)', rupees: 6000 }
  ] },
  { category: 'procedure', name: 'Laser hair reduction', hsn: '999722', gst: 18, types: [
    { name: 'Full face', rupees: 8000 },
    { name: 'Upper lip', rupees: 1500 },
    { name: 'Small chin', rupees: 2000 },
    { name: 'Large chin', rupees: 4000 },
    { name: 'Side locks', rupees: 4000 },
    { name: 'Underarms', rupees: 4000 },
    { name: 'Full hands (including underarms)', rupees: 8000 },
    { name: 'Full legs (below knee)', rupees: 8000 },
    { name: 'Beard shaping', rupees: 4000 }
  ] },
  { category: 'procedure', name: 'Laser toning', hsn: '999722', gst: 18, types: [
    { name: 'Full face', rupees: 8000 },
    { name: 'Carbon peeling', rupees: 10000 },
    { name: 'Spot toning (cheeks)', rupees: 4000 },
    { name: 'Nevus of Ota', rupees: 4000 },
    { name: 'LPP (face and neck)', rupees: 10000 }
  ] },
  { category: 'procedure', name: 'Microneedling', hsn: '999722', gst: 18, rupees: 8000 },
  { category: 'procedure', name: 'PRP GFC therapy', hsn: '999722', gst: 18, types: [
    { name: 'Face', rupees: 8000 },
    { name: 'Hair', rupees: 8000, hsn: '999312', gst: 0 },
    { name: 'PRP Exosomes', rupees: 15000 }
  ] },
  { category: 'procedure', name: 'Dermatological surgical procedure', hsn: '999312', gst: 0, types: [
    { name: 'Removal of mole (small)', rupees: 3000 },
    { name: 'Removal of mole (medium)', rupees: 5000 },
    { name: 'Removal of mole (large)', rupees: 7000 },
    { name: 'Removal of sebaceous cyst (small)', rupees: 5000 },
    { name: 'Removal of sebaceous cyst (large)', rupees: 10000 },
    { name: 'Removal of warts', rupees: 3000, unit: 'warts' },
    { name: 'Removal of skin tags (less than 10)', rupees: 4000 },
    { name: 'Removal of skin tags (10–30)', rupees: 8000 },
    { name: 'Removal of skin tags (more than 30)', rupees: 15000 },
    { name: 'Removal of seborrheic keratosis', rupees: 5000 },
    { name: 'Removal of comedones (face)', rupees: 3000 },
    { name: 'Removal of milia (less than 10)', rupees: 3000 },
    { name: 'Removal of milia (more than 10)', rupees: 5000 }
  ] },
  { category: 'procedure', name: 'CO2 Laser', hsn: '999312', gst: 0, types: [
    { name: 'Acne scars', rupees: 10000 },
    { name: 'Traumatic scars (small)', rupees: 3000 },
    { name: 'Traumatic scars (medium)', rupees: 4000 },
    { name: 'Traumatic scars (large)', rupees: 6000 },
    { name: 'Burn scars (small)', rupees: 3000 },
    { name: 'Burn scars (medium)', rupees: 4000 },
    { name: 'Burn scars (large)', rupees: 6000 },
    { name: 'Pigmentation', rupees: 8000, hsn: '999722', gst: 18 },
    { name: 'Rejuvenation', rupees: 10000, hsn: '999722', gst: 18 }
  ] },
  { category: 'procedure', name: 'Hydrafacial', hsn: '999729', gst: 18, rupees: 6000 },
  { category: 'procedure', name: 'Laser Toning for Rejuvenation', hsn: '999722', gst: 18, rupees: 8000 },
  { category: 'procedure', name: 'RF Skin / MNRF for Acne Scars', hsn: '999722', gst: 18, rupees: 8000 },
  { category: 'procedure', name: 'RF Subcision for Acne Scars', hsn: '999312', gst: 0, rupees: 6000 },
  { category: 'procedure', name: 'Skin Punch Biopsy', hsn: null, gst: 0, rupees: 3000 },
  { category: 'procedure', name: 'Face PRP', hsn: '999722', gst: 18, rupees: 10000 },
  { category: 'procedure', name: 'LED Light for Active Acne', hsn: '999312', gst: 0, rupees: 1000 },
  { category: 'procedure', name: 'LED Cap for Hair Loss', hsn: '999312', gst: 0, rupees: 1000 },
  { category: 'procedure', name: 'QR 678 for Hair Fall', hsn: '999312', gst: 0, rupees: 7000 },
  { category: 'procedure', name: 'Excimer for Vitiligo (single patch)', hsn: '999312', gst: 0, rupees: 1000, unit: 'patches' },
  { category: 'procedure', name: 'Intralesional Steroid Injection for Alopecia Areata (Scalp/beard-single lesion)', hsn: null, gst: 0, rupees: 1000 },
  { category: 'procedure', name: 'Anti-aging (skin boosters, Botox, fillers, threads)', hsn: '999722', gst: 18, rupees: 20000 },
  { category: 'procedure', name: 'Dermapen for Acne Scar', hsn: '999722', gst: 0, rupees: 6000 },
  { category: 'procedure', name: 'Fractional RF for Face', hsn: '999722', gst: 18, rupees: 5000 },
  { category: 'procedure', name: 'Hydrating Masks', hsn: '999729', gst: 18, rupees: 3000 },
  { category: 'procedure', name: 'Jelly Masks', hsn: '999729', gst: 18, rupees: 3000 },
  { category: 'procedure', name: 'Medipeel', hsn: '999729', gst: 18, rupees: 5000 },
  { category: 'procedure', name: 'NB-UVB Phototherapy (single lesion)', hsn: '999312', gst: 0, rupees: 500, unit: 'lesions' },
  { category: 'procedure', name: 'RF Needling', hsn: '999722', gst: 18, rupees: 5000 },
  { category: 'procedure', name: 'RF Skin Tightening', hsn: '999722', gst: 18, rupees: 10000 },
  { category: 'procedure', name: 'RFC for Corn (single lesion)', hsn: '999312', gst: 0, rupees: 5000, unit: 'lesions' },
  { category: 'procedure', name: 'Yellow Peel', hsn: '999729', gst: 18, rupees: 5000 }
]

/** Sets up the clinic's list once. After that the administrator's changes are never touched. */
export function setClinicList(db: Database): void {
  if (getSetting(db, 'clinic_list_final')) return
  db.transaction(() => {
    db.exec("UPDATE OR IGNORE services SET name = 'PRP GFC therapy' WHERE category = 'procedure' AND name = 'PRP therapy'")
    // Rows of earlier test copies that nobody priced or booked.
    db.exec(`DELETE FROM services WHERE is_other = 0 AND base_price_paise = 0 AND active = 0
               AND id NOT IN (SELECT service_id FROM appointment_items WHERE service_id IS NOT NULL)`)
    db.exec('UPDATE services SET sort_order = 9999 WHERE is_other = 1')
    const save = db.prepare(
      `INSERT INTO services (category, name, sac_code, base_price_paise, default_tax_rate_id, default_purpose, sort_order, areas, unit)
       VALUES (@category, @name, @hsn, @price, @taxRate, @purpose, @sort, @areas, @unit)
       ON CONFLICT (category, name) DO UPDATE SET sac_code = @hsn, base_price_paise = @price, default_tax_rate_id = @taxRate,
         default_purpose = @purpose, sort_order = @sort, areas = @areas, unit = @unit, active = 1`
    )
    CLINIC_LIST.forEach((s, sort) => {
      const types = 'types' in s ? s.types : []
      const areas = types.map(({ name, rupees, unit, hsn, gst }): ServiceArea => ({
        name,
        pricePaise: rupees * 100,
        ...(unit && { unit }),
        ...(hsn && { hsn }),
        ...(gst !== undefined && { taxRateBp: gst * 100 })
      }))
      save.run({
        category: s.category,
        name: s.name,
        hsn: s.hsn,
        price: 'rupees' in s ? s.rupees * 100 : Math.min(...areas.map((a) => a.pricePaise)),
        taxRate: taxRateId(db, s.gst * 100),
        purpose: s.gst > 0 ? 'cosmetic' : 'therapeutic',
        sort,
        areas: JSON.stringify(areas),
        unit: s.unit ?? null
      })
    })
    setSetting(db, 'clinic_list_final', 'true')
  })()
}
