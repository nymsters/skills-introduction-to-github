// Writes the short study notes for a finished conversation, using Claude.

import Anthropic from "@anthropic-ai/sdk";

export type StudyNotes = {
  summary: string;
  observations: string[];
  open_questions: string[];
  passages: string[];
};

/** Claude writes the notes only when an API key is configured. */
export function summariesEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

function model(): string {
  return process.env.SUMMARY_MODEL?.trim() || "claude-opus-5-5";
}

const NOTES_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "Two or three sentences: what was read and what the conversation explored." },
    observations: {
      type: "array",
      items: { type: "string" },
      description: "Up to five key things noticed about the text, each one short sentence.",
    },
    open_questions: {
      type: "array",
      items: { type: "string" },
      description: "Up to four questions the person left open or wanted to come back to.",
    },
    passages: {
      type: "array",
      items: { type: "string" },
      description: 'Every Bible passage read or discussed, as standard references such as "John 3:16-21" or "Psalm 23".',
    },
  },
  required: ["summary", "observations", "open_questions", "passages"],
  additionalProperties: false,
};

const INSTRUCTIONS = `You keep the study notes for a spoken Bible study conversation between a person ("You") and their AI study partner. Read the transcript and write notes the study partner can use next time to pick up where they left off.

Write in plain, neutral language about the text and the discussion: what passages were read, what was noticed about the words, setting and structure, which interpretations came up, and which questions were left open. Write the observations and questions from the person's side ("You noticed…", "You wondered…"). Leave out greetings, small talk, and personal or private details such as health, family matters, names of other people, addresses or phone numbers. If the conversation was too short to have any substance, say so in the summary and leave the lists empty.

The transcript comes from speech recognition, so expect small mistakes in words.`;

/** Phone numbers in tool results can end a Nuance session: never store them in notes. */
export function stripPhoneNumbers(text: string): string {
  return text.replace(/\+?\d[\d\s().-]{6,}\d/g, "[number removed]");
}

export async function writeStudyNotes(transcript: string): Promise<StudyNotes> {
  const client = new Anthropic();
  const response = await client.beta.messages.create({
    model: model(),
    max_tokens: 4000,
    // Fall back to another model if this one declines.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: NOTES_SCHEMA } },
    system: INSTRUCTIONS,
    messages: [{ role: "user", content: `<transcript>\n${transcript}\n</transcript>` }],
  });

  if (response.stop_reason === "refusal") throw new Error("Claude declined to summarize this conversation.");
  if (response.stop_reason === "max_tokens") throw new Error("The summary was cut off.");
  const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  const notes = JSON.parse(text) as StudyNotes;

  const clean = (items: unknown, limit: number) =>
    (Array.isArray(items) ? items : [])
      .filter((item): item is string => typeof item === "string" && item.trim() !== "")
      .slice(0, limit)
      .map((item) => stripPhoneNumbers(item.trim()).slice(0, 300));
  return {
    summary: stripPhoneNumbers(String(notes.summary ?? "")).slice(0, 800),
    observations: clean(notes.observations, 5),
    open_questions: clean(notes.open_questions, 4),
    passages: clean(notes.passages, 12),
  };
}
