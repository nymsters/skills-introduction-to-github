// Conversation memory: saving transcripts, tagging passages, and reading back
// the notes from earlier sessions.

import { randomUUID } from "node:crypto";
import type { InValue } from "@libsql/client";
import { db } from "./db";
import { findReferences, formatTag, parseReference, type PassageTag } from "./references";
import { stripPhoneNumbers, summariesEnabled, writeStudyNotes } from "./summarize";

const USER = "owner";
export const MAX_MESSAGES = 600;
const MAX_MESSAGE_CHARS = 4000;

export type Speaker = "you" | "persona";
export type MessageInput = { speaker: Speaker; text: string };

export type SessionSummary = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  summary: string | null;
  observations: string[];
  openQuestions: string[];
  status: string;
  passages: string[];
};

export type SessionDetail = SessionSummary & { messages: MessageInput[] };

export function isSessionId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/.test(value);
}

/** Validates messages sent from the browser. */
export function parseMessages(value: unknown): MessageInput[] | null {
  if (!Array.isArray(value)) return null;
  const messages: MessageInput[] = [];
  for (const item of value.slice(0, MAX_MESSAGES)) {
    const { speaker, text } = (item ?? {}) as Record<string, unknown>;
    if ((speaker !== "you" && speaker !== "persona") || typeof text !== "string") return null;
    const trimmed = text.trim();
    if (trimmed) messages.push({ speaker, text: trimmed.slice(0, MAX_MESSAGE_CHARS) });
  }
  return messages;
}

