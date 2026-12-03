// PUT: autosave the transcript during a conversation.

import { checkAccess } from "@/lib/access";
import { isSessionId, parseMessages, saveMessages } from "@/lib/memory";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { messages?: unknown } | null;
  const messages = parseMessages(body?.messages);
  if (!isSessionId(id) || !messages) return new Response("Bad request.", { status: 400 });
  try {
    return (await saveMessages(id, messages)) ? Response.json({ saved: messages.length }) : new Response("Not found.", { status: 404 });
  } catch (error) {
    console.error("Couldn't save messages:", error);
    return new Response("Couldn't save.", { status: 500 });
  }
}
