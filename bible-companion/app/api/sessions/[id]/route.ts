// GET: one past session with its full transcript.

import { checkAccess } from "@/lib/access";
import { getSession, isSessionId } from "@/lib/memory";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;
  const { id } = await params;
  const session = isSessionId(id) ? await getSession(id) : null;
  return session ? Response.json(session) : new Response("Not found.", { status: 404 });
}
