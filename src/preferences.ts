import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const snapshotMarker = ''

function scope(sessionId?: string): string {
  return sessionId === undefined ? 'defaults' : `session:${sessionId}`
}

export class Preferences {
  private readonly db: DatabaseSync

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(directory, 'preferences.sqlite'))
    try {
      this.db.exec(`
        PRAGMA busy_timeout = 1000;
        CREATE TABLE IF NOT EXISTS disabled (
          scope TEXT, name TEXT, PRIMARY KEY (scope, name)
        ) STRICT, WITHOUT ROWID;
      `)
      this.db.prepare('INSERT OR IGNORE INTO disabled VALUES (?, ?)').run(scope(), snapshotMarker)
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  initialize(sessionId: string): void {
    const key = scope(sessionId)
    this.db.prepare(`
      INSERT INTO disabled
      SELECT ?, name FROM disabled WHERE scope = 'defaults'
        AND NOT EXISTS (SELECT 1 FROM disabled WHERE scope = ?)
    `).run(key, key)
  }

  disabled(sessionId?: string): ReadonlySet<string> {
    const query = this.db.prepare('SELECT name FROM disabled WHERE scope = ?')
    const key = scope(sessionId)
    const rows = query.all(key)
    const result = new Set<string>()
    for (const { name } of rows) {
      if (typeof name !== 'string') throw new Error('Invalid stored skill name')
      if (name !== snapshotMarker) result.add(name)
    }
    return result
  }

  set(name: string, available: boolean, sessionId?: string): void {
    if (!name) throw new RangeError('Missing skill name')
    const sql = available
      ? 'DELETE FROM disabled WHERE scope = ? AND name = ?'
      : 'INSERT OR IGNORE INTO disabled VALUES (?, ?)'
    this.db.prepare(sql).run(scope(sessionId), name)
  }

  close(): void {
    this.db.close()
  }
}
