"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { ArrowUp, CircleAlert, Play, Sparkles, X } from "lucide-react";
import { LogoMark } from "@/components/Logo";
import type { ChatMessage, DirectorStatus, SendOutcome, StoredAnimation } from "@/lib/types";

const MAX_MESSAGE_LENGTH = 1500;

const STARTERS = [
  "We closed the biggest deal of the year",
  "Rainy afternoon, feeling quiet",
  "Brainstorming a new product idea",
];

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : timeFormatter.format(date);
}

type ChatPanelProps = {
  roomName: string;
  messages: ChatMessage[];
  animations: StoredAnimation[];
  selectedAnimationId: string;
  pending: boolean;
  pendingMessage: ChatMessage | null;
  director: DirectorStatus;
  notice: string | null;
  error: string | null;
  onDismissNotice: () => void;
  onDismissError: () => void;
  onSelectAnimation: (id: string) => void;
  onSend: (text: string) => Promise<SendOutcome>;
};

export function ChatPanel({
  roomName,
  messages,
  animations,
  selectedAnimationId,
  pending,
  pendingMessage,
  director,
  notice,
  error,
  onDismissNotice,
  onDismissError,
  onSelectAnimation,
  onSend,
}: ChatPanelProps) {
  const [draft, setDraft] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const previousCountRef = useRef<number | null>(null);

  const takeNumbers = useMemo(
    () => new Map(animations.map((animation, index) => [animation.id, index + 1])),
    [animations],
  );

  const hasUserMessage = messages.some((message) => message.role === "user");
  const canSend = draft.trim().length > 0 && !pending;

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 132)}px`;
  }, [draft]);

  useEffect(() => {
    const end = endRef.current;
    if (!end) return;
    const previous = previousCountRef.current;
    const isInitial = previous === null;
    const prefersReduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    end.scrollIntoView({ behavior: isInitial || prefersReduced ? "auto" : "smooth", block: "end" });
    previousCountRef.current = messages.length + (pendingMessage ? 1 : 0) + (pending ? 1 : 0);
  }, [messages.length, pendingMessage, pending]);

  async function submitText(raw: string): Promise<void> {
    const text = raw.trim();
    if (!text || pending) return;
    setDraft("");
    const outcome = await onSend(text);
    if (outcome === "failed") {
      setDraft((current) => (current.length > 0 ? current : text));
    }
    textareaRef.current?.focus();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void submitText(draft);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submitText(draft);
    }
  }

  const directorTitle =
    director.mode === "live"
      ? `Live AI director via ${director.provider} (${director.model})`
      : "Built-in local motion director. Add BASETEN_API_KEY to use live AI.";

  return (
    <section className="chat-panel" aria-label={`${roomName} chat`}>
      <header className="chat-header">
        <div className="chat-topline">
          <div className="brand">
            <LogoMark size={30} />
            <span className="brand-name">murmur</span>
          </div>
          <div
            className={`director-pill ${director.mode === "live" ? "is-live" : "is-local"}`}
            title={directorTitle}
          >
            <span className="director-dot" aria-hidden="true" />
            <span className="director-label">{director.label}</span>
          </div>
        </div>

        <div className="room-row">
          <div>
            <p className="room-eyebrow">The room</p>
            <h1 className="room-title">{roomName}</h1>
          </div>
          <div className="room-presence" aria-label="Muse and You are in the room">
            <span className="presence-avatars" aria-hidden="true">
              <span className="presence-avatar muse">M</span>
              <span className="presence-avatar you">Y</span>
            </span>
            <span>2 here</span>
          </div>
        </div>

        <p className="room-lede">
          <strong>Muse</strong> turns the room&apos;s mood into live motion.
        </p>
      </header>

      <div className="messages-scroll" aria-label="Messages">
        <div className="day-divider">
          <span>Today · {roomName}</span>
        </div>

        {messages.map((message) => {
          if (message.role === "assistant") {
            const takeNumber = message.animationId ? takeNumbers.get(message.animationId) : undefined;
            const canPlay = Boolean(message.animationId && message.animationTitle && takeNumber);
            const isActive = Boolean(message.animationId && message.animationId === selectedAnimationId);

            return (
              <article key={message.id} className="msg msg-muse">
                <div className="muse-avatar" aria-hidden="true">
                  M
                </div>
                <div className="msg-body">
                  <div className="msg-meta">
                    <span className="msg-author">{message.authorName}</span>
                    <span className="msg-role">motion director</span>
                    <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
                  </div>
                  <div className="bubble bubble-muse">{message.content}</div>
                  {canPlay && message.animationId && (
                    <button
                      type="button"
                      className={`take-link${isActive ? " is-active" : ""}`}
                      onClick={() => onSelectAnimation(message.animationId as string)}
                      aria-label={`${isActive ? "Replay" : "Play"} take ${takeNumber}: ${message.animationTitle}`}
                    >
                      {isActive ? (
                        <span className="eq eq-small" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                      ) : (
                        <Play size={11} fill="currentColor" strokeWidth={0} aria-hidden="true" />
                      )}
                      <span>
                        Take {String(takeNumber).padStart(2, "0")} · {message.animationTitle}
                      </span>
                    </button>
                  )}
                </div>
              </article>
            );
          }

          return (
            <article key={message.id} className="msg msg-user">
              <div className="msg-body">
                <div className="msg-meta">
                  <span className="msg-author">{message.authorName}</span>
                  <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
                </div>
                <div className="bubble bubble-user">{message.content}</div>
              </div>
            </article>
          );
        })}

        {pendingMessage && (
          <article className="msg msg-user is-pending">
            <div className="msg-body">
              <div className="msg-meta">
                <span className="msg-author">{pendingMessage.authorName}</span>
                <span className="msg-role">sending</span>
              </div>
              <div className="bubble bubble-user">{pendingMessage.content}</div>
            </div>
          </article>
        )}

        {pending && (
          <div className="msg msg-muse" role="status" aria-live="polite">
            <div className="muse-avatar" aria-hidden="true">
              M
            </div>
            <div className="msg-body">
              <div className="msg-meta">
                <span className="msg-author">Muse</span>
                <span className="msg-role">motion director</span>
              </div>
              <div className="bubble bubble-muse typing-bubble">
                <span className="typing-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>Composing a new take…</span>
              </div>
            </div>
          </div>
        )}

        <div ref={endRef} className="messages-end" aria-hidden="true" />
      </div>

      <footer className="chat-footer">
        {notice && (
          <div className="banner banner-notice" role="status">
            <Sparkles size={14} aria-hidden="true" />
            <p>{notice}</p>
            <button type="button" className="banner-dismiss" onClick={onDismissNotice} aria-label="Dismiss notice">
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )}

        {error && (
          <div className="banner banner-error" role="alert">
            <CircleAlert size={14} aria-hidden="true" />
            <p>{error}</p>
            <button type="button" className="banner-dismiss" onClick={onDismissError} aria-label="Dismiss error">
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )}

        {!hasUserMessage && !pending && (
          <div className="starters">
            <span className="starters-label">Try a moment</span>
            <div className="starter-list">
              {STARTERS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  className="starter-chip"
                  onClick={() => void submitText(starter)}
                  disabled={pending}
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>
        )}

        <form className="composer" onSubmit={handleSubmit}>
          <div className="composer-shell">
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              maxLength={MAX_MESSAGE_LENGTH}
              placeholder="Tell the room what's happening…"
              aria-label="Message the room"
            />
            <button type="submit" className="send-btn" disabled={!canSend} aria-label="Send message">
              <ArrowUp size={19} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
          <div className="composer-hint">
            <span>Enter to send · Shift + Enter for a new line</span>
            <span className={pending ? "hint-thinking" : ""}>
              {pending
                ? "Muse is composing…"
                : draft.length > 1200
                  ? `${draft.length}/${MAX_MESSAGE_LENGTH}`
                  : ""}
            </span>
          </div>
        </form>
      </footer>
    </section>
  );
}
