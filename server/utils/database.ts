import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

let database: DatabaseSync | null = null

export function databasePath() {
  const explicit = (process.env.CUBEFLOW_DB_PATH || '').trim()
  if (explicit) return resolve(explicit)
  const legacyDirectory = (process.env.CUBEFLOW_AUTH_DIR || '').trim()
  return resolve(legacyDirectory ? join(legacyDirectory, 'cubeflow.sqlite') : join(process.cwd(), '.data', 'cubeflow.sqlite'))
}

export function cubeflowDatabase() {
  if (database) return database
  const path = databasePath()
  mkdirSync(dirname(path), { recursive: true })
  database = new DatabaseSync(path)
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS races (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS race_queue (
      slot INTEGER PRIMARY KEY CHECK (slot = 1),
      race_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS race_submissions (
      race_id TEXT NOT NULL,
      round INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      time_ms INTEGER NOT NULL,
      submitted_at TEXT NOT NULL,
      PRIMARY KEY (race_id, round, user_id)
    ) STRICT;
  `)
  return database
}
