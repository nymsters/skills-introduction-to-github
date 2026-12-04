"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActiveSessionError,
  ApiError,
  LegalRequiredError,
  MaintenanceError,
  MediaAccessError,
  PolicyCurfewError,
  WebRTCUnavailableError,
  createNuanceConversation,
  type Conversation,
  type ConversationStateValue,
  type ToolCall,
  type ToolOutput,
} from "@nuancelabs/js-sdk";
import {
  LIST_PAST_SESSIONS_TOOL_NAME,
  LOOKUP_PASSAGE_TOOL_NAME,
  RECALL_NOTES_TOOL_NAME,
  isTranslationId,
} from "@/lib/translations";

type Line = { id: string; who: "you" | "persona"; text: string; open?: boolean };
type Passage = { id: string; reference: string; translation: string; text: string; endsAt?: string };

type Props = {
  personaName: string;
  passcodeRequired: boolean;
  maxSessionSeconds: number;
};

const PASSCODE_KEY = "bible-companion:passcode";
const CLIENT_ID_KEY = "bible-companion:client-id";

/** Browser storage can be unavailable (private mode): never let it break the page. */
function readStorage(storage: () => Storage, key: string): string {
  try {
    return storage().getItem(key) ?? "";
  } catch {
    return "";
  }
}
function writeStorage(storage: () => Storage, key: string, value: string): void {
  try {
    storage().setItem(key, value);
  } catch {
    /* ignore */
  }
}

/** A random id for this browser, so a policy pause applies to one person only. */
function clientId(): string {
  let id = readStorage(() => localStorage, CLIENT_ID_KEY);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    id = crypto.randomUUID().replace(/-/g, "");
    writeStorage(() => localStorage, CLIENT_ID_KEY, id);
  }
  return id;
}

/** The transcript as the server stores it. */
function toMessages(lines: Line[]) {
  return lines.map((line) => ({ speaker: line.who, text: line.text })).filter((m) => m.text.trim() !== "");
}

