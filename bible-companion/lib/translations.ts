// Shared by the server and the page.

export const LOOKUP_PASSAGE_TOOL_NAME = "lookup_passage";

/** Public-domain translations served by bible-api.com. */
export const TRANSLATIONS = {
  web: "World English Bible",
  kjv: "King James Version",
} as const;

export type TranslationId = keyof typeof TRANSLATIONS;

export function isTranslationId(value: unknown): value is TranslationId {
  return typeof value === "string" && Object.hasOwn(TRANSLATIONS, value);
}

export const RECALL_NOTES_TOOL_NAME = "recall_notes";
export const LIST_PAST_SESSIONS_TOOL_NAME = "list_past_sessions";
