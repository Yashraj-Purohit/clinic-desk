import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, WrongKeyError, type Database } from '../src/main/db/open'
import { LATEST_VERSION, migrate, schemaVersion, SchemaTooNewError } from '../src/main/db/migrate'
import { generateRecoveryKey } from '../src/main/db/keys'
import { computeLine } from '@shared/gst'

let dir: string
let file: string
let key: string
let db: Database

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clinic-db-'))
  file = join(dir, 'clinic.db')
  key = generateRecoveryKey()
  db = openDatabase(file, key)
  migrate(db)
})

afterEach(() => {
  if (db.open) db.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Minimal fixture: one user, doctor, patient, tax rates, service and a completed appointment. */
function fixture() {
  db.exec(`
    INSERT INTO users (id, username, full_name, password_hash, role) VALUES (1, 'manager', 'Test Manager', 'x', 'reception');
    INSERT INTO doctors (id, full_name) VALUES (1, 'Dr Test');
    INSERT INTO patients (id, patient_code, full_name, name_norm, age_at_registration, gender, mobile, mobile_norm, registered_at)
      VALUES (1, 'DC-000001', 'Test Patient', 'test patient', 30, 'female', '55000 00001', '5500000001', '2026-12-21T04:00:00Z');
    INSERT INTO tax_rates (id, label, rate_bp, effective_from) VALUES (1, 'Exempt', 0, '2025-09-22'), (2, 'Cosmetic', 500, '2025-09-22');
    INSERT INTO services (id, category, name, base_price_paise, default_tax_rate_id, default_purpose)
      VALUES (1, 'procedure', 'Chemical peeling', 200000, 2, 'cosmetic');
    INSERT INTO appointments (id, ref_no, patient_id, doctor_id, starts_at, status, completed_at)
      VALUES (1, 'A-261221-001', 1, 1, '2026-12-21T05:00:00Z', 'completed', '2026-12-21T05:20:00Z');
  `)
}

function insertItem(amounts = computeLine({ unitPricePaise: 200000, qty: 1, discount: { type: 'pct', bp: 1000 }, taxRateBp: 500 })) {
  return db
    .prepare(
      `INSERT INTO appointment_items (appointment_id, service_id, name_snapshot, category, purpose, qty, unit_price_paise,
         gross_paise, discount_type, discount_value, discount_paise, taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise)
       VALUES (1, 1, 'Chemical peeling', 'procedure', 'cosmetic', 1, 200000, ?, 'pct', 1000, ?, ?, 500, ?, ?, ?)`
    )
    .run(amounts.grossPaise, amounts.discountPaise, amounts.taxablePaise, amounts.cgstPaise, amounts.sgstPaise, amounts.totalPaise)
    .lastInsertRowid as number
}

function issueInvoice(itemId: number): number {
  const id = db
    .prepare(
      `INSERT INTO invoices (invoice_no, fy, seq, appointment_id, patient_id, doc_type, patient_snapshot, clinic_snapshot,
         gross_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise, round_off_paise, total_paise, issued_at, issued_by)
       VALUES ('DC/2026-27/00001', '2026-27', 1, 1, 1, 'tax_invoice', '{}', '{}', 200000, 20000, 180000, 4500, 4500, 0, 189000,
         '2026-12-21T05:30:00Z', 1)`
    )
    .run().lastInsertRowid as number
  db.prepare('UPDATE appointment_items SET invoice_id = ? WHERE id = ?').run(id, itemId)
  db.prepare(
    `INSERT INTO invoice_lines (invoice_id, appointment_item_id, line_no, name, category, purpose, qty, unit_price_paise,
       gross_paise, discount_paise, taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise)
     VALUES (?, ?, 1, 'Chemical peeling', 'procedure', 'cosmetic', 1, 200000, 200000, 20000, 180000, 500, 4500, 4500, 189000)`
  ).run(id, itemId)
  return id
}

describe('encryption', () => {
  it('stores nothing readable on disk', () => {
    fixture()
    db.close()
    const bytes = readFileSync(file)
    expect(bytes.subarray(0, 15).toString('latin1')).not.toBe('SQLite format 3')
    expect(bytes.includes(Buffer.from('Test Patient'))).toBe(false)
  })

  it('refuses the wrong key and opens with the right one', () => {
    fixture()
    db.close()
    expect(() => openDatabase(file, generateRecoveryKey())).toThrow(WrongKeyError)
    db = openDatabase(file, key)
    expect(db.prepare('SELECT full_name FROM patients').get()).toEqual({ full_name: 'Test Patient' })
  })

  it('turns on foreign keys, WAL and full sync', () => {
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1)
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(db.pragma('synchronous', { simple: true })).toBe(2)
  })
})

describe('migrations', () => {
  it('reaches the latest version and is safe to run twice', () => {
    expect(schemaVersion(db)).toBe(LATEST_VERSION)
    expect(migrate(db)).toEqual([])
  })

  it('refuses data from a newer app version', () => {
    db.pragma(`user_version = ${LATEST_VERSION + 1}`)
    expect(() => migrate(db)).toThrow(SchemaTooNewError)
  })
})

describe('rules the database enforces', () => {
  beforeEach(fixture)

  it('refuses a discount bigger than the price', () => {
    expect(() =>
      db.exec(`INSERT INTO appointment_items (appointment_id, name_snapshot, category, purpose, unit_price_paise, gross_paise,
          discount_type, discount_value, discount_paise, taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise)
        VALUES (1, 'X', 'procedure', 'cosmetic', 1000, 1000, 'flat', 2000, 2000, -1000, 0, 0, 0, -1000)`)
    ).toThrow(/CHECK constraint failed/)
  })

  it('refuses line totals that do not add up', () => {
    expect(() =>
      db.exec(`INSERT INTO appointment_items (appointment_id, name_snapshot, category, purpose, unit_price_paise, gross_paise,
          discount_paise, taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise)
        VALUES (1, 'X', 'procedure', 'cosmetic', 1000, 1000, 0, 1000, 500, 25, 25, 1049)`)
    ).toThrow(/CHECK constraint failed/)
  })

  it('refuses a patient with neither date of birth nor age', () => {
    expect(() =>
      db.exec(`INSERT INTO patients (patient_code, full_name, name_norm, gender, mobile, mobile_norm, registered_at)
        VALUES ('DC-000002', 'No Age', 'no age', 'male', '5500000002', '5500000002', '2026-12-21T04:00:00Z')`)
    ).toThrow(/CHECK constraint failed/)
  })

  it('allows two patients to share a mobile number', () => {
    db.exec(`INSERT INTO patients (patient_code, full_name, name_norm, age_at_registration, gender, mobile, mobile_norm, registered_at)
      VALUES ('DC-000002', 'Family Member', 'family member', 8, 'male', '5500000001', '5500000001', '2026-12-21T04:00:00Z')`)
    expect(db.prepare("SELECT count(*) n FROM patients WHERE mobile_norm = '5500000001'").get()).toEqual({ n: 2 })
  })

  it('locks an issued invoice, its lines and its visit lines', () => {
    const itemId = insertItem()
    const invoiceId = issueInvoice(itemId)
    expect(() => db.prepare('UPDATE invoices SET total_paise = 1 WHERE id = ?').run(invoiceId)).toThrow(/cannot be edited/)
    expect(() => db.prepare('DELETE FROM invoices WHERE id = ?').run(invoiceId)).toThrow(/cannot be deleted/)
    expect(() => db.prepare('UPDATE invoice_lines SET qty = 2').run()).toThrow(/cannot be changed/)
    expect(() => db.prepare('UPDATE appointment_items SET discount_paise = 0 WHERE id = ?').run(itemId)).toThrow(/issued invoice/)
    expect(() => db.prepare('DELETE FROM appointment_items WHERE id = ?').run(itemId)).toThrow(/cannot be deleted/)
  })

  it('cancels an invoice only with a reason, keeps its lines, and frees the visit lines', () => {
    const itemId = insertItem()
    const invoiceId = issueInvoice(itemId)
    expect(() =>
      db.prepare("UPDATE invoices SET status = 'cancelled', cancelled_at = '2026-12-21T06:00:00Z' WHERE id = ?").run(invoiceId)
    ).toThrow(/CHECK constraint failed/)
    db.prepare(
      "UPDATE invoices SET status = 'cancelled', cancelled_at = '2026-12-21T06:00:00Z', cancelled_by = 1, cancel_reason = 'Wrong discount' WHERE id = ?"
    ).run(invoiceId)
    expect(() => db.prepare("UPDATE invoices SET status = 'issued' WHERE id = ?").run(invoiceId)).toThrow(/cannot be edited/)
    db.prepare('UPDATE appointment_items SET invoice_id = NULL WHERE id = ?').run(itemId)
    expect(db.prepare('SELECT count(*) n FROM invoice_lines WHERE invoice_id = ?').get(invoiceId)).toEqual({ n: 1 })
  })

  it('takes payments only on issued invoices, and never edits them', () => {
    const invoiceId = issueInvoice(insertItem())
    db.prepare("INSERT INTO payments (invoice_id, amount_paise, method, received_at) VALUES (?, 189000, 'upi', '2026-12-21T05:31:00Z')").run(invoiceId)
    expect(() => db.prepare('UPDATE payments SET amount_paise = 1').run()).toThrow(/refund/)
    expect(() => db.prepare('DELETE FROM payments').run()).toThrow(/refund/)
    expect(() => db.prepare("INSERT INTO payments (invoice_id, amount_paise, method, received_at) VALUES (?, 0, 'cash', 'x')").run(invoiceId)).toThrow(
      /CHECK constraint failed/
    )
    db.prepare("UPDATE invoices SET status = 'cancelled', cancelled_at = 'x', cancel_reason = 'Test' WHERE id = ?").run(invoiceId)
    expect(() =>
      db.prepare("INSERT INTO payments (invoice_id, amount_paise, method, received_at) VALUES (?, 100, 'cash', 'x')").run(invoiceId)
    ).toThrow(/issued invoice/)
  })

  it('keeps invoice numbers unique within a financial year', () => {
    issueInvoice(insertItem())
    expect(() =>
      db.exec(`INSERT INTO invoices (invoice_no, fy, seq, appointment_id, patient_id, doc_type, patient_snapshot, clinic_snapshot,
          gross_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise, round_off_paise, total_paise, issued_at)
        VALUES ('DC/2026-27/X', '2026-27', 1, 1, 1, 'bill_of_supply', '{}', '{}', 0, 0, 0, 0, 0, 0, 0, 'x')`)
    ).toThrow(/UNIQUE constraint failed/)
  })

  it('makes the audit log append-only', () => {
    db.exec("INSERT INTO audit_logs (user_id, action, entity, entity_id, after) VALUES (1, 'price.change', 'service', 1, '{\"price\":250000}')")
    expect(() => db.exec("UPDATE audit_logs SET action = 'x'")).toThrow(/audit log cannot be changed/)
    expect(() => db.exec('DELETE FROM audit_logs')).toThrow(/audit log cannot be changed/)
  })

  it('enforces foreign keys', () => {
    expect(() =>
      db.exec("INSERT INTO appointments (ref_no, patient_id, doctor_id, starts_at) VALUES ('A-1', 999, 1, '2026-12-21T05:00:00Z')")
    ).toThrow(/FOREIGN KEY constraint failed/)
  })
})
