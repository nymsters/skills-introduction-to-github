// Server-side scripture lookup from bible-api.com (public-domain translations).

import { TRANSLATIONS, type TranslationId } from "./translations";

const BIBLE_API = "https://bible-api.com";

/** Keep spoken passages to a comfortable length; the persona offers to continue. */
const MAX_CHARS = 4000;

/** Book names, chapters, verses, ranges and lists: "1 John 4:7-12", "Psalm 23", "John 3:16,18". */
const REFERENCE_PATTERN = /^[1-3]?\s?[A-Za-z][A-Za-z .']{1,40}\s?\d{1,3}(:\d{1,3}(-\d{1,3}(:\d{1,3})?)?(,\s?\d{1,3}(-\d{1,3})?)*)?(-\d{1,3})?$/;

export type PassageResult =
  | {
      ok: true;
      reference: string;
      translation: string;
      text: string;
      truncated: boolean;
      /** When truncated: the last verse included, such as "Luke 15:24". */
      endsAt?: string;
    }
  | { ok: false; message: string };

type BibleApiVerse = { book_name: string; chapter: number; verse: number; text: string };
type BibleApiResponse = {
  reference?: string;
  verses?: BibleApiVerse[];
  translation_name?: string;
  error?: string;
};

export function normalizeReference(raw: string): string | null {
  const reference = raw.replace(/\s+/g, " ").trim();
  if (reference.length < 3 || reference.length > 60) return null;
  return REFERENCE_PATTERN.test(reference) ? reference : null;
}

export async function lookUpPassage(rawReference: string, translation: TranslationId): Promise<PassageResult> {
  const reference = normalizeReference(rawReference);
  if (!reference) {
    return { ok: false, message: `"${rawReference.slice(0, 60)}" doesn't look like a Bible reference.` };
  }

  const url = `${BIBLE_API}/${encodeURIComponent(reference)}?translation=${translation}`;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      // Scripture doesn't change: let Next cache lookups for a day.
      next: { revalidate: 86_400 },
    } as RequestInit);
  } catch {
    return { ok: false, message: "The Bible lookup service didn't answer. Try again in a moment." };
  }

  if (response.status === 404) {
    return { ok: false, message: `Couldn't find ${reference}. Check the book, chapter and verse.` };
  }
  if (response.status === 429) {
    return { ok: false, message: "Too many lookups at once. Wait a few seconds and try again." };
  }
  if (!response.ok) {
    return { ok: false, message: `The Bible lookup service failed (status ${response.status}).` };
  }

  const data = (await response.json()) as BibleApiResponse;
  const verses = data.verses ?? [];
  if (data.error || verses.length === 0) {
    return { ok: false, message: `Couldn't find ${reference}.` };
  }

  // Join verses without numbers, so the persona reads it as prose.
  let text = "";
  let last: BibleApiVerse | undefined;
  for (const verse of verses) {
    const piece = verse.text.replace(/\s+/g, " ").trim();
    if (text && text.length + piece.length + 1 > MAX_CHARS) break;
    text += (text ? " " : "") + piece;
    last = verse;
  }
  const truncated = last !== verses[verses.length - 1];

  return {
    ok: true,
    reference: data.reference ?? reference,
    translation: data.translation_name ?? TRANSLATIONS[translation],
    text,
    truncated,
    ...(truncated && last ? { endsAt: `${last.book_name} ${last.chapter}:${last.verse}` } : {}),
  };
}
