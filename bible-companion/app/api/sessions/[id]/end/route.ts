// POST: the conversation ended. Saves the last words, then writes the notes.

import { checkAccess } from "@/lib/access";
import { endSession, isSessionId, parseMessages, saveMessages } from "@/lib/memory";

// Writing the notes with Claude can take a little while.
export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  const { id } = await params;
  if (!isSessionId(id)) return new Response("Bad request.", { status: 400 });
  const body = (await request.json().catch(() => null)) as { messages?: unknown; reason?: unknown } | null;
  const messages = parseMessages(body?.messages);
  const reason = typeof body?.reason === "string" ? body.reason : "ended";
  try {
    if (messages && messages.length > 0) await saveMessages(id, messages);
    const session = await endSession(id, reason);
    return session ? Response.json(session) : new Response("Not found.", { status: 404 });
  } catch (error) {
    console.error("Couldn't end the session:", error);
    return new Response("Couldn't save the session.", { status: 500 });
  }
}
