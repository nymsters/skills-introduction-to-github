// The study-notes database: SQLite, hosted on Turso in production (Vercel's
// own disk is wiped between requests), or a local file while developing.

import { createClient, type Client } from "@libsql/client";

let client: Client | null = null;
let ready: Promise<void> | null = null;

function databaseUrl(): string | null {
  const url = (process.env.TURSO_DATABASE_URL ?? "").trim();
  if (url) return url;
  // Local development: a file next to the app. Never in production.
  return process.env.NODE_ENV === "production" ? null : "file:local.db";
}

/** Whether memory is switched on (a database is configured). */
export function memoryEnabled(): boolean {
  return databaseUrl() !== null;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT 'owner',
    started_at TEXT NOT NULL,
    ended_at TEXT,
    end_reason TEXT,
    summary TEXT,
    observations TEXT,
    open_questions TEXT,
    summary_status TEXT NOT NULL DEFAULT 'open'
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_started ON sessions (user_id, started_at)`,
  `CREATE TABLE IF NOT EXISTS messages (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    speaker TEXT NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (session_id, seq)
  )`,
  `CREATE TABLE IF NOT EXISTS passages (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    book TEXT NOT NULL,
    chapter INTEGER NOT NULL,
    verse_start INTEGER,
    verse_end INTEGER,
    reference TEXT NOT NULL,
    source TEXT NOT NULL,
    UNIQUE (session_id, reference)
  )`,
  `CREATE INDEX IF NOT EXISTS passages_book_chapter ON passages (book, chapter)`,
];

/** The database, with its tables created on first use. Null when memory is off. */
export async function db(): Promise<Client | null> {
  const url = databaseUrl();
  if (!url) return null;
  if (!client) {
    client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined });
    ready = client.batch(SCHEMA, "write").then(() => undefined);
    ready.catch(() => {
      // Let the next request try again.
      client = null;
      ready = null;
    });
  }
  await ready;
  return client;
}
