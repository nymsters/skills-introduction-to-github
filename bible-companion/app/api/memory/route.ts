// GET: notes from earlier sessions for the persona.
//   ?scope=recent                -> the latest sessions, for the start of a call
//   ?scope=passage&reference=... -> sessions about the same book and chapter
//   ?scope=list                  -> a short spoken list of past sessions

import { checkAccess } from "@/lib/access";
import { memoryEnabled } from "@/lib/db";
import { catchUpSummaries, fitNotes, isSessionId, listSessions, recentNotes, sessionsAbout } from "@/lib/memory";

export const maxDuration = 60;

/** Nuance's append() takes at most 2000 characters. */
const MAX_CHARS = 1900;

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}

export async function GET(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  if (!memoryEnabled()) return Response.json({ enabled: false, notes: "" });

  const params = new URL(request.url).searchParams;
  const scope = params.get("scope") ?? "recent";
  const current = params.get("sessionId");
  const exclude = isSessionId(current) ? current : undefined;

  try {
    if (scope === "passage") {
      const reference = (params.get("reference") ?? "").slice(0, 80);
      const sessions = await sessionsAbout(reference, exclude);
      return Response.json({
        enabled: true,
        notes:
          fitNotes(`Notes from earlier sessions on this part of ${reference}:`, sessions, MAX_CHARS) ||
          `There are no notes yet from earlier sessions on ${reference}.`,
      });
    }

    if (scope === "list") {
      const sessions = (await listSessions(10)).filter((s) => s.id !== exclude && s.status !== "too_short");
      if (sessions.length === 0) return Response.json({ enabled: true, notes: "There are no past sessions yet." });
      const lines = sessions.map(
        (s) => `- ${day(s.startedAt)}: ${s.passages.slice(0, 3).join(", ") || "no passage recorded"}${s.summary ? `. ${s.summary.split(/(?<=\.)\s/)[0]}` : ""}`,
      );
      let notes = `Past sessions, newest first (${sessions.length}):`;
      for (const line of lines) {
        if (notes.length + line.length + 1 > MAX_CHARS) break;
        notes += `\n${line}`;
      }
      return Response.json({ enabled: true, notes });
    }

    // At the start of a call: write any notes that are still missing first.
    await catchUpSummaries().catch((error) => console.error("Catch-up failed:", error));
    const sessions = (await recentNotes(3)).filter((s) => s.id !== exclude);
    return Response.json({
      enabled: true,
      notes: fitNotes(
        "Notes from your earlier study sessions with this person, newest first. Use them as background: mention them briefly and naturally, never read them out as a list.",
        sessions,
        MAX_CHARS,
      ),
    });
  } catch (error) {
    console.error("Couldn't read memory:", error);
    return Response.json({ enabled: true, notes: "", error: "Notes from earlier sessions aren't available right now." });
  }
}
