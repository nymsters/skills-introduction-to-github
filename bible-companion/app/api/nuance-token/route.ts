// Mints a one-time Nuance session token for the page. The API key never
// leaves the server.

import type { SessionTokenResponse } from "@nuancelabs/js-sdk";
import { checkAccess, endUserId } from "@/lib/access";
import { sessionTokenRequest } from "@/lib/persona";

export const dynamic = "force-dynamic";

const NUANCE_API = (process.env.NUANCE_API_URL || "https://api.nuancelabs.ai").replace(/\/+$/, "");

export async function POST(request: Request): Promise<Response> {
  const denied = checkAccess(request);
  if (denied) return denied;

  const apiKey = process.env.NUANCE_API_KEY;
  if (!apiKey) {
    console.error("NUANCE_API_KEY is not set.");
    return new Response("The server has no Nuance API key yet.", { status: 503 });
  }

  const body = (await request.json().catch(() => ({}))) as { clientId?: unknown };

  let response: Response;
  try {
    response = await fetch(`${NUANCE_API}/session-tokens`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(sessionTokenRequest(endUserId(body.clientId))),
      cache: "no-store",
    });
  } catch (error) {
    console.error("Couldn't reach the Nuance API:", error);
    return new Response("Couldn't reach Nuance.", { status: 502 });
  }

  if (!response.ok) {
    // Details stay in the server log; the page gets a short message.
    const detail = await response.text();
    console.error(`POST /session-tokens answered ${response.status}: ${detail}`);
    const message =
      response.status === 401
        ? "The Nuance API key was refused."
        : response.status === 429
          ? "Too many conversations started this hour. Try again later."
          : "Couldn't start a conversation.";
    return new Response(message, { status: response.status === 429 ? 429 : 502 });
  }

  const { token, warnings } = (await response.json()) as SessionTokenResponse;
  if (warnings?.length) console.warn("Nuance token warnings:", warnings);
  return Response.json({ token }, { headers: { "Cache-Control": "no-store" } });
}
