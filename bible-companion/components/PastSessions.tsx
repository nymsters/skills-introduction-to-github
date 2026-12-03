"use client";

import { useCallback, useEffect, useState } from "react";

type Session = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  summary: string | null;
  observations: string[];
  openQuestions: string[];
  status: string;
  passages: string[];
};
type Message = { speaker: "you" | "persona"; text: string };

const PASSCODE_KEY = "bible-companion:passcode";

function readPasscode(): string {
  try {
    return sessionStorage.getItem(PASSCODE_KEY) ?? "";
  } catch {
    return "";
  }
}
function savePasscode(value: string): void {
  try {
    sessionStorage.setItem(PASSCODE_KEY, value);
  } catch {
    /* ignore */
  }
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: "short", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const STATUS_TEXT: Record<string, string> = {
  open: "In progress, or the notes are still to be written.",
  pending: "Notes will be written soon.",
  failed: "The notes couldn't be written for this one.",
  too_short: "Too short for notes.",
};

export default function PastSessions({ personaName, passcodeRequired }: { personaName: string; passcodeRequired: boolean }) {
  const [passcode, setPasscode] = useState("");
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Record<string, Message[] | "loading">>({});

  const load = useCallback(async (code: string) => {
    setError("");
    try {
      const response = await fetch("/api/sessions", { headers: { "x-app-passcode": code } });
      if (response.status === 401) {
        setSessions(null);
        setError(code ? "That passphrase didn't work." : "");
        return;
      }
      if (!response.ok) throw new Error(await response.text());
      const data = (await response.json()) as { enabled: boolean; sessions: Session[] };
      setEnabled(data.enabled);
      setSessions(data.sessions);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't load past sessions.");
    }
  }, []);

  useEffect(() => {
    const saved = readPasscode();
    setPasscode(saved);
    if (saved || !passcodeRequired) void load(saved);
  }, [load, passcodeRequired]);

  const toggle = async (id: string) => {
    if (open[id]) {
      setOpen(({ [id]: _, ...rest }) => rest);
      return;
    }
    setOpen((all) => ({ ...all, [id]: "loading" }));
    const response = await fetch(`/api/sessions/${id}`, { headers: { "x-app-passcode": passcode } }).catch(() => null);
    const data = response?.ok ? ((await response.json()) as { messages: Message[] }) : { messages: [] };
    setOpen((all) => ({ ...all, [id]: data.messages }));
  };

  if (sessions === null) {
    return (
      <section className="panel sessions-gate">
        {passcodeRequired && (
          <form
            className="controls"
            onSubmit={(e) => {
              e.preventDefault();
              savePasscode(passcode);
              void load(passcode);
            }}
          >
            <input
              className="passcode"
              type="password"
              placeholder="Passphrase"
              autoComplete="current-password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
            />
            <button type="submit" className="primary">
              Show past sessions
            </button>
          </form>
        )}
        <p className="status">{error ? <span className="error">{error}</span> : passcodeRequired ? "" : "Loading…"}</p>
      </section>
    );
  }

  if (!enabled) {
    return (
      <section className="manuscript page-empty">
        <h2>Memory isn’t switched on yet</h2>
        <div className="rule" />
        <p>Once the study-notes database is connected, every conversation with {personaName} is saved here with short notes.</p>
      </section>
    );
  }

  if (sessions.length === 0) {
    return (
      <section className="manuscript page-empty">
        <h2>No sessions yet</h2>
        <div className="rule" />
        <p>After your first conversation with {personaName}, it will appear here with notes on what you read and noticed.</p>
      </section>
    );
  }

  return (
    <ol className="session-list">
      {sessions.map((s) => {
        const transcript = open[s.id];
        return (
          <li key={s.id} className="manuscript session">
            <header className="passage-head">
              <h2>{s.passages.length ? s.passages.slice(0, 4).join(" · ") : "Conversation"}</h2>
              <span className="translation">{when(s.startedAt)}</span>
            </header>
            <div className="rule" />
            {s.summary ? <p className="session-summary">{s.summary}</p> : <p className="more">{STATUS_TEXT[s.status] ?? ""}</p>}
            {s.observations.length > 0 && (
              <>
                <h3>What you noticed</h3>
                <ul>{s.observations.map((o, i) => <li key={i}>{o}</li>)}</ul>
              </>
            )}
            {s.openQuestions.length > 0 && (
              <>
                <h3>Open questions</h3>
                <ul>{s.openQuestions.map((q, i) => <li key={i}>{q}</li>)}</ul>
              </>
            )}
            <button type="button" className="secondary transcript-toggle" onClick={() => void toggle(s.id)} aria-expanded={Boolean(transcript)}>
              {transcript ? "Hide the conversation" : "Read the conversation"}
            </button>
            {transcript === "loading" && <p className="more">Loading…</p>}
            {Array.isArray(transcript) && (
              <ol className="session-transcript">
                {transcript.length === 0 && <li>Nothing was saved for this one.</li>}
                {transcript.map((m, i) => (
                  <li key={i} className={m.speaker}>
                    <span className="who">{m.speaker === "you" ? "You" : personaName}</span> {m.text}
                  </li>
                ))}
              </ol>
            )}
          </li>
        );
      })}
    </ol>
  );
}
