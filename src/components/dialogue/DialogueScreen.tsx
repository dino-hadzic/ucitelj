"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MentorPortrait } from "@/components/mentor/MentorPortrait";
import { BlockBar, Notice, PixelButton, PixelFrame } from "@/components/pixel";
import { ProgressPanel } from "@/components/progress/ProgressPanel";
import { usePrefs } from "@/components/providers/PrefsProvider";
import { MENTOR_NAME, type Expression } from "@/domain/personalities/personalities";
import { api, ApiError } from "@/lib/api";
import type { MessageDTO, SessionView, TurnResponse } from "@/lib/types";
import { RichText } from "./RichText";
import { blip, useTypewriter } from "./useTypewriter";

const STATE_LABEL: Record<string, string> = {
  idle: "conversation",
  intent_confirmation: "conversation",
  diagnostic: "diagnostic",
  diagnostic_completed: "diagnostic",
  skill_map_review: "skill map",
  teaching: "learning",
  misconception_resolution: "learning",
  concept_retesting: "learning",
  spaced_review: "learning",
  final_assessment: "final assessment",
  completed: "complete",
  paused: "paused",
};

const STARTERS = ["Teach me recursion", "Help me master the basics of statistics", "What is entropy?", "I want to understand neural networks properly"];

export function DialogueScreen({ initial }: { initial: SessionView }) {
  const router = useRouter();
  const { prefs, theme, motion } = usePrefs();
  const [view, setView] = useState(initial);
  const [messages, setMessages] = useState<MessageDTO[]>(initial.messages);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; code: string; detail?: string; retryText: string | null } | null>(null);
  const [animId, setAnimId] = useState<string | null>(null);
  const [showProgress, setShowProgress] = useState(false);
  const [typing, setTyping] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const lastMentor = useMemo(() => [...messages].reverse().find((m) => m.role === "mentor"), [messages]);
  const currentQuestion = view.session.state === "completed" ? null : (lastMentor?.question ?? null);
  const animating = animId !== null;

  const expression: Expression = pending ? "thinking" : typing && !animating ? "listening" : (lastMentor?.expression ?? "idle");

  const scrollDown = useCallback(() => {
    requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: motion ? "smooth" : "auto" }));
  }, [motion]);
  useEffect(scrollDown, [messages.length, pending, scrollDown]);

  const refreshView = useCallback(async () => {
    const v = await api<SessionView>(`/api/v1/sessions/${view.session.id}`);
    setView(v);
  }, [view.session.id]);

  const send = useCallback(
    async (raw: string | null) => {
      if (pending) return;
      const value = raw?.trim() ?? null;
      if (raw !== null && !value) return;
      setError(null);
      setPending(true);
      if (value) {
        setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "user", content: value, question: null, expression: null, meta: null, createdAt: new Date().toISOString() }]);
        setText("");
      }
      try {
        const r = await api<TurnResponse>(`/api/v1/sessions/${view.session.id}/turn`, { body: { text: value, version: view.session.version } });
        if (r.redirectSessionId) {
          router.push(`/learn/${r.redirectSessionId}`);
          return;
        }
        setMessages((m) => [...m.filter((x) => !x.id.startsWith("local-")), ...r.messages]);
        setView((v) => ({ ...v, session: r.session, skillMap: r.skillMap }));
        const newest = [...r.messages].reverse().find((x) => x.role === "mentor");
        if (newest && prefs.typewriter && motion) setAnimId(newest.id);
        if (showProgress || r.messages.some((x) => x.meta?.showMap || x.meta?.levelChanges?.length)) refreshView().catch(() => {});
        if (r.followUpError) setError({ message: r.followUpError.message, code: r.followUpError.code, detail: r.followUpError.reason, retryText: null });
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(0, "error", "Something went wrong.");
        setMessages((m) => m.filter((x) => !x.id.startsWith("local-")));
        if (value) setText(value); // keep the learner's words for retry
        if (err.code === "conflict") await refreshView().then(() => {}).catch(() => {});
        setError({ message: err.message, code: err.code, detail: typeof err.extra.reason === "string" ? err.extra.reason : undefined, retryText: value });
      } finally {
        setPending(false);
        setTimeout(() => input.current?.focus(), 0);
      }
    },
    [pending, view.session.id, view.session.version, prefs.typewriter, motion, router, showProgress, refreshView],
  );

  // Global keys: Space/Enter (outside the textarea) skip the typewriter; Esc closes the drawer.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowProgress(false);
      if (animating && (e.key === " " || e.key === "Enter") && document.activeElement !== input.current) {
        e.preventDefault();
        setAnimId(null);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [animating]);

  const openProgress = async () => {
    setShowProgress(true);
    refreshView().catch(() => {});
  };

  const noProvider = error?.code === "no_provider" || error?.code === "no_model" || error?.code === "provider_config";
  const state = view.session.state;
  const portraitSize = 176;

  return (
    <div className="mx-auto flex h-dvh max-w-6xl flex-col px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-[max(env(safe-area-inset-top),0.5rem)] sm:px-5">
      {/* header */}
      <header className="flex items-center justify-between gap-2 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/sessions" className="shrink-0 tracking-widest" style={{ color: "var(--c-accent)" }} aria-label="All sessions">
            ♦ UČITELJ
          </Link>
          <span className="hidden truncate text-sm opacity-70 sm:inline" title={view.session.topic ?? view.session.title}>
            {view.session.topic ?? view.session.title} · {STATE_LABEL[state] ?? state}
          </span>
        </div>
        <nav className="flex shrink-0 items-center gap-1" aria-label="Session">
          {view.skillMap && (
            <PixelButton variant="ghost" onClick={openProgress} aria-label={`Progress, ${view.skillMap.overall} percent`}>
              <span className="hidden sm:inline">Progress</span> <span className="font-dialogue">{view.skillMap.overall}%</span>
            </PixelButton>
          )}
          <Link href="/sessions" className="px-btn ghost">Sessions</Link>
          <Link href="/settings" className="px-btn ghost" aria-label="Settings">⚙<span className="hidden sm:inline">&nbsp;Settings</span></Link>
        </nav>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* mentor column (desktop) */}
        <aside className="hidden flex-col items-center gap-3 lg:flex" aria-label="Mentor">
          <PixelFrame className="flex flex-col items-center">
            <MentorPortrait expression={expression} palette={theme.portrait} size={portraitSize + 16} animate={motion} speaking={animating} />
          </PixelFrame>
          <div className="text-center">
            <p className="tracking-[0.3em]" style={{ color: "var(--c-accent)" }}>{MENTOR_NAME.toUpperCase()}</p>
            <p className="px-label">{expression}</p>
          </div>
          {view.skillMap && (
            <button onClick={openProgress} className="w-full text-left font-dialogue" aria-label="Open progress">
              <PixelFrame variant="flat" className="w-full !p-3">
                <p className="px-label mb-1">{view.skillMap.topic}</p>
                {view.skillMap.rows.filter((r) => !r.isBranch).slice(0, 8).map((r) => (
                  <p key={r.key} className="flex justify-between gap-2 text-base leading-tight">
                    <span className="truncate" style={{ color: r.isFocus ? "var(--c-accent)" : undefined }}>{r.name}</span>
                    <BlockBar value={r.level} cells={5} label={`${r.name} ${r.level} of 5`} />
                  </p>
                ))}
              </PixelFrame>
            </button>
          )}
        </aside>

        {/* dialogue column */}
        <section className="flex min-h-0 min-w-0 flex-col gap-3" aria-label="Dialogue">
          {/* mobile mentor strip */}
          <div className="flex items-center gap-3 lg:hidden">
            <PixelFrame variant="flat" className="!p-1.5">
              <MentorPortrait expression={expression} palette={theme.portrait} size={64} animate={motion} speaking={animating} />
            </PixelFrame>
            <div className="min-w-0">
              <p className="tracking-[0.25em]" style={{ color: "var(--c-accent)" }}>{MENTOR_NAME.toUpperCase()}</p>
              <p className="truncate text-sm opacity-70">{view.session.topic ?? "—"} · {STATE_LABEL[state] ?? state}</p>
            </div>
          </div>

          <PixelFrame className="flex min-h-0 flex-1 flex-col !p-0">
            <div ref={scroller} className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6" role="log" aria-live="off" aria-label="Conversation history">
              {messages.length === 0 && <Welcome onPick={(s) => send(s)} disabled={pending} />}
              {messages.map((m) => (
                <MessageItem key={m.id} m={m} animate={m.id === animId} onDone={() => setAnimId((a) => (a === m.id ? null : a))} sound={prefs.sound} cps={prefs.textSpeed} />
              ))}
              {pending && (
                <p className="font-dialogue thinking-dots" style={{ color: "var(--c-dim)" }} aria-live="polite">
                  {MENTOR_NAME} is thinking<span>.</span><span>.</span><span>.</span>
                </p>
              )}
            </div>
          </PixelFrame>

          {error && (
            <div className="flex flex-wrap items-center gap-2">
              <Notice tone="error" code={error.code} detail={error.detail}>{error.message}</Notice>
              {noProvider ? (
                <Link href="/settings?tab=ai" className="px-btn primary">Configure AI</Link>
              ) : (
                <PixelButton onClick={() => send(error.retryText)} disabled={pending}>Retry</PixelButton>
              )}
            </div>
          )}

          {state === "paused" && (
            <Notice>Paused. Send anything to continue — nothing was lost.</Notice>
          )}

          <Composer
            inputRef={input}
            text={text}
            setText={setText}
            onSend={() => send(text)}
            disabled={pending}
            animating={animating}
            onSkip={() => setAnimId(null)}
            onTyping={setTyping}
            placeholder={currentQuestion ? "Your answer…" : state === "completed" ? "Ask a follow-up question…" : "What do you want to understand?"}
          />
          <QuickCommands state={state} hasQuestion={!!currentQuestion} disabled={pending} onCommand={(c) => send(c)} lastMentorText={lastMentor ? [lastMentor.content, lastMentor.question].filter(Boolean).join(" ") : ""} />
        </section>
      </div>

      {showProgress && view.skillMap && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onClick={() => setShowProgress(false)}>
          <div className="h-full w-full max-w-md p-3" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Progress">
            <ProgressPanel map={view.skillMap} skills={view.skills} onClose={() => setShowProgress(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

function Welcome({ onPick, disabled }: { onPick: (s: string) => void; disabled: boolean }) {
  return (
    <div className="font-dialogue space-y-4">
      <p>
        <span style={{ color: "var(--c-accent)" }}>{MENTOR_NAME}:</span> You came here to understand something. Name it. Ask me a question and I&apos;ll answer it — or ask me to <em>teach</em> you, and we will do this properly.
      </p>
      <div className="flex flex-wrap gap-2">
        {STARTERS.map((s) => (
          <PixelButton key={s} onClick={() => onPick(s)} disabled={disabled} className="!normal-case !tracking-normal font-dialogue !text-lg">
            {s}
          </PixelButton>
        ))}
      </div>
    </div>
  );
}

function MessageItem({ m, animate, onDone, sound, cps }: { m: MessageDTO; animate: boolean; onDone: () => void; sound: boolean; cps: number }) {
  const full = m.content;
  const counter = useRef(0);
  const { shown, done, skip } = useTypewriter(full, {
    enabled: animate,
    cps,
    onTick: sound ? (ch) => { if (ch.trim() && counter.current++ % 3 === 0) blip(); } : undefined,
  });
  useEffect(() => {
    if (animate && done) onDone();
  }, [animate, done, onDone]);
  useEffect(() => {
    if (!animate) skip();
  }, [animate, skip]);

  if (m.role === "system") return <p className="px-label text-center">{m.content}</p>;
  if (m.role === "user") {
    return (
      <div className="fade-in ml-auto max-w-[85%] text-right">
        <p className="px-label">You</p>
        <div className="font-dialogue inline-block text-left" style={{ color: "color-mix(in srgb, var(--c-text) 80%, var(--c-dim))" }}>
          <RichText text={m.content} />
        </div>
      </div>
    );
  }
  const showQuestion = !animate || done;
  return (
    <div className="fade-in max-w-[95%] space-y-2" onClick={animate ? skip : undefined}>
      <p className="px-label" style={{ color: "var(--c-accent)" }}>{MENTOR_NAME}</p>
      {/* Screen readers get the full text at once; the animated copy is hidden from them. */}
      <div className="sr-only" aria-live="polite">{[m.content, m.question].filter(Boolean).join(" ")}</div>
      <div className={`font-dialogue ${animate && !done ? "caret" : ""}`} aria-hidden>
        {full && <RichText text={animate ? shown : full} />}
      </div>
      {m.meta?.levelChanges?.map((c, i) => (
        <p key={i} className="font-dialogue text-base" style={{ color: c.to > c.from ? "#7dffb0" : "#ff8a8a" }}>
          {c.to > c.from ? "▲" : "▼"} {c.name}: {c.from} → {c.to}/5{" "}
          <span className="opacity-70">({c.reason === "earned" ? "demonstrated" : c.reason === "placement" ? "placement" : c.reason.replace("_", " ")})</span>
        </p>
      ))}
      {m.meta?.exportText && showQuestion && <ExportBlock text={m.meta.exportText} />}
      {m.question && showQuestion && (
        <PixelFrame variant="accent" className="fade-in !py-3">
          <p className="px-label mb-1" style={{ color: "var(--c-accent)" }}>Question</p>
          <div className="font-dialogue"><RichText text={m.question} /></div>
        </PixelFrame>
      )}
    </div>
  );
}

function ExportBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <pre className="blocks max-h-60 overflow-auto p-3 text-sm" style={{ background: "color-mix(in srgb, var(--c-dim) 15%, transparent)" }}>{text}</pre>
      <div className="flex gap-2">
        <PixelButton onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</PixelButton>
        <PixelButton onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = "ucitelj-state.txt"; a.click(); }}>Download</PixelButton>
      </div>
    </div>
  );
}

