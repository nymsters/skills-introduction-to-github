// Looks up a passage for the persona's lookup_passage tool.

import { checkAccess } from "@/lib/access";
import { lookUpPassage } from "@/lib/bible";
import { isTranslationId } from "@/lib/translations";

export async function GET(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const reference = params.get("reference") ?? "";
  const translationParam = params.get("translation");
  const translation = isTranslationId(translationParam) ? translationParam : "web";

  const result = await lookUpPassage(reference, translation);
  return Response.json(result, { status: result.ok ? 200 : 404 });
}
