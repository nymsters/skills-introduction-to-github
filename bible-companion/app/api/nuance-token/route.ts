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
    const { message, status } = refusalMessage(response.status, detail);
    return new Response(message, { status });
  }

  const { token, warnings } = (await response.json()) as SessionTokenResponse;
  if (warnings?.length) console.warn("Nuance token warnings:", warnings);
  return Response.json({ token }, { headers: { "Cache-Control": "no-store" } });
}

type NuanceError = { code?: unknown; retry_after_seconds?: unknown; renews_at?: unknown; detail?: unknown };

/** "in about 40 minutes", "in about 3 hours" */
function waitText(seconds: number): string {
  if (seconds < 90) return "in about a minute";
  if (seconds < 90 * 60) return `in about ${Math.round(seconds / 60)} minutes`;
  return `in about ${Math.round(seconds / 3600)} hours`;
}

/** Nuance's times carry no offset and are UTC. */
function secondsUntil(utc: string): number | null {
  const time = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(utc) ? utc : `${utc}Z`);
  return Number.isFinite(time) ? Math.max(0, (time - Date.now()) / 1000) : null;
}

/** A plain-language reason for a refused token, chosen by Nuance's error code. */
function refusalMessage(status: number, body: string): { message: string; status: number } {
  let error: NuanceError = {};
  try {
    error = JSON.parse(body) as NuanceError;
  } catch {
    /* not JSON */
  }
  const code = typeof error.code === "string" ? error.code : "";
  const retry = typeof error.retry_after_seconds === "number" ? error.retry_after_seconds : null;

  if (code === "credits_spent") {
    const until = typeof error.renews_at === "string" ? secondsUntil(error.renews_at) : null;
    return {
      status: 429,
      message: `Today's conversation time is used up. It renews at midnight UTC${until !== null ? ` (${waitText(until)})` : ""}.`,
    };
  }
  if (code === "start_limit") {
    return {
      status: 429,
      message: `Too many conversations were started in the last hour. Try again ${retry !== null ? waitText(retry) : "later"}.`,
    };
  }
  if (code === "concurrency_limit" || status === 409) {
    return { status: 409, message: "Another conversation is still running. Close other tabs with this app, wait a minute, then try again." };
  }
  if (code === "busy" || code === "capacity_unavailable") {
    return { status: 503, message: `Nuance is busy right now. Try again ${retry !== null ? waitText(retry) : "in a minute"}.` };
  }
  if (code === "legal_required") {
    return { status: 403, message: "Your Nuance account needs to accept the developer agreement: sign in at platform.nuancelabs.ai." };
  }
  if (code === "organization_paused" || code === "organization_suspended" || code === "policy_curfew") {
    return { status: 403, message: "Nuance has paused new conversations for this account. The Vercel logs say why." };
  }
  if (status === 401) {
    return { status: 502, message: "Nuance didn't accept the API key. Check NUANCE_API_KEY in your Vercel settings, then redeploy." };
  }
  if (status === 400) return { status: 502, message: "Nuance refused the persona's setup (see the Vercel logs for why)." };
  if (status === 429) return { status: 429, message: `Nuance turned the conversation away (${code || "limit reached"}). Try again later.` };
  return { status: 502, message: `Couldn't start a conversation (Nuance answered ${status}${code ? `, ${code}` : ""}).` };
}
