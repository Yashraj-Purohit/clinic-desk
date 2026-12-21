import type { Database } from '../db/open'

/** Appends to the audit trail. The table can't be edited or deleted (database triggers). */
export function audit(
  db: Database,
  entry: {
    userId: number | null
    action: string
    entity: string
    entityId?: number | null
    before?: unknown
    after?: unknown
    reason?: string | null
  }
): void {
  db.prepare('INSERT INTO audit_logs (user_id, action, entity, entity_id, before, after, reason) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    entry.userId,
    entry.action,
    entry.entity,
    entry.entityId ?? null,
    entry.before === undefined ? null : JSON.stringify(entry.before),
    entry.after === undefined ? null : JSON.stringify(entry.after),
    entry.reason ?? null
  )
}

export function getSetting(db: Database, key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function setSetting(db: Database, key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value)
}
