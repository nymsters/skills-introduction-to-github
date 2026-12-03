// Turns Bible references ("1 Cor 13:4-7", "psalm 23", "John chapter 3 verse 16")
// into book / chapter / verse tags, so conversations can be found by passage.

export type PassageTag = {
  book: string;
  chapter: number;
  verseStart: number | null;
  verseEnd: number | null;
};

/** The 66 books, each with the other names people use for it. */
const BOOKS: [string, ...string[]][] = [
  ["Genesis", "gen", "gn"],
  ["Exodus", "exod", "exo", "ex"],
  ["Leviticus", "lev"],
  ["Numbers", "num"],
  ["Deuteronomy", "deut", "deu", "dt"],
  ["Joshua", "josh"],
  ["Judges", "judg"],
  ["Ruth"],
  ["1 Samuel", "1 sam", "1sam", "1 sm"],
  ["2 Samuel", "2 sam", "2sam", "2 sm"],
  ["1 Kings", "1 kgs", "1kgs", "1 kin"],
  ["2 Kings", "2 kgs", "2kgs", "2 kin"],
  ["1 Chronicles", "1 chron", "1 chr"],
  ["2 Chronicles", "2 chron", "2 chr"],
  ["Ezra"],
  ["Nehemiah", "neh"],
  ["Esther", "esth", "est"],
  ["Job"],
  ["Psalms", "psalm", "ps", "psa", "pss"],
  ["Proverbs", "prov", "prv"],
  ["Ecclesiastes", "eccl", "eccles", "qoheleth"],
  ["Song of Solomon", "song of songs", "song", "canticles"],
  ["Isaiah", "isa"],
  ["Jeremiah", "jer"],
  ["Lamentations", "lam"],
  ["Ezekiel", "ezek", "eze"],
  ["Daniel", "dan"],
  ["Hosea", "hos"],
  ["Joel"],
  ["Amos"],
  ["Obadiah", "obad"],
  ["Jonah", "jon"],
  ["Micah", "mic"],
  ["Nahum", "nah"],
  ["Habakkuk", "hab"],
  ["Zephaniah", "zeph"],
  ["Haggai", "hag"],
  ["Zechariah", "zech"],
  ["Malachi", "mal"],
  ["Matthew", "matt", "mt"],
  ["Mark", "mk"],
  ["Luke", "lk"],
  ["John", "jn"],
  ["Acts", "acts of the apostles"],
  ["Romans", "rom"],
  ["1 Corinthians", "1 cor", "1cor"],
  ["2 Corinthians", "2 cor", "2cor"],
  ["Galatians", "gal"],
  ["Ephesians", "eph"],
  ["Philippians", "phil"],
  ["Colossians", "col"],
  ["1 Thessalonians", "1 thess", "1 thes"],
  ["2 Thessalonians", "2 thess", "2 thes"],
  ["1 Timothy", "1 tim"],
  ["2 Timothy", "2 tim"],
  ["Titus"],
  ["Philemon", "philem", "phlm"],
  ["Hebrews", "heb"],
  ["James", "jas"],
  ["1 Peter", "1 pet", "1pet"],
  ["2 Peter", "2 pet", "2pet"],
  ["1 John", "1 jn", "1jn"],
  ["2 John", "2 jn", "2jn"],
  ["3 John", "3 jn", "3jn"],
  ["Jude"],
  ["Revelation", "revelations", "rev", "apocalypse"],
];

/** "first corinthians", "I Cor.", "1st cor" -> "1 cor" */
function normalizeBookName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/^(first|1st|i)\s+/, "1 ")
    .replace(/^(second|2nd|ii)\s+/, "2 ")
    .replace(/^(third|3rd|iii)\s+/, "3 ")
    .replace(/^([123])(?=[a-z])/, "$1 ")
    .replace(/\s+/g, " ")
    .trim();
}

const BOOK_BY_NAME = new Map<string, string>();
for (const [name, ...aliases] of BOOKS) {
  for (const alias of [name, ...aliases]) BOOK_BY_NAME.set(normalizeBookName(alias), name);
}

/** The canonical book name for something a person or model wrote, or null. */
export function canonicalBook(raw: string): string | null {
  return BOOK_BY_NAME.get(normalizeBookName(raw)) ?? null;
}

const ORDINAL = String.raw`(?:(?:[123]|first|second|third|1st|2nd|3rd|iii|ii|i)\s*)`;
const BOOK_NAMES = [...BOOK_BY_NAME.keys()]
  .map((name) => name.replace(/^[123] /, "").replace(/ /g, String.raw`\s+`))
  .sort((a, b) => b.length - a.length)
  .filter((name, index, all) => all.indexOf(name) === index);

const REFERENCE_RE = new RegExp(
  String.raw`\b(${ORDINAL}?(?:${BOOK_NAMES.join("|")}))\.?\s+(?:chapter\s+)?(\d{1,3})` +
    String.raw`(?:\s*(?::|,?\s*verses?\s+)\s*(\d{1,3})(?:\s*(?:-|–|to|through)\s*(\d{1,3}))?)?`,
  "gi",
);

function toTag(bookRaw: string, chapter: string, start?: string, end?: string): PassageTag | null {
  // "did I read Job 3" reads "I Job": fall back to the name without the ordinal.
  const book = canonicalBook(bookRaw) ?? canonicalBook(bookRaw.replace(/^\S+\s+/, ""));
  const chapterNumber = Number(chapter);
  if (!book || !(chapterNumber >= 1 && chapterNumber <= 150)) return null;
  const verseStart = start ? Number(start) : null;
  let verseEnd = end ? Number(end) : verseStart;
  if (verseStart !== null && verseEnd !== null && verseEnd < verseStart) verseEnd = verseStart;
  return { book, chapter: chapterNumber, verseStart, verseEnd };
}

/** Parses one reference, such as "Romans 8:28-39" or "Psalm 23". */
export function parseReference(reference: string): PassageTag | null {
  const match = new RegExp(REFERENCE_RE.source, "i").exec(reference.trim());
  return match ? toTag(match[1], match[2], match[3], match[4]) : null;
}

/** Every reference mentioned in a piece of text, without duplicates. */
export function findReferences(text: string): PassageTag[] {
  const found = new Map<string, PassageTag>();
  for (const match of text.matchAll(REFERENCE_RE)) {
    const tag = toTag(match[1], match[2], match[3], match[4]);
    if (tag) found.set(formatTag(tag), tag);
  }
  return [...found.values()];
}

/** "John 3:16-18", "Psalms 23" */
export function formatTag(tag: PassageTag): string {
  if (tag.verseStart === null) return `${tag.book} ${tag.chapter}`;
  const range = tag.verseEnd !== null && tag.verseEnd !== tag.verseStart ? `-${tag.verseEnd}` : "";
  return `${tag.book} ${tag.chapter}:${tag.verseStart}${range}`;
}