function list(json: unknown): string[] {
  try {
    const parsed = JSON.parse(String(json ?? "[]"));
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function createSession(): Promise<string | null> {
  const client = await db();
  if (!client) return null;
  const id = randomUUID();
  await client.execute({
    sql: "INSERT INTO sessions (id, user_id, started_at) VALUES (?, ?, ?)",
    args: [id, USER, new Date().toISOString()],
  });
  return id;
}

async function sessionExists(id: string): Promise<boolean> {
  const client = await db();
  if (!client) return false;
  const result = await client.execute({ sql: "SELECT 1 FROM sessions WHERE id = ? AND user_id = ?", args: [id, USER] });
  return result.rows.length > 0;
}

/** Replaces the saved transcript with the latest one from the browser. */
export async function saveMessages(id: string, messages: MessageInput[]): Promise<boolean> {
  const client = await db();
  if (!client || !(await sessionExists(id))) return false;
  await client.batch(
    [
      { sql: "DELETE FROM messages WHERE session_id = ?", args: [id] },
      ...messages.map((m, seq) => ({
        sql: "INSERT INTO messages (session_id, seq, speaker, text) VALUES (?, ?, ?, ?)",
        args: [id, seq, m.speaker, m.text] as InValue[],
      })),
    ],
    "write",
  );
  return true;
}

export async function tagPassages(id: string, tags: PassageTag[], source: "lookup" | "transcript" | "summary"): Promise<void> {
  const client = await db();
  if (!client || tags.length === 0) return;
  await client.batch(
    tags.map((tag) => ({
      sql: `INSERT OR IGNORE INTO passages (session_id, book, chapter, verse_start, verse_end, reference, source)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [id, tag.book, tag.chapter, tag.verseStart, tag.verseEnd, formatTag(tag), source],
    })),
    "write",
  );
}

/** Records a passage the persona looked up during a session. */
export async function recordLookup(id: string, reference: string): Promise<void> {
  const tag = parseReference(reference);
  if (tag && (await sessionExists(id))) await tagPassages(id, [tag], "lookup");
}

/** Marks the session finished, tags passages from the transcript, and writes the notes. */
export async function endSession(id: string, reason: string): Promise<SessionSummary | null> {
  const client = await db();
  if (!client || !(await sessionExists(id))) return null;
  await client.execute({
    sql: `UPDATE sessions SET ended_at = COALESCE(ended_at, ?), end_reason = COALESCE(end_reason, ?),
          summary_status = CASE WHEN summary_status = 'open' THEN 'pending' ELSE summary_status END
          WHERE id = ?`,
    args: [new Date().toISOString(), reason.slice(0, 40), id],
  });
  await summarizeSession(id);
  return getSession(id);
}

/** Writes notes for one ended session. Safe to call again: it skips finished ones. */
async function summarizeSession(id: string): Promise<void> {
  const client = await db();
  if (!client) return;
  const result = await client.execute({ sql: "SELECT speaker, text FROM messages WHERE session_id = ? ORDER BY seq", args: [id] });
  const messages = result.rows.map((row) => ({ speaker: String(row.speaker), text: String(row.text) }));
  await tagPassages(id, findReferences(messages.map((m) => m.text).join("\n")), "transcript");

  const yourWords = messages.filter((m) => m.speaker === "you").map((m) => m.text).join(" ");
  if (messages.length < 3 || yourWords.length < 40) {
    await client.execute({ sql: "UPDATE sessions SET summary_status = 'too_short' WHERE id = ?", args: [id] });
    return;
  }
  if (!summariesEnabled()) return; // Stays 'pending' until a key is added.

  const transcript = messages.map((m) => `${m.speaker === "you" ? "You" : "Partner"}: ${m.text}`).join("\n");
  try {
    const notes = await writeStudyNotes(transcript);
    await client.execute({
      sql: `UPDATE sessions SET summary = ?, observations = ?, open_questions = ?, summary_status = 'done' WHERE id = ?`,
      args: [notes.summary, JSON.stringify(notes.observations), JSON.stringify(notes.open_questions), id],
    });
    await tagPassages(id, notes.passages.flatMap((p) => parseReference(p) ?? []), "summary");
  } catch (error) {
    console.error(`Couldn't write the notes for session ${id}:`, error);
    await client.execute({ sql: "UPDATE sessions SET summary_status = 'failed' WHERE id = ?", args: [id] });
  }
}

/**
 * Catches up on sessions whose notes were never written: the browser closed
 * mid-call, the key wasn't set yet, or Claude was unavailable.
 */
export async function catchUpSummaries(limit = 2): Promise<void> {
  const client = await db();
  if (!client || !summariesEnabled()) return;
  const stale = new Date(Date.now() - 45 * 60 * 1000).toISOString();
  const result = await client.execute({
    sql: `SELECT id FROM sessions WHERE user_id = ? AND (summary_status = 'pending'
          OR (summary_status = 'open' AND started_at < ?)) ORDER BY started_at DESC LIMIT ?`,
    args: [USER, stale, limit],
  });
  for (const row of result.rows) {
    const id = String(row.id);
    await client.execute({
      sql: "UPDATE sessions SET ended_at = COALESCE(ended_at, started_at), end_reason = COALESCE(end_reason, 'closed') WHERE id = ?",
      args: [id],
    });
    await summarizeSession(id);
  }
}

function toSummary(row: Record<string, unknown>, passages: string[]): SessionSummary {
  return {
    id: String(row.id),
    startedAt: String(row.started_at),
    endedAt: row.ended_at ? String(row.ended_at) : null,
    summary: row.summary ? String(row.summary) : null,
    observations: list(row.observations),
    openQuestions: list(row.open_questions),
    status: String(row.summary_status),
    passages,
  };
}

async function passagesFor(ids: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  const client = await db();
  if (!client || ids.length === 0) return map;
  const result = await client.execute({
    sql: `SELECT session_id, reference FROM passages WHERE session_id IN (${ids.map(() => "?").join(",")})
          ORDER BY book, chapter, verse_start`,
    args: ids,
  });
  for (const row of result.rows) {
    const id = String(row.session_id);
    map.set(id, [...(map.get(id) ?? []), String(row.reference)]);
  }
  return map;
}

/** Sessions newest first, without transcripts. */
export async function listSessions(limit = 50): Promise<SessionSummary[]> {
  const client = await db();
  if (!client) return [];
  const result = await client.execute({
    sql: "SELECT * FROM sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT ?",
    args: [USER, limit],
  });
  const passages = await passagesFor(result.rows.map((row) => String(row.id)));
  return result.rows.map((row) => toSummary(row, passages.get(String(row.id)) ?? []));
}

export async function getSession(id: string): Promise<SessionDetail | null> {
  const client = await db();
  if (!client) return null;
  const result = await client.execute({ sql: "SELECT * FROM sessions WHERE id = ? AND user_id = ?", args: [id, USER] });
  const row = result.rows[0];
  if (!row) return null;
  const messages = await client.execute({ sql: "SELECT speaker, text FROM messages WHERE session_id = ? ORDER BY seq", args: [id] });
  const passages = await passagesFor([id]);
  return {
    ...toSummary(row, passages.get(id) ?? []),
    messages: messages.rows.map((m) => ({ speaker: String(m.speaker) as Speaker, text: String(m.text) })),
  };
}

/** Sessions with notes that touched the same book and chapter as a reference. */
export async function sessionsAbout(reference: string, excludeId?: string, limit = 3): Promise<SessionSummary[]> {
  const client = await db();
  const tag = parseReference(reference);
  if (!client || !tag) return [];
  const result = await client.execute({
    sql: `SELECT DISTINCT s.* FROM sessions s JOIN passages p ON p.session_id = s.id
          WHERE s.user_id = ? AND p.book = ? AND p.chapter = ? AND s.id != ? AND s.summary_status = 'done'
          ORDER BY s.started_at DESC LIMIT ?`,
    args: [USER, tag.book, tag.chapter, excludeId ?? "", limit],
  });
  const passages = await passagesFor(result.rows.map((row) => String(row.id)));
  return result.rows.map((row) => toSummary(row, passages.get(String(row.id)) ?? []));
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** One session's notes as a short paragraph for the persona. */
export function notesText(session: SessionSummary): string {
  const parts = [`On ${day(session.startedAt)}${session.passages.length ? ` (${session.passages.slice(0, 4).join(", ")})` : ""}: ${session.summary ?? ""}`];
  if (session.observations.length) parts.push(`Noticed: ${session.observations.slice(0, 3).join(" ")}`);
  if (session.openQuestions.length) parts.push(`Left open: ${session.openQuestions.slice(0, 3).join(" ")}`);
  return stripPhoneNumbers(parts.join(" "));
}

/** Fits notes into the persona's limit, dropping the oldest first. */
export function fitNotes(heading: string, sessions: SessionSummary[], maxChars: number): string {
  let text = heading;
  for (const session of sessions) {
    const next = `${text}\n- ${notesText(session)}`;
    if (next.length > maxChars) break;
    text = next;
  }
  return text === heading ? "" : text;
}

/** The most recent sessions with notes, for the start of a conversation. */
export async function recentNotes(limit = 3): Promise<SessionSummary[]> {
  const client = await db();
  if (!client) return [];
  const result = await client.execute({
    sql: "SELECT * FROM sessions WHERE user_id = ? AND summary_status = 'done' ORDER BY started_at DESC LIMIT ?",
    args: [USER, limit],
  });
  const passages = await passagesFor(result.rows.map((row) => String(row.id)));
  return result.rows.map((row) => toSummary(row, passages.get(String(row.id)) ?? []));
}
