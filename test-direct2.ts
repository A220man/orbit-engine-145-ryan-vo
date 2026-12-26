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

// First, try plain INSERT
const insertStmt = db.prepare(
  `INSERT INTO sessions (id, adapter, worktree_hash, started_at, metadata_json) VALUES (?, 'test', ?, ?, ?)`
);
console.log('About to run plain INSERT...');
const result1 = insertStmt.run("current-session-1", Date.now(), null, JSON.stringify({}));
console.log('result1 changes:', result1.changes, 'lastInsertRowid:', result1.lastInsertRowid);

// Check if session exists
const session1 = db.prepare('SELECT * FROM sessions WHERE id = ?').get('current-session-1');
console.log('Session after plain INSERT:', session1 !== undefined);

// Now try INSERT OR IGNORE
const ignoreStmt = db.prepare(
  `INSERT OR IGNORE INTO sessions (id, adapter, worktree_hash, started_at, metadata_json) VALUES (?, 'test', ?, ?, ?)`
);
console.log('About to run INSERT OR IGNORE...');
const result2 = ignoreStmt.run("current-session-1", Date.now(), null, JSON.stringify({}));
console.log('result2 changes:', result2.changes, 'lastInsertRowid:', result2.lastInsertRowid);

// Check if session exists
const session2 = db.prepare('SELECT * FROM sessions WHERE id = ?').get('current-session-1');
console.log('Session after INSERT OR IGNORE:', session2 !== undefined);

// Try a second INSERT OR IGNORE (should be ignored now)
console.log('About to run second INSERT OR IGNORE...');
const result3 = ignoreStmt.run("current-session-1", Date.now(), null, JSON.stringify({}));
console.log('result3 changes:', result3.changes, 'lastInsertRowid:', result3.lastInsertRowid);

db.close();
rmSync(testDir, { recursive: true, force: true });
