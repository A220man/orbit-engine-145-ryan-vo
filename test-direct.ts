import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';

const testDir = join(tmpdir(), `test-session-${Date.now()}`);
mkdirSync(testDir, { recursive: true });
const db = new Database(join(testDir, 'sessions.db'));

// Enable foreign keys
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

// Create the schema
db.exec(`
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  adapter TEXT NOT NULL,
  worktree_hash TEXT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  metadata_json TEXT
);
CREATE TABLE IF NOT EXISTS session_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  type TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  tokens_estimate INTEGER
);
`);

// The INSERT OR IGNORE
const createStmt = db.prepare(
  `INSERT OR IGNORE INTO sessions (id, adapter, worktree_hash, started_at, metadata_json) VALUES (?, ?, ?, ?, ?)`
);
console.log('About to run INSERT OR IGNORE...');
const result = createStmt.run("current-session", null, null, Date.now(), JSON.stringify({}));
console.log('result:', result);
console.log('lastInsertRowid:', result.lastInsertRowid);

// Check if session exists
const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get('current-session');
console.log('Session after insert:', session);

// Try recordEvent-like insert
try {
  const eventStmt = db.prepare(
    `INSERT INTO session_events (session_id, type, timestamp, payload_json, tokens_estimate) VALUES (?, ?, ?, ?, ?)`
  );
  eventStmt.run("current-session", "test", Date.now(), JSON.stringify({}), null);
  console.log('Event insert succeeded');
} catch (e: any) {
  console.error('Event insert error:', e.message);
}

db.close();
rmSync(testDir, { recursive: true, force: true });
console.log('Done!');
