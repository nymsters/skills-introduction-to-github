// POST: start a saved session. GET: list past sessions with their notes.

import { checkAccess } from "@/lib/access";
import { memoryEnabled } from "@/lib/db";
import { catchUpSummaries, createSession, listSessions } from "@/lib/memory";

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  try {
    return Response.json({ sessionId: await createSession() });
  } catch (error) {
    // Memory trouble must never stop a conversation.
    console.error("Couldn't create a session:", error);
    return Response.json({ sessionId: null });
  }
}

export async function GET(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  if (!memoryEnabled()) return Response.json({ enabled: false, sessions: [] });
  try {
    await catchUpSummaries().catch((error) => console.error("Catch-up failed:", error));
    return Response.json({ enabled: true, sessions: await listSessions() });
  } catch (error) {
    console.error("Couldn't list sessions:", error);
    return new Response("Couldn't read past sessions. Check the Turso settings.", { status: 500 });
  }
}
