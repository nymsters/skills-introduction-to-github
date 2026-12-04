---
name: scripture-companion
description: Everything about the Scripture Companion app in bible-companion/ (a Bible study video-call app with a Nuance Labs AI persona named Sam, hosted on Vercel, with memory in Turso and session notes written by Claude). Use whenever the owner asks about this app — its current state, how it works, what went wrong, what to do next, or a change to it.
---

# Scripture Companion

A web app where the owner talks by voice with **Sam**, an AI Bible study partner who appears on live video (Nuance Labs). Sam reads passages, asks questions about the text, and remembers earlier sessions.

- Live site: https://skills-introduction-to-github-mu-two.vercel.app (passphrase-protected; works on phones and installs to the home screen)
- Code: `bible-companion/` in this repository (Next.js 15 + React 19, TypeScript)
- Plain-language guide with diagrams (owner's private page): https://claude.ai/artifact/C79vwAHbSEphChjwbxLPeZ

## How to work with the owner

- The owner is **not a programmer** and says so. Give short numbered steps, exact button names and direct links. Explain jargon in a few words or skip it.
- **Never ask them to paste keys or passwords into chat.** Secrets go only in Vercel's Environment Variables.
- How changes ship: Claude works on a branch, opens a pull request, and the owner merges it. Merging deploys automatically. The owner is now comfortable merging and redeploying.
- The repository is **public**. Never commit secrets, the owner's personal details, or `.env.local`.
- After a change merges, update **Current state** below in the same kind of pull request, so this file stays true.

## Current state (as of 2026-12-03)

Working and deployed:
- Voice and video call with Sam, with no typed input. The user's camera starts off. A **Turn on my camera** button (PR #11) lets Sam see them, and their own video shows small in the corner of Sam's frame. Sam's prompt says it can see them when the camera is on, and not to comment on appearance. That prompt change means one new Nuance review.
- Passage lookup: Sam never quotes from memory. A tool fetches the exact text (World English Bible by default, or King James) and shows it on the page.
- "Illuminated" design: parchment, gold and EB Garamond. Installable on phones.
- Memory (PR #9, merged): every call is saved and tagged by book, chapter and verse. After a call, Claude writes a summary, observations and open questions. New calls start with recent notes. Sam can list past sessions or recall notes by voice. There is a **Past sessions** page.

Owner's setup status:
- Vercel env vars set: `NUANCE_API_KEY`, `APP_PASSCODE`, `PERSONA_ID`, `PERSONA_NAME`, `MAX_SESSION_SECONDS`.
- The owner reports the Turso and Anthropic keys are added and redeployed, but this **has not been verified end to end**. To check: hold a call of a minute or more, then open Past sessions. "No sessions yet" or real notes means it works. "Memory isn't switched on yet" means the Turso env vars are missing. "Notes will be written soon" means the Anthropic key or credits aren't working.
- Anthropic Console: adding funds was blocked by "Teams cannot upgrade to prepaid without submitting a T&S Questionnaire answer". The advice: if the Console organization isn't a personal one, make a personal organization, fund it, and use a key from it. Ask the owner whether this was resolved.
- Last known problem: after a night's rest the app still said "Too many conversations started this hour". Cause: the token route showed that message for **every** 429, including `credits_spent` (daily credits used up). PR #10 fixes the messages: they now follow Nuance's error `code` and say when to try again. Most likely the daily credits were spent during late-night testing (after the 6 PM Central reset). The exact code is in the Vercel logs (`POST /session-tokens answered 429: {...}`).

Offered but not built yet:
- Show the time a new call can start (from `retry_after_seconds`), and stop the SDK's automatic retries from using up hourly starts.
- A "usage" line from Nuance's `GET /usage`: credits left today, reset time and hourly limit.

## How it works

Three places:
- **Browser:** `app/page.tsx`, `components/StudyCall.tsx`, `components/PastSessions.tsx`.
- **Server on Vercel:** `app/api/*`.
- **Outside services:** Nuance, bible-api.com, Turso, Claude.

A call:
1. **Begin** posts to `app/api/nuance-token/route.ts`. The server sends Sam's setup from `lib/persona.ts` (`sessionTokenRequest()`) to Nuance `POST /session-tokens` with the secret `nk_…` key. Nuance returns a one-time `st_…` token, which is single use and must start within 60 seconds.
2. The browser opens the call with `@nuancelabs/js-sdk` (`createNuanceConversation`).
3. When the persona is presented, the browser appends notes from earlier sessions (`append("thinking", …)`, max 2,000 characters), then sends `response.create` with a greeting instruction.
4. Sam hands work to Nuance's backend delegation (`interface_setup.delegation`, type `responses`), which calls tools. Tools run in the browser (`onToolCall` → `sendToolResult`):
   - `lookup_passage` calls `/api/verse`, which uses `lib/bible.ts` to fetch bible-api.com. With a session id it also tags the passage and returns `past_notes`.
   - `recall_notes` calls `/api/memory?scope=passage`.
   - `list_past_sessions` calls `/api/memory?scope=list`.
5. The transcript autosaves (`PUT /api/sessions/[id]/messages`). When the session ends, `POST /api/sessions/[id]/end` saves it, tags references from the transcript, and has Claude write notes (`lib/summarize.ts`).

Key files:
- `lib/persona.ts`:
  - `systemPrompt()`: who Sam is.
  - `BACKEND_INSTRUCTIONS`.
  - The tool definitions.
  - `sessionTokenRequest()`.
- `lib/db.ts`: libSQL client, plus a schema that creates itself.
- `lib/memory.ts`: sessions, messages and passages, plus the note formatting.
- `lib/references.ts`: 66 books with aliases; parses references and scans text.
- `lib/summarize.ts`: Anthropic SDK call. Model is `SUMMARY_MODEL`, defaulting to `claude-opus-5-5`. Uses structured JSON output and the server-side fallback beta, and strips phone numbers.
- `lib/access.ts`: passphrase check (the `x-app-passcode` header) for every API route.
- `app/globals.css`: the design tokens.

Environment variables (Vercel → Settings → Environment Variables; redeploy after any change):
- `NUANCE_API_KEY`
- `APP_PASSCODE`
- `PERSONA_ID` (sam, sonia or mira)
- `PERSONA_NAME`
- `MAX_SESSION_SECONDS` (default 1200)
- `TURSO_DATABASE_URL`
- `TURSO_AUTH_TOKEN`
- `ANTHROPIC_API_KEY`
- `SUMMARY_MODEL` (optional)
- `NUANCE_API_URL` (optional)

Memory is skipped quietly when its env vars are missing. Locally the database is `local.db`.

Owner's dashboards:
- Vercel env vars: https://vercel.com/sola-scriptura1/skills-introduction-to-github/settings/environment-variables
- Deployments: https://vercel.com/sola-scriptura1/skills-introduction-to-github/deployments
- Logs: https://vercel.com/sola-scriptura1/skills-introduction-to-github/logs
- Vercel's Root Directory is `bible-companion`.

## Camera notes

- Nuance uses the camera only when `interface_setup.video.input.camera` isn't `false`. The token now leaves `video` out, so the persona may use the camera once the page publishes it.
- With the camera on, Nuance may record the video. Its age check ends a call if the camera shows only someone who looks under 18, with no adult in view.

## Lessons learned (read before changing things)

- **Nuance reviews every new setup.** A setup is the persona prompt plus its tools, or backend instructions plus tools. Nuance refuses prompts that ask the persona to give religious, spiritual or mental-health guidance, and a refusal shows as a 400 in the Vercel logs. Sam is framed as a *study partner* (like a literature or history classmate) who points people to a pastor, priest or rabbi for guidance. Keep that framing.
  - There's also a daily limit on new reviews, so change the prompt or tools rarely and in batches.
  - Per-call context goes through `append`, not the prompt, so it doesn't trigger a review.
- **Phone numbers** in tool results can end a session (only 988 and emergency numbers are allowed). Strip them from anything Sam receives.
- **Nuance limits** (see docs.nuancelabs.ai/how-it-works):
  - Daily credits, spent per minute on a call and reset at midnight UTC (6 PM Central, the owner's time zone).
  - An hourly start limit. It counts failed starts and token mints, and the SDK's automatic retries use it up.
  - A limit on conversations at once.
  - Exact numbers come only from `GET /usage` with the API key.
  - Out of daily credits gives 429 `credits_spent`; too many starts gives 429 `start_limit`; too many at once gives 409 `concurrency_limit`.
- **401 from Nuance** came from a badly pasted key. The token route trims quotes, whitespace and "Bearer " from the key, and logs only its last 4 characters.
- **Scrolling bug:** never scroll the page automatically. Only the transcript box follows new words, and only while the reader is at its bottom.
- **Vercel's disk is wiped between requests,** which is why the database is Turso and not a SQLite file.
- **Local testing:**
  - Run `npm run build`.
  - Run `NODE_ENV=production TURSO_DATABASE_URL=file:local.db APP_PASSCODE=test PORT=3123 npx next start`, then curl the routes with the `x-app-passcode: test` header.
  - Stop the server with `pkill -f next-server`.
  - Pin TypeScript to 5.
  - api.nuancelabs.ai and bible-api.com may be blocked from Claude's cloud container, so live calls can only be tested by the owner.
- `npm audit` flags postcss through Next; the fix needs Next 16 (a breaking change). Not done yet.

## Troubleshooting what the owner sees

| Message or symptom | Cause | Fix |
|---|---|---|
| "Nuance didn't accept the API key" | Wrong or mangled `NUANCE_API_KEY` | Copy a fresh key into Vercel, then redeploy |
| "Nuance refused the persona's setup" | AUP review refused the prompt or tools (400) | Read the Vercel logs for the reason, then reword `lib/persona.ts` |
| "Too many conversations were started in the last hour. Try again in about N minutes" | Hourly start limit (`start_limit`) | Wait the time shown; don't keep pressing Begin |
| "Today's conversation time is used up…" | Daily credits spent (`credits_spent`) | They return at midnight UTC (6 PM Central), or add credits on the Nuance platform |
| Old message "Too many conversations started this hour" | Before PR #10 this was shown for any 429 | Check the Vercel logs for the real `code` |
| "Another conversation is still running" | An old call holds the only spot | Close other tabs and wait a few minutes |
| Past sessions: "Memory isn't switched on yet" | Turso env vars missing | Add them, then redeploy |
| Past sessions: "Notes will be written soon" | No Anthropic key or no credits | Fix the key or credits. Notes catch up on their own |
| Microphone blocked | Browser permission | Allow the microphone for the site |

## Ideas for what's next

1. A clear wait time and fewer wasted starts; show Nuance usage in the app (offered, see above).
2. Reading plans, for example "John in 21 days", where Sam starts at the next chapter.
3. Export the study journal (all notes) as a document.
4. Word studies: the Hebrew or Greek behind a verse.
5. Highlight each verse as Sam reads it.
6. More public-domain translations and side-by-side comparison.
7. Gentle reminders to continue where you left off.
8. Upgrade to Next 16 for the security fix.