type SpeechRec = { start: () => void; stop: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; interimResults: boolean; lang: string };

function Composer({ inputRef, text, setText, onSend, disabled, animating, onSkip, onTyping, placeholder }: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  text: string;
  setText: (s: string) => void;
  onSend: () => void;
  disabled: boolean;
  animating: boolean;
  onSkip: () => void;
  onTyping: (b: boolean) => void;
  placeholder: string;
}) {
  const [listening, setListening] = useState(false);
  const rec = useRef<SpeechRec | null>(null);
  const [hasSpeech, setHasSpeech] = useState(false);
  useEffect(() => {
    setHasSpeech(typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window));
  }, []);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text, inputRef]);

  const toggleMic = () => {
    if (listening) return rec.current?.stop();
    const W = window as unknown as Record<string, new () => SpeechRec>;
    const R = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!R) return;
    const r = new R();
    r.interimResults = false;
    r.lang = navigator.language || "en-US";
    r.onresult = (e) => setText(`${text}${text ? " " : ""}${Array.from(e.results).map((x) => x[0].transcript).join(" ")}`);
    r.onend = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };

  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
    >
      <label htmlFor="answer" className="sr-only">Your message. Enter sends, Shift+Enter adds a new line.</label>
      <textarea
        id="answer"
        ref={inputRef}
        rows={1}
        className="px-input min-h-[52px]"
        placeholder={placeholder}
        value={text}
        maxLength={8000}
        onChange={(e) => {
          setText(e.target.value);
          onTyping(e.target.value.length > 0);
        }}
        onBlur={() => onTyping(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (animating) onSkip();
            else if (!disabled) onSend();
          }
        }}
        autoFocus
      />
      {hasSpeech && (
        <PixelButton onClick={toggleMic} aria-pressed={listening} aria-label={listening ? "Stop voice input" : "Voice input"} className="shrink-0 !px-3">
          {listening ? "■ STOP" : "MIC"}
        </PixelButton>
      )}
      <PixelButton type="submit" variant="primary" disabled={disabled || !text.trim()} className="shrink-0" heart={false}>
        Send
      </PixelButton>
    </form>
  );
}

