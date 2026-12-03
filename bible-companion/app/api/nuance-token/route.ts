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

  // Forgive stray spaces, quotes or a pasted "Bearer " around the key.
  const apiKey = (process.env.NUANCE_API_KEY ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!apiKey) {
    console.error("NUANCE_API_KEY is not set (or is empty) for this deployment. Add it, then redeploy.");
    return new Response("The server has no Nuance API key yet.", { status: 503 });
  }
  if (!apiKey.startsWith("nk_")) {
    // Safe to log: says what the value looks like without revealing it.
    console.error(
      `NUANCE_API_KEY doesn't look like a Nuance API key: expected it to start with "nk_", ` +
        `but it starts with "${apiKey.slice(0, 3)}" and is ${apiKey.length} characters long.`,
    );
    return new Response("The Nuance API key in the settings doesn't look right (it should start with nk_).", {
      status: 503,
    });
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
    console.error(
      `POST /session-tokens answered ${response.status}: ${detail} ` +
        `(key used: nk_…${apiKey.slice(-4)}, ${apiKey.length} characters)`,
    );
    const message =
      response.status === 401
        ? "Nuance didn't accept the API key. Check NUANCE_API_KEY in your Vercel settings, then redeploy."
        : response.status === 400
          ? "Nuance refused the persona's setup (see the Vercel logs for why)."
          : response.status === 429
            ? "Too many conversations started this hour. Try again later."
            : "Couldn't start a conversation.";
    return new Response(message, { status: response.status === 429 ? 429 : 502 });
  }

  const { token, warnings } = (await response.json()) as SessionTokenResponse;
  if (warnings?.length) console.warn("Nuance token warnings:", warnings);
  return Response.json({ token }, { headers: { "Cache-Control": "no-store" } });
}