/** Fetch JSON, or null when anything goes wrong: memory must never break a call. */
async function getJson<T>(url: string, passcode: string): Promise<T | null> {
  try {
    const response = await fetch(url, { headers: { "x-app-passcode": passcode } });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

const GREETING = "Greet the user warmly, introduce yourself, and ask which passage they'd like to explore today.";
const GREETING_WITH_NOTES =
  "Greet the user warmly by introducing yourself, mention in one sentence where you left off last time based on your notes from earlier sessions, then ask whether they'd like to pick that up or explore something new today.";

function friendlyError(error: unknown): string {
  if (error instanceof MediaAccessError && error.device === "camera") {
    return error.reason === "permission-denied"
      ? "Your browser blocked the camera. Allow it for this site, then try again."
      : "Your camera couldn't be opened. Check that no other app is using it.";
  }
  if (error instanceof MediaAccessError) {
    return error.reason === "permission-denied"
      ? "Your browser blocked the microphone. Allow it for this site and try again."
      : "Your microphone couldn't be opened. Check that one is connected and not in use.";
  }
  if (error instanceof ActiveSessionError) return "Another conversation is still running. End it, then try again.";
  if (error instanceof PolicyCurfewError) return error.message;
  if (error instanceof LegalRequiredError) {
    return "The Nuance account behind this app still needs to accept the developer agreement on the Nuance platform.";
  }
  if (error instanceof MaintenanceError) return error.message;
  if (error instanceof WebRTCUnavailableError) {
    return "This browser can't make calls (WebRTC is off). Try another browser or turn off privacy extensions for this site.";
  }
  if (error instanceof ApiError) {
    if (error.code === "credits_spent") return "Today's conversation credits are used up. They renew at midnight UTC.";
    if (error.code === "legal_blocked") return "Nuance isn't offered in your region yet.";
    if (error.status === 401) return "The session was refused. Try again.";
    return `Nuance refused the conversation (${error.code ?? error.status}).`;
  }
  return error instanceof Error && error.message ? error.message : "Something went wrong starting the conversation.";
}

export default function StudyCall({ personaName, passcodeRequired, maxSessionSeconds }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const selfViewRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const conversationRef = useRef<Conversation | null>(null);
  const passcodeRef = useRef("");
  const transcriptRef = useRef<HTMLElement>(null);
  // Follow new words only while the reader is at the bottom of the transcript.
  const followTranscriptRef = useRef(true);
  // Memory: the saved session for this call and the notes from earlier ones.
  const sessionIdRef = useRef<string | null>(null);
  const notesRef = useRef<Promise<string> | null>(null);
  const linesRef = useRef<Line[]>([]);
  const savedRef = useRef("");

  const [passcode, setPasscode] = useState("");
  const [state, setState] = useState<ConversationStateValue>("idle");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [presented, setPresented] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [passages, setPassages] = useState<Passage[]>([]);

  useEffect(() => {
    const saved = readStorage(() => sessionStorage, PASSCODE_KEY);
    setPasscode(saved);
    passcodeRef.current = saved;
  }, []);

  // Count down locally between the SDK's time-remaining updates.
  useEffect(() => {
    if (secondsLeft === null || state !== "connected") return;
    const timer = setInterval(() => setSecondsLeft((s) => (s === null ? s : Math.max(0, s - 1))), 1000);
    return () => clearInterval(timer);
  }, [secondsLeft === null, state]); // eslint-disable-line react-hooks/exhaustive-deps

  // Autosave the transcript a few seconds after it changes.
  useEffect(() => {
    linesRef.current = lines;
    const id = sessionIdRef.current;
    if (!id || lines.length === 0) return;
    const timer = setTimeout(() => {
      const body = JSON.stringify({ messages: toMessages(lines) });
      if (body === savedRef.current) return;
      savedRef.current = body;
      void fetch(`/api/sessions/${id}/messages`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "x-app-passcode": passcodeRef.current },
        body,
      }).catch(() => undefined);
    }, 4000);
    return () => clearTimeout(timer);
  }, [lines]);

  /** Saves the last words and asks the server to write this session's notes. */
  const finishSession = useCallback((reason: string) => {
    const id = sessionIdRef.current;
    if (!id) return;
    sessionIdRef.current = null;
    const body = JSON.stringify({ reason, messages: toMessages(linesRef.current) });
    void fetch(`/api/sessions/${id}/end`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-app-passcode": passcodeRef.current },
      body,
      // Lets the save finish even if the page is closing (small bodies only).
      keepalive: body.length < 60000,
    }).catch(() => undefined);
  }, []);

  // Closing the tab mid-call: still save the conversation.
  useEffect(() => {
    const onHide = () => finishSession("closed");
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [finishSession]);

  useEffect(() => {
    // Scroll the transcript box itself, never the page, so you can read elsewhere.
    const box = transcriptRef.current;
    if (box && followTranscriptRef.current) box.scrollTop = box.scrollHeight;
  }, [lines]);

  const runTool = useCallback(async (call: ToolCall): Promise<ToolOutput> => {
    const args = call.arguments ?? {};
    const sessionId = sessionIdRef.current;
    if (call.name === RECALL_NOTES_TOOL_NAME || call.name === LIST_PAST_SESSIONS_TOOL_NAME) {
      const query = new URLSearchParams(
        call.name === RECALL_NOTES_TOOL_NAME
          ? { scope: "passage", reference: typeof args.reference === "string" ? args.reference : "" }
          : { scope: "list" },
      );
      if (sessionId) query.set("sessionId", sessionId);
      const result = await getJson<{ enabled: boolean; notes: string; error?: string }>(`/api/memory?${query}`, passcodeRef.current);
      if (!result) return { error: { message: "The saved notes couldn't be reached." } };
      if (!result.enabled) return { notes: "Saved notes aren't switched on for this app yet, so there's nothing to look back on." };
      return result.error ? { error: { message: result.error } } : { notes: result.notes };
    }
    if (call.name !== LOOKUP_PASSAGE_TOOL_NAME || typeof args.reference !== "string") {
      return { error: { message: `Can't run ${call.name} with these arguments.` } };
    }
    const translation = isTranslationId(args.translation) ? args.translation : "web";
    const query = new URLSearchParams({ reference: args.reference, translation });
    if (sessionId) query.set("sessionId", sessionId);
    try {
      const response = await fetch(`/api/verse?${query}`, {
        headers: { "x-app-passcode": passcodeRef.current },
      });
      const result = (await response.json()) as
        | { ok: true; reference: string; translation: string; text: string; truncated: boolean; endsAt?: string; past_notes?: string }
        | { ok: false; message: string };
      if (!result.ok) return { error: { message: result.message } };
      setPassages((list) => [
        { id: call.callId, reference: result.reference, translation: result.translation, text: result.text, endsAt: result.endsAt },
        ...list,
      ]);
      return result;
    } catch {
      return { error: { message: "The passage lookup didn't answer." } };
    }
  }, []);

  // One conversation object for the page; connect() starts a new call each time.
  useEffect(() => {
    const conversation = createNuanceConversation({
      token: async () => {
        const response = await fetch("/api/nuance-token", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-app-passcode": passcodeRef.current },
          body: JSON.stringify({ clientId: clientId() }),
        });
        if (!response.ok) throw new Error(await response.text());
        return ((await response.json()) as { token: string }).token;
      },
      maxSessionSeconds,
      // Your camera starts off; the "Turn on my camera" button lets the persona see you.
      mediaDevices: { cameraEnabled: false },
    });
    conversationRef.current = conversation;

    const offChange = conversation.onChange((event) => {
      switch (event.type) {
        case "state-changed":
          setState(event.state);
          if (event.state === "connecting") setStatus("Connecting…");
          if (event.state === "queued") setStatus("The service is busy; trying again…");
          if (event.state === "disconnected") {
            setPresented(false);
            setCameraOn(false);
            setSecondsLeft(null);
          }
          break;
        case "avatar-preparing":
          setStatus(`${personaName} is getting ready (this can take up to half a minute)…`);
          break;
        case "join-slow":
          setStatus("Still connecting… a VPN or privacy extension can block calls.");
          break;
        case "tracks-changed":
          if (videoRef.current) conversation.avatar.videoTrack?.attach(videoRef.current);
          if (audioRef.current) conversation.avatar.audioTrack?.attach(audioRef.current);
          if (selfViewRef.current) conversation.user.videoTrack?.attach(selfViewRef.current);
          setCameraOn(conversation.user.isVideoEnabled);
          break;
        case "avatar-presented":
          setPresented(true);
          setStatus("");
          void (async () => {
            // Give the persona its notes from earlier sessions before it speaks.
            const notes = (await notesRef.current?.catch(() => "")) ?? "";
            if (notes) await conversation.append("thinking", notes.slice(0, 2000)).catch(() => undefined);
            await conversation.sendInterfaceEvent({
              type: "response.create",
              response: { instructions: notes ? GREETING_WITH_NOTES : GREETING },
            });
          })();
          break;
        case "time-remaining":
          setSecondsLeft(event.secondsRemaining);
          break;
        case "network-changed":
          if (event.quality === "poor") setStatus("Your connection is weak; audio may break up.");
          if (event.quality === "good") setStatus("");
          break;
        case "session-ended":
          setStatus(
            event.reason === "time-limit"
              ? "Time's up for this conversation. Start another whenever you like."
              : event.reason === "policy-violation"
                ? event.message ?? "The conversation was ended by a safety check."
                : "The conversation has ended.",
          );
          setLines((all) => all.map((line) => ({ ...line, open: false })));
          finishSession(event.reason);
          break;
      }
    });

    const offEvents = conversation.onInterfaceEvent((event) => {
      const type = event.type;
      if (type === "session.input_transcript.done" && typeof event.transcript === "string") {
        const text = event.transcript.trim();
        if (!text) return;
        const id = String(event.event_id ?? crypto.randomUUID());
        const replaces = typeof event.replaces_event_id === "string" ? event.replaces_event_id : null;
        setLines((all) => {
          if (replaces && all.some((l) => l.id === replaces)) {
            return all.map((l) => (l.id === replaces ? { ...l, id, text } : l));
          }
          // Your turn settles as the persona starts replying: keep it before that reply.
          const last = all[all.length - 1];
          const mine: Line = { id, who: "you", text };
          return last?.who === "persona" && last.open ? [...all.slice(0, -1), mine, last] : [...all, mine];
        });
      } else if (type === "session.output_transcript.delta" && typeof event.delta === "string") {
        const delta = event.delta;
        setLines((all) => {
          const last = all[all.length - 1];
          if (last?.who === "persona" && last.open) {
            return [...all.slice(0, -1), { ...last, text: last.text + delta }];
          }
          return [...all, { id: crypto.randomUUID(), who: "persona", text: delta.trimStart(), open: true }];
        });
      } else if (type === "session.output_audio.done") {
        setLines((all) => all.map((line) => (line.open ? { ...line, open: false } : line)));
      }
    });

    const offTools = conversation.onToolCall(async (call) => {
      await conversation.sendToolResult(call.callId, await runTool(call));
    });

    return () => {
      offChange();
      offEvents();
      offTools();
      void conversation.disconnect();
      conversationRef.current = null;
    };
  }, [maxSessionSeconds, personaName, runTool, finishSession]);

  const start = async () => {
    const conversation = conversationRef.current;
    if (!conversation) return;
    if (passcodeRequired && !passcodeRef.current) {
      setError("Enter the passphrase first.");
      return;
    }
    setError("");
    setStatus("Connecting…");
    setLines([]);
    linesRef.current = [];
    savedRef.current = "";
    followTranscriptRef.current = true;
    setMuted(false);
    // Start a saved session and fetch the notes from earlier ones while the call connects.
    const passcode = passcodeRef.current;
    sessionIdRef.current = null;
    notesRef.current = (async () => {
      const session = await fetch("/api/sessions", { method: "POST", headers: { "x-app-passcode": passcode } })
        .then((r) => (r.ok ? (r.json() as Promise<{ sessionId: string | null }>) : null))
        .catch(() => null);
      sessionIdRef.current = session?.sessionId ?? null;
      const query = new URLSearchParams({ scope: "recent" });
      if (session?.sessionId) query.set("sessionId", session.sessionId);
      const memory = await getJson<{ notes: string }>(`/api/memory?${query}`, passcode);
      return memory?.notes ?? "";
    })();
    try {
      await conversation.connect();
    } catch (e) {
      setStatus("");
      setError(friendlyError(e));
      void notesRef.current?.then(() => finishSession("not-started"));
    }
  };

  const end = () => void conversationRef.current?.disconnect();

  const toggleMute = async () => {
    const conversation = conversationRef.current;
    if (!conversation || state !== "connected") return;
    if (conversation.user.isMuted) await conversation.user.unmuteAudio();
    else await conversation.user.muteAudio();
    setMuted(conversation.user.isMuted);
  };

  const toggleCamera = async () => {
    const conversation = conversationRef.current;
    if (!conversation || state !== "connected") return;
    setError("");
    try {
      if (conversation.user.isVideoEnabled) await conversation.user.disableVideo();
      else await conversation.user.enableVideo();
      if (selfViewRef.current) conversation.user.videoTrack?.attach(selfViewRef.current);
    } catch (e) {
      setError(friendlyError(e));
    }
    setCameraOn(conversation.user.isVideoEnabled);
  };

  const live = state === "connecting" || state === "queued" || state === "connected";
  const minutes = secondsLeft === null ? null : `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`;

  return (
    <div className="study">
      <section className="stage" aria-label={`Conversation with ${personaName}`}>
        <div className={`video-frame ${presented ? "is-live" : ""}`}>
          <video ref={videoRef} autoPlay playsInline muted />
          <audio ref={audioRef} autoPlay />
          <video
            ref={selfViewRef}
            className="self-view"
            hidden={!cameraOn || !presented}
            autoPlay
            playsInline
            muted
            aria-label="Your camera"
          />
          {!presented && (
            <div className="video-placeholder">
              <svg className="placeholder-icon" width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
                <path d="M12 6c-2-1.5-5-2-8-1.5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-13c-3-.5-6 0-8 1.5z" />
                <path d="M12 6v13" />
              </svg>
              <p className="placeholder-title">{live ? status || "Connecting…" : `Ponder scripture with ${personaName}`}</p>
              {!live && <p className="placeholder-sub">A quiet conversation. Your camera stays off unless you turn it on.</p>}
            </div>
          )}
        </div>

        <div className="controls">
          {!live && passcodeRequired && (
            <input
              className="passcode"
              type="password"
              placeholder="Passphrase"
              autoComplete="current-password"
              value={passcode}
              onChange={(e) => {
                setPasscode(e.target.value);
                passcodeRef.current = e.target.value;
                writeStorage(() => sessionStorage, PASSCODE_KEY, e.target.value);
              }}
              onKeyDown={(e) => e.key === "Enter" && void start()}
            />
          )}
          {live ? (
            <>
              <button type="button" className="secondary" onClick={toggleMute} disabled={state !== "connected"}>
                {muted ? "Unmute" : "Pause my mic"}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => void toggleCamera()}
                disabled={state !== "connected"}
                aria-pressed={cameraOn}
              >
                {cameraOn ? "Turn off my camera" : "Turn on my camera"}
              </button>
              <button type="button" className="danger" onClick={end}>
                Hang up
              </button>
            </>
          ) : (
            <button type="button" className="primary" onClick={() => void start()}>
              Begin conversation
            </button>
          )}
        </div>
        <p className="status" role="status">
          {error ? <span className="error">{error}</span> : presented ? status : ""}
          {minutes && presented && <span className="timer"> {minutes} left</span>}
        </p>
      </section>

      <section
        ref={transcriptRef}
        className="panel transcript"
        aria-label="Transcript"
        onScroll={(e) => {
          const box = e.currentTarget;
          followTranscriptRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
      >
        <h2>Conversation</h2>
        {lines.length === 0 ? (
          <p className="empty">What you and {personaName} say will appear here.</p>
        ) : (
          <ol>
            {lines.map((line) => (
              <li key={line.id} className={line.who}>
                <span className="who">{line.who === "you" ? "You" : personaName}</span>
                <span className="text">{line.text}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="manuscript passages" aria-label="Passages">
        {passages.length === 0 ? (
          <div className="page-empty">
            <h2>Your passage will appear here</h2>
            <div className="rule" />
            <p>
              Ask {personaName} to read something, such as “Let’s read Psalm 23” or “Can we look at the parable of the
              prodigal son?”, and the exact text appears on this page so you can read along.
            </p>
          </div>
        ) : (
          passages.map((p, index) => (
            <article key={p.id} className={index === 0 ? "passage current" : "passage earlier"}>
              <header className="passage-head">
                {index === 0 ? <h2>{p.reference}</h2> : <h3>{p.reference}</h3>}
                <span className="translation">{p.translation}</span>
              </header>
              {index === 0 && <div className="rule" />}
              {index === 0 ? (
                <p className="passage-text">
                  <span className="dropcap">{p.text.charAt(0)}</span>
                  {p.text.slice(1)}
                </p>
              ) : (
                <p className="passage-text">{p.text}</p>
              )}
              {p.endsAt && <p className="more">Continues after {p.endsAt}…</p>}
            </article>
          ))
        )}
      </section>
    </div>
  );
}