function QuickCommands({ state, hasQuestion, disabled, onCommand, lastMentorText }: { state: string; hasQuestion: boolean; disabled: boolean; onCommand: (c: string) => void; lastMentorText: string }) {
  const [speaking, setSpeaking] = useState(false);
  const [hasTTS, setHasTTS] = useState(false);
  useEffect(() => setHasTTS("speechSynthesis" in window), []);
  const learning = ["teaching", "misconception_resolution", "concept_retesting", "spaced_review"].includes(state);
  const speak = () => {
    if (!("speechSynthesis" in window)) return;
    if (speaking) {
      speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(lastMentorText);
    u.rate = 0.95;
    u.pitch = 0.8;
    u.onend = () => setSpeaking(false);
    setSpeaking(true);
    speechSynthesis.speak(u);
  };
  return (
    <div className="-mx-1 flex items-center gap-1 overflow-x-auto whitespace-nowrap px-1 text-xs [scrollbar-width:none]" aria-label="Quick commands">
      {state === "skill_map_review" && <PixelButton disabled={disabled} onClick={() => onCommand("Let's start where you suggest.")}>Start there</PixelButton>}
      {learning && hasQuestion && <PixelButton variant="ghost" disabled={disabled} onClick={() => onCommand("just tell me")}>just tell me</PixelButton>}
      {learning && <PixelButton variant="ghost" disabled={disabled} onClick={() => onCommand("harder")}>harder</PixelButton>}
      {learning && <PixelButton variant="ghost" disabled={disabled} onClick={() => onCommand("easier")}>easier</PixelButton>}
      {state !== "idle" && state !== "intent_confirmation" && <PixelButton variant="ghost" disabled={disabled} onClick={() => onCommand("show progress")}>progress</PixelButton>}
      {state !== "idle" && state !== "intent_confirmation" && <PixelButton variant="ghost" disabled={disabled} onClick={() => onCommand("save state")}>save</PixelButton>}
      {learning && <PixelButton variant="ghost" disabled={disabled} onClick={() => onCommand("pause")}>pause</PixelButton>}
      {lastMentorText && hasTTS && (
        <PixelButton variant="ghost" onClick={speak} aria-pressed={speaking}>{speaking ? "stop voice" : "read aloud"}</PixelButton>
      )}
    </div>
  );
}
