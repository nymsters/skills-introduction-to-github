// Looks up a passage for the persona's lookup_passage tool. With a sessionId,
// it also tags the session with the passage and returns earlier notes on it.

import { checkAccess } from "@/lib/access";
import { lookUpPassage } from "@/lib/bible";
import { fitNotes, isSessionId, recordLookup, sessionsAbout } from "@/lib/memory";
import { isTranslationId } from "@/lib/translations";

export async function GET(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const reference = params.get("reference") ?? "";
  const translationParam = params.get("translation");
  const translation = isTranslationId(translationParam) ? translationParam : "web";
  const sessionId = params.get("sessionId");

  const result = await lookUpPassage(reference, translation);
  if (!result.ok || !isSessionId(sessionId)) return Response.json(result, { status: result.ok ? 200 : 404 });

  // Memory is a bonus: if the database has trouble, the passage still comes back.
  let pastNotes = "";
  try {
    await recordLookup(sessionId, result.reference);
    pastNotes = fitNotes("", await sessionsAbout(result.reference, sessionId, 2), 900).trim();
  } catch (error) {
    console.error("Memory lookup failed:", error);
  }
  return Response.json(pastNotes ? { ...result, past_notes: pastNotes } : result);
}
