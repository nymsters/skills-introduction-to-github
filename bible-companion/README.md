# Scripture Companion

Ponder Bible scripture in a live voice conversation with an AI study partner, built on
[Nuance Labs](https://docs.nuancelabs.ai/setup) **Nuance Live** (a real-time talking AI persona
with a face and a voice).

- **Voice and video call.** You talk; the persona answers out loud on screen. Your camera starts off; turn it on during a call and the persona can see you (your own video shows small in the corner).
- **Bible study partner.** It asks open questions about the text, shares historical and literary
  context, and presents different traditions' readings fairly. Nuance's Acceptable Use Policy doesn't
  allow personas that give religious, spiritual or mental health guidance, so the persona sticks to
  studying the text and points people to a pastor or someone they trust for personal guidance.
- **Exact scripture.** When you ask for a passage, the persona looks it up (World English Bible by
  default, or King James Version) instead of quoting from memory. The text also appears on the page
  so you can read along.
- **Live transcript** of the conversation, a "pause my mic" button for quiet thinking, and a time limit
  per conversation to protect your credits.

## How it works

```
Browser (components/StudyCall.tsx)            Your server (Next.js)                 Nuance / bible-api.com
──────────────────────────────────            ─────────────────────                 ──────────────────────
Start ──POST /api/nuance-token──────────────► mints a one-time session token ─────► POST /session-tokens
                                              (persona prompt + lookup tool,        (uses NUANCE_API_KEY)
                                               lib/persona.ts)
@nuancelabs/js-sdk joins the call ◄────────── { token }
   …you talk…
persona calls lookup_passage ──GET /api/verse► looks up the passage (lib/bible.ts) ─► bible-api.com
sendToolResult(text) ◄──────────────────────── { reference, translation, text }
persona reads it aloud and asks what you notice
```

The secret API key (`nk_…`) only lives on the server. The browser only ever sees single-use session
tokens (`st_…`).

## Set up

1. **Get a Nuance API key.** Sign in to the Nuance platform, accept the API Developer Agreement and
   Acceptable Use Policy, verify your phone number, then create an API key. (The platform's
   Playground lets you try a persona before writing any code.)
2. **Install** (Node.js 20 or newer):
   ```bash
   cd bible-companion
   npm install
   cp .env.example .env.local
   ```
3. **Fill in `.env.local`:**
   | Variable | What it is |
   | --- | --- |
   | `NUANCE_API_KEY` | Your secret key, `nk_…`. Never commit it. |
   | `APP_PASSCODE` | A passphrase you type on the page before starting, so strangers can't spend your credits. Required in production. |
   | `PERSONA_ID` | The persona's face and voice: `sam`, `sonia` or `mira`. |
   | `PERSONA_NAME` | What the persona calls itself. |
   | `MAX_SESSION_SECONDS` | Longest one conversation may run (default 1200 = 20 minutes). |
4. **Run it:**
   ```bash
   npm run dev
   ```
   Open http://localhost:3000, allow the microphone, and press **Start conversation**. Browsers only
   give microphone access on `https://` or `localhost`.

## Deploy (Vercel)

1. Push this repository to GitHub and import it at vercel.com, with **Root Directory** set to
   `bible-companion`.
2. Add `NUANCE_API_KEY`, `APP_PASSCODE`, `PERSONA_ID`, `PERSONA_NAME` and `MAX_SESSION_SECONDS` under
   Project → Settings → Environment Variables.
3. Deploy. Vercel serves over HTTPS, which the microphone needs.

## Memory (optional)

With a database and an Anthropic key, the app remembers your study sessions:

- **Every conversation is saved** (`lib/memory.ts`): the transcript autosaves every few seconds, and
  each session is tagged by book, chapter and verse, from the passages the persona looks up and the
  references said in the conversation (`lib/references.ts`).
- **Notes after each session** (`lib/summarize.ts`): when a call ends, Claude writes a short summary,
  what you noticed, and the questions left open. Sessions whose notes were missed (tab closed, key
  not set yet) are caught up later.
- **Picking up where you left off:** at the start of a call the persona gets the notes from your
  last few sessions (through `conversation.append("thinking", …)`, so the reviewed persona prompt
  doesn't change each time). When it looks up a passage you studied before, the notes from those
  sessions come back with the text.
- **Past sessions:** say "what have we studied before?" (the `list_past_sessions` tool) or "what did
  we say about John 3 last time?" (`recall_notes`), or open **Past sessions** at the top of the page.

To switch it on, add `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` and `ANTHROPIC_API_KEY` in Vercel and
redeploy. Without them, nothing changes. In local development the database is a `local.db` file.
Notes cost a few cents per conversation with the default model; set `SUMMARY_MODEL=claude-haiku-5-5`
for much less.

## Customize

- **Personality and study style:** edit `systemPrompt()` in `lib/persona.ts`. Nuance reviews every
  new prompt against its Acceptable Use Policy (a refused prompt shows as a 400 in the Vercel logs),
  and limits how many new setups it reviews per day, so change it sparingly. Keep it in plain spoken
  sentences and a few thousand characters at most; Nuance refuses prompts that are too long.
- **Translations:** `lib/translations.ts` lists what the lookup tool may request from bible-api.com.
  Only public-domain translations are free; ESV, NIV and others need their own licensed API.
- **Calmer or livelier face:** `expressiveness` in `sessionTokenRequest()` (0 to 2).

## Good to know

- Each conversation spends Nuance credits for the time it runs, and your plan limits how many can run
  at once and start per hour. The page asks for a new token only when you press Start.
- The persona is an AI. It can be wrong, and it isn't a pastor or counselor. The page says so.
- bible-api.com is a free community service with rate limits (about 15 requests per 30 seconds).
- Typed input is deliberately left out: the app is voice only for now. Nuance supports typed messages
  (`response.item.create`) if you want to add a text box later.
