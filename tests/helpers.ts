import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type Database } from '../src/main/db/open'
import { migrate } from '../src/main/db/migrate'
import { generateRecoveryKey } from '../src/main/db/keys'
import type { HashCost } from '../src/main/auth/password'
import type { SessionUser } from '@shared/auth'

/** Hashing cost for tests only: fast, still real argon2id. */
export const TEST_COST: HashCost = { memoryKiB: 64, iterations: 1 }

export interface TestDb {
  db: Database
  key: string
  close(): void
}

/** A fresh, encrypted, migrated database in a temporary folder. */
export function makeDb(): TestDb {
  const dir = mkdtempSync(join(tmpdir(), 'clinic-test-'))
  const key = generateRecoveryKey()
  const db = openDatabase(join(dir, 'clinic.db'), key)
  migrate(db)
  return {
    db,
    key,
    close() {
      if (db.open) db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

/** Adds a reception user directly (password hash not usable) and returns it as a session user. */
export function receptionUser(db: Database): SessionUser {
  const id = db
    .prepare("INSERT INTO users (username, full_name, password_hash, role) VALUES ('desk', 'Test Desk', 'x', 'reception')")
    .run().lastInsertRowid as number
  return { id, username: 'desk', fullName: 'Test Desk', role: 'reception' }
}

export function auditActions(db: Database): string[] {
  return (db.prepare('SELECT action FROM audit_logs ORDER BY id').all() as Array<{ action: string }>).map((r) => r.action)
}
