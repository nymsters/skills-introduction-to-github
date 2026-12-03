// A shared passphrase guards the routes that spend your Nuance credits.

import { createHash, timingSafeEqual } from "node:crypto";

export const PASSCODE_HEADER = "x-app-passcode";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Returns an error Response when the request may not proceed, else null. */
export function checkAccess(request: Request): Response | null {
  const expected = process.env.APP_PASSCODE ?? "";
  if (!expected) {
    if (process.env.NODE_ENV === "production") {
      console.error("APP_PASSCODE is not set: refusing requests in production.");
      return new Response("This site isn't configured yet.", { status: 503 });
    }
    return null; // Local development without a passcode.
  }
  const given = request.headers.get(PASSCODE_HEADER) ?? "";
  if (!timingSafeEqual(digest(given), digest(expected))) {
    return new Response("Wrong passphrase.", { status: 401 });
  }
  return null;
}

/** Nuance's end_user_id: letters, digits and _ . : - only, never a name or email. */
export function endUserId(rawClientId: unknown): string {
  const id = typeof rawClientId === "string" ? rawClientId : "";
  return /^[A-Za-z0-9_.:-]{8,64}$/.test(id) ? `web:${id}` : "web:anonymous";
}
