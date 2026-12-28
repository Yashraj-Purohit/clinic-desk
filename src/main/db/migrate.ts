import type { Database } from './open'
import { sql as initial } from './migrations/0001_initial'
import { sql as serviceAreas } from './migrations/0002_service_areas'
import { sql as serviceUnit } from './migrations/0003_service_unit'

export interface Migration {
  version: number
  name: string
  sql: string
}

/** Append new migrations at the end. Never edit one that has shipped. */
export const MIGRATIONS: Migration[] = [
  { version: 1, name: 'initial', sql: initial },
  { version: 2, name: 'service_areas', sql: serviceAreas },
  { version: 3, name: 'service_unit', sql: serviceUnit }
]

export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version

export class SchemaTooNewError extends Error {
  constructor(found: number) {
    super(
      `This data was saved by a newer version of the app (schema ${found}, this app knows ${LATEST_VERSION}). Install the latest version.`
    )
    this.name = 'SchemaTooNewError'
  }
}

export function schemaVersion(db: Database): number {
  return db.pragma('user_version', { simple: true }) as number
}

/** Brings the database up to date. Each step runs in its own transaction. Returns versions applied. */
export function migrate(db: Database): number[] {
  const current = schemaVersion(db)
  if (current > LATEST_VERSION) throw new SchemaTooNewError(current)
  const applied: number[] = []
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue
    db.transaction(() => {
      db.exec(migration.sql)
      db.pragma(`user_version = ${migration.version}`)
    })()
    applied.push(migration.version)
  }
  return applied
}
