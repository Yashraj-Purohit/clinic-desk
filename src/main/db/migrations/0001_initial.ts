/**
 * Initial schema. Rules the database enforces on its own, whatever the app code does:
 * - money is whole paise (INTEGER); totals must add up; a discount can't exceed the price;
 * - an issued invoice and its lines can't be edited or deleted, only cancelled with a reason;
 * - payments and the audit log are append-only (refunds are negative payments);
 * - lines on an issued invoice are locked; cancelling the invoice releases them for re-billing.
 * Timestamps are UTC ISO-8601 text; dates of birth are "YYYY-MM-DD".
 */
export const sql = /* sql */ `
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name     TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  pin_hash      TEXT,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'reception')),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  failed_logins INTEGER NOT NULL DEFAULT 0 CHECK (failed_logins >= 0),
  locked_until  TEXT,
  last_login_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

-- Doctors are records on appointments and bills, not logins.
CREATE TABLE doctors (
  id              INTEGER PRIMARY KEY,
  full_name       TEXT NOT NULL,
  registration_no TEXT,
  qualifications  TEXT,
  phone           TEXT,
  active          INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE patients (
  id                  INTEGER PRIMARY KEY,
  patient_code        TEXT NOT NULL UNIQUE,
  full_name           TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  name_norm           TEXT NOT NULL,
  dob                 TEXT CHECK (dob IS NULL OR dob GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  age_at_registration INTEGER CHECK (age_at_registration IS NULL OR age_at_registration BETWEEN 0 AND 130),
  gender              TEXT NOT NULL CHECK (gender IN ('female', 'male', 'other')),
  mobile              TEXT NOT NULL,
  mobile_norm         TEXT NOT NULL CHECK (length(mobile_norm) = 10 AND mobile_norm NOT GLOB '*[^0-9]*'),
  email               TEXT,
  registered_at       TEXT NOT NULL,
  merged_into_id      INTEGER REFERENCES patients (id),
  created_by          INTEGER REFERENCES users (id),
  CHECK (dob IS NOT NULL OR age_at_registration IS NOT NULL)
) STRICT;
-- Not unique: families often share one mobile number.
CREATE INDEX patients_mobile ON patients (mobile_norm);
CREATE INDEX patients_name ON patients (name_norm);

CREATE TABLE patient_consents (
  id           INTEGER PRIMARY KEY,
  patient_id   INTEGER NOT NULL REFERENCES patients (id),
  channel      TEXT NOT NULL CHECK (channel IN ('whatsapp', 'sms')),
  granted_at   TEXT NOT NULL,
  withdrawn_at TEXT,
  method       TEXT NOT NULL CHECK (method IN ('verbal', 'written')),
  captured_by  INTEGER REFERENCES users (id)
) STRICT;
CREATE INDEX patient_consents_patient ON patient_consents (patient_id);

CREATE TABLE tax_rates (
  id             INTEGER PRIMARY KEY,
  label          TEXT NOT NULL,
  rate_bp        INTEGER NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000 AND rate_bp % 2 = 0),
  effective_from TEXT NOT NULL,
  effective_to   TEXT,
  active         INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
) STRICT;

CREATE TABLE services (
  id                  INTEGER PRIMARY KEY,
  category            TEXT NOT NULL CHECK (category IN ('consultation', 'procedure')),
  name                TEXT NOT NULL CHECK (length(trim(name)) > 0),
  sac_code            TEXT,
  base_price_paise    INTEGER NOT NULL CHECK (base_price_paise >= 0),
  default_tax_rate_id INTEGER NOT NULL REFERENCES tax_rates (id),
  default_purpose     TEXT NOT NULL CHECK (default_purpose IN ('therapeutic', 'cosmetic')),
  is_other            INTEGER NOT NULL DEFAULT 0 CHECK (is_other IN (0, 1)),
  active              INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order          INTEGER NOT NULL DEFAULT 0,
  UNIQUE (category, name)
) STRICT;

CREATE TABLE appointments (
  id            INTEGER PRIMARY KEY,
  ref_no        TEXT NOT NULL UNIQUE,
  patient_id    INTEGER NOT NULL REFERENCES patients (id),
  doctor_id     INTEGER NOT NULL REFERENCES doctors (id),
  starts_at     TEXT NOT NULL,
  duration_min  INTEGER NOT NULL DEFAULT 15 CHECK (duration_min BETWEEN 5 AND 480),
  status        TEXT NOT NULL DEFAULT 'booked'
                CHECK (status IN ('booked', 'checked_in', 'completed', 'cancelled', 'no_show')),
  remarks       TEXT,
  checked_in_at TEXT,
  completed_at  TEXT,
  cancelled_at  TEXT,
  cancel_reason TEXT,
  created_by    INTEGER REFERENCES users (id),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL)),
  CHECK (status <> 'completed' OR completed_at IS NOT NULL)
) STRICT;
CREATE INDEX appointments_starts ON appointments (starts_at);
CREATE INDEX appointments_patient ON appointments (patient_id);

-- Prices, gross and discount include GST; taxable is what is left after taking the GST out.
CREATE TABLE invoices (
  id               INTEGER PRIMARY KEY,
  invoice_no       TEXT NOT NULL UNIQUE CHECK (length(invoice_no) <= 16),
  fy               TEXT NOT NULL,
  seq              INTEGER NOT NULL UNIQUE CHECK (seq >= 1),
  appointment_id   INTEGER NOT NULL REFERENCES appointments (id),
  patient_id       INTEGER NOT NULL REFERENCES patients (id),
  doc_type         TEXT NOT NULL CHECK (doc_type IN ('bill_of_supply', 'tax_invoice', 'invoice_cum_bos')),
  patient_snapshot TEXT NOT NULL CHECK (json_valid(patient_snapshot)),
  clinic_snapshot  TEXT NOT NULL CHECK (json_valid(clinic_snapshot)),
  gross_paise      INTEGER NOT NULL CHECK (gross_paise >= 0),
  discount_paise   INTEGER NOT NULL CHECK (discount_paise BETWEEN 0 AND gross_paise),
  taxable_paise    INTEGER NOT NULL CHECK (taxable_paise = gross_paise - discount_paise - cgst_paise - sgst_paise),
  cgst_paise       INTEGER NOT NULL CHECK (cgst_paise >= 0),
  sgst_paise       INTEGER NOT NULL CHECK (sgst_paise >= 0),
  round_off_paise  INTEGER NOT NULL CHECK (round_off_paise BETWEEN -50 AND 50),
  total_paise      INTEGER NOT NULL CHECK (total_paise = taxable_paise + cgst_paise + sgst_paise + round_off_paise),
  status           TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'cancelled')),
  issued_at        TEXT NOT NULL,
  issued_by        INTEGER REFERENCES users (id),
  cancelled_at     TEXT,
  cancelled_by     INTEGER REFERENCES users (id),
  cancel_reason    TEXT,
  CHECK (status = 'issued' OR (cancelled_at IS NOT NULL AND coalesce(length(trim(cancel_reason)), 0) > 0))
) STRICT;
CREATE INDEX invoices_issued ON invoices (issued_at);
CREATE INDEX invoices_appointment ON invoices (appointment_id);

-- Working lines of a visit. Copied into invoice_lines when billed.
CREATE TABLE appointment_items (
  id               INTEGER PRIMARY KEY,
  appointment_id   INTEGER NOT NULL REFERENCES appointments (id),
  service_id       INTEGER REFERENCES services (id),
  name_snapshot    TEXT NOT NULL CHECK (length(trim(name_snapshot)) > 0),
  category         TEXT NOT NULL CHECK (category IN ('consultation', 'procedure')),
  purpose          TEXT NOT NULL CHECK (purpose IN ('therapeutic', 'cosmetic')),
  sac_snapshot     TEXT,
  qty              INTEGER NOT NULL DEFAULT 1 CHECK (qty BETWEEN 1 AND 999),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  gross_paise      INTEGER NOT NULL CHECK (gross_paise = unit_price_paise * qty),
  discount_type    TEXT CHECK (discount_type IS NULL OR discount_type IN ('pct', 'flat')),
  discount_value   INTEGER CHECK (discount_value IS NULL OR discount_value >= 0),
  discount_paise   INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise BETWEEN 0 AND gross_paise),
  taxable_paise    INTEGER NOT NULL CHECK (taxable_paise = gross_paise - discount_paise - cgst_paise - sgst_paise),
  tax_rate_bp      INTEGER NOT NULL CHECK (tax_rate_bp BETWEEN 0 AND 10000 AND tax_rate_bp % 2 = 0),
  cgst_paise       INTEGER NOT NULL CHECK (cgst_paise >= 0),
  sgst_paise       INTEGER NOT NULL CHECK (sgst_paise = cgst_paise),
  total_paise      INTEGER NOT NULL CHECK (total_paise = taxable_paise + cgst_paise + sgst_paise),
  performed        INTEGER NOT NULL DEFAULT 0 CHECK (performed IN (0, 1)),
  invoice_id       INTEGER REFERENCES invoices (id),
  created_by       INTEGER REFERENCES users (id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((discount_type IS NULL) = (discount_value IS NULL)),
  CHECK (discount_type IS NOT 'pct' OR discount_value <= 10000)
) STRICT;
CREATE INDEX appointment_items_appointment ON appointment_items (appointment_id);
CREATE INDEX appointment_items_invoice ON appointment_items (invoice_id);

-- Frozen copy of each billed line. Never changes, even if the invoice is cancelled.
CREATE TABLE invoice_lines (
  id                  INTEGER PRIMARY KEY,
  invoice_id          INTEGER NOT NULL REFERENCES invoices (id),
  line_no             INTEGER NOT NULL CHECK (line_no >= 1),
  name                TEXT NOT NULL,
  category            TEXT NOT NULL CHECK (category IN ('consultation', 'procedure')),
  purpose             TEXT NOT NULL CHECK (purpose IN ('therapeutic', 'cosmetic')),
  sac_code            TEXT,
  qty                 INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 999),
  unit_price_paise    INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  gross_paise         INTEGER NOT NULL CHECK (gross_paise = unit_price_paise * qty),
  discount_paise      INTEGER NOT NULL CHECK (discount_paise BETWEEN 0 AND gross_paise),
  taxable_paise       INTEGER NOT NULL CHECK (taxable_paise = gross_paise - discount_paise - cgst_paise - sgst_paise),
  tax_rate_bp         INTEGER NOT NULL CHECK (tax_rate_bp BETWEEN 0 AND 10000 AND tax_rate_bp % 2 = 0),
  cgst_paise          INTEGER NOT NULL CHECK (cgst_paise >= 0),
  sgst_paise          INTEGER NOT NULL CHECK (sgst_paise = cgst_paise),
  total_paise         INTEGER NOT NULL CHECK (total_paise = taxable_paise + cgst_paise + sgst_paise),
  UNIQUE (invoice_id, line_no)
) STRICT;

CREATE TABLE payments (
  id           INTEGER PRIMARY KEY,
  invoice_id   INTEGER NOT NULL REFERENCES invoices (id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise <> 0),
  method       TEXT NOT NULL CHECK (method IN ('cash', 'upi', 'card', 'other')),
  reference    TEXT,
  note         TEXT,
  received_at  TEXT NOT NULL,
  received_by  INTEGER REFERENCES users (id)
) STRICT;
CREATE INDEX payments_received ON payments (received_at);
CREATE INDEX payments_invoice ON payments (invoice_id);

CREATE TABLE notifications (
  id              INTEGER PRIMARY KEY,
  patient_id      INTEGER NOT NULL REFERENCES patients (id),
  appointment_id  INTEGER REFERENCES appointments (id),
  kind            TEXT NOT NULL CHECK (kind IN ('booked', 'reminder', 'rescheduled', 'cancelled')),
  channel         TEXT NOT NULL CHECK (channel IN ('whatsapp', 'sms')),
  template        TEXT NOT NULL,
  payload         TEXT NOT NULL CHECK (json_valid(payload)),
  provider_msg_id TEXT,
  status          TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'failed')),
  attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TEXT,
  last_error      TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;
CREATE INDEX notifications_due ON notifications (status, next_attempt_at);

CREATE TABLE audit_logs (
  id        INTEGER PRIMARY KEY,
  at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  user_id   INTEGER REFERENCES users (id),
  action    TEXT NOT NULL,
  entity    TEXT NOT NULL,
  entity_id INTEGER,
  before    TEXT CHECK (before IS NULL OR json_valid(before)),
  after     TEXT CHECK (after IS NULL OR json_valid(after)),
  reason    TEXT
) STRICT;
CREATE INDEX audit_logs_at ON audit_logs (at);
CREATE INDEX audit_logs_entity ON audit_logs (entity, entity_id);

-- Append-only tables -------------------------------------------------------
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'The audit log cannot be changed'); END;
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'The audit log cannot be changed'); END;

CREATE TRIGGER payments_no_update BEFORE UPDATE ON payments
BEGIN SELECT RAISE(ABORT, 'Payments cannot be edited; record a refund instead'); END;
CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments
BEGIN SELECT RAISE(ABORT, 'Payments cannot be deleted; record a refund instead'); END;
CREATE TRIGGER payments_only_on_issued BEFORE INSERT ON payments
WHEN (SELECT status FROM invoices WHERE id = NEW.invoice_id) IS NOT 'issued'
BEGIN SELECT RAISE(ABORT, 'Payments can only be recorded against an issued invoice'); END;

CREATE TRIGGER invoice_lines_no_update BEFORE UPDATE ON invoice_lines
BEGIN SELECT RAISE(ABORT, 'Invoice lines cannot be changed'); END;
CREATE TRIGGER invoice_lines_no_delete BEFORE DELETE ON invoice_lines
BEGIN SELECT RAISE(ABORT, 'Invoice lines cannot be deleted'); END;
CREATE TRIGGER invoice_lines_only_on_issued BEFORE INSERT ON invoice_lines
WHEN (SELECT status FROM invoices WHERE id = NEW.invoice_id) IS NOT 'issued'
BEGIN SELECT RAISE(ABORT, 'Lines can only be added to an issued invoice'); END;

-- Invoices: the only allowed change is issued → cancelled, with nothing else touched.
CREATE TRIGGER invoices_no_delete BEFORE DELETE ON invoices
BEGIN SELECT RAISE(ABORT, 'Invoices cannot be deleted; cancel them instead'); END;
CREATE TRIGGER invoices_only_cancel BEFORE UPDATE ON invoices
WHEN NOT (
  OLD.status = 'issued' AND NEW.status = 'cancelled'
  AND NEW.invoice_no IS OLD.invoice_no AND NEW.fy IS OLD.fy AND NEW.seq IS OLD.seq
  AND NEW.appointment_id IS OLD.appointment_id AND NEW.patient_id IS OLD.patient_id
  AND NEW.doc_type IS OLD.doc_type AND NEW.patient_snapshot IS OLD.patient_snapshot
  AND NEW.clinic_snapshot IS OLD.clinic_snapshot
  AND NEW.gross_paise IS OLD.gross_paise AND NEW.discount_paise IS OLD.discount_paise
  AND NEW.taxable_paise IS OLD.taxable_paise AND NEW.cgst_paise IS OLD.cgst_paise
  AND NEW.sgst_paise IS OLD.sgst_paise AND NEW.round_off_paise IS OLD.round_off_paise
  AND NEW.total_paise IS OLD.total_paise AND NEW.issued_at IS OLD.issued_at
  AND NEW.issued_by IS OLD.issued_by
)
BEGIN SELECT RAISE(ABORT, 'An issued invoice cannot be edited; cancel it and issue a new one'); END;

-- Visit lines are locked while their invoice is issued.
CREATE TRIGGER appointment_items_locked_update BEFORE UPDATE ON appointment_items
WHEN OLD.invoice_id IS NOT NULL
 AND (SELECT status FROM invoices WHERE id = OLD.invoice_id) = 'issued'
BEGIN SELECT RAISE(ABORT, 'This line is on an issued invoice and cannot be changed'); END;
CREATE TRIGGER appointment_items_locked_delete BEFORE DELETE ON appointment_items
WHEN OLD.invoice_id IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'A line that has been billed cannot be deleted'); END;
`
