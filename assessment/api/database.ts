import { Injectable, type OnModuleDestroy } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { config } from './config'
import { Vault } from './crypto'

type Row = Record<string, unknown>
/** Append only. PRAGMA user_version records how many have run. */
const migrations: ((db: DatabaseSync, vault: Vault) => void)[] = [
  db => db.exec(`
    CREATE TABLE IF NOT EXISTS invitations (digest BLOB PRIMARY KEY, candidate TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY, candidate TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER,
      status TEXT NOT NULL DEFAULT 'active', reason TEXT, result TEXT
    );
    CREATE TABLE IF NOT EXISTS answers (
      attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
      position INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (attempt_id, position)
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
      at INTEGER NOT NULL, position INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL, photo TEXT
    );`),
  (db, vault) => {
    const invitations = db.prepare('SELECT digest, candidate, expires_at FROM invitations').all() as Row[]
    const events = db.prepare('SELECT * FROM events').all() as Row[]
    const answers = db.prepare('SELECT * FROM answers').all() as Row[]
    db.exec(`
      DROP TABLE invitations; DROP TABLE events; DROP TABLE answers;
      CREATE TABLE invitations (
        id TEXT PRIMARY KEY, digest BLOB NOT NULL UNIQUE, candidate TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
        settings TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, sent_at INTEGER, revoked_at INTEGER,
        verified INTEGER NOT NULL DEFAULT 0, code_digest BLOB, code_expires INTEGER, code_tries INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      ALTER TABLE attempts ADD COLUMN invitation_id TEXT REFERENCES invitations(id) ON DELETE SET NULL;
      ALTER TABLE attempts ADD COLUMN email TEXT NOT NULL DEFAULT '';
      ALTER TABLE attempts ADD COLUMN key_digest BLOB;
      ALTER TABLE attempts ADD COLUMN report_digest BLOB;
      ALTER TABLE attempts ADD COLUMN state TEXT;
      ALTER TABLE attempts ADD COLUMN report TEXT;
      CREATE UNIQUE INDEX attempts_invitation ON attempts(invitation_id);
      CREATE INDEX attempts_email ON attempts(email);
      CREATE INDEX attempts_report ON attempts(report_digest);
      CREATE TABLE answers (
        attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE, position INTEGER NOT NULL,
        task TEXT NOT NULL, value BLOB, credit REAL, correct TEXT, PRIMARY KEY (attempt_id, position)
      ) STRICT;
      CREATE TABLE events (
        id INTEGER PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
        at INTEGER NOT NULL, position INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT, duration INTEGER, confidence REAL,
        photo BLOB, decision TEXT NOT NULL DEFAULT 'unreviewed'
      ) STRICT;
      CREATE INDEX events_attempt ON events(attempt_id);
      CREATE TABLE sessions (digest BLOB PRIMARY KEY, expires_at INTEGER NOT NULL) STRICT;
      CREATE TABLE emails (
        id TEXT PRIMARY KEY, attempt_id TEXT REFERENCES attempts(id) ON DELETE CASCADE, kind TEXT NOT NULL,
        message BLOB, created_at INTEGER NOT NULL, next_try INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, sent_at INTEGER, error TEXT
      ) STRICT;
      CREATE TABLE items (id TEXT PRIMARY KEY, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', created_at INTEGER NOT NULL) STRICT;
    `)
    const settings = JSON.stringify({ extraTime: 1, verifyEmail: false, camera: true })
    for (const row of invitations) {
      db.prepare('INSERT INTO invitations (id, digest, candidate, settings, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), row.digest as Uint8Array, String(row.candidate), settings, Date.now(), Number(row.expires_at))
    }
    for (const row of answers) {
      const { task, value, credit } = JSON.parse(String(row.payload))
      db.prepare('INSERT INTO answers (attempt_id, position, task, value, credit) VALUES (?, ?, ?, ?, ?)')
        .run(String(row.attempt_id), Number(row.position), JSON.stringify(task), vault.seal(JSON.stringify(value)), credit ?? null)
    }
    for (const row of events) {
      const gaze = row.kind === 'gaze'
      db.prepare('INSERT INTO events (attempt_id, at, position, kind, detail, photo) VALUES (?, ?, ?, ?, ?, ?)')
        .run(String(row.attempt_id), Number(row.at), Number(row.position), gaze ? 'looked-away' : 'clipboard', String(row.detail),
          row.photo ? vault.seal(String(row.photo)) : null)
    }
  },
]

@Injectable()
export class Database implements OnModuleDestroy {
  readonly vault = new Vault(config.dataKey)
  readonly db: DatabaseSync

  constructor() {
    if (config.database !== ':memory:') mkdirSync(dirname(config.database), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(config.database)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 3000;')
    const done = Number(this.get('PRAGMA user_version')?.user_version)
    // Foreign keys stay off while tables are rebuilt.
    this.db.exec('PRAGMA foreign_keys = OFF')
    for (const [index, migrate] of migrations.entries()) {
      if (index < done) continue
      this.transaction(() => {
        migrate(this.db, this.vault)
        this.db.exec('PRAGMA user_version = ' + (index + 1))
      })
    }
    this.db.exec('PRAGMA foreign_keys = ON')
  }

  onModuleDestroy() { this.db.close() }
  get(sql: string, ...values: SQLInputValue[]) { return this.db.prepare(sql).get(...values) as Row | undefined }
  all(sql: string, ...values: SQLInputValue[]) { return this.db.prepare(sql).all(...values) as Row[] }
  run(sql: string, ...values: SQLInputValue[]) { return Number(this.db.prepare(sql).run(...values).changes) }

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
}
