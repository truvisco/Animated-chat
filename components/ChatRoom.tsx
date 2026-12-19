"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import { ChatPanel } from "@/components/ChatPanel";
import { LogoMark } from "@/components/Logo";
import { StagePanel } from "@/components/StagePanel";
import type {
  ChatMessage,
  ChatPostResponse,
  ChatSnapshot,
  DirectorStatus,
  SendOutcome,
  StoredAnimation,
} from "@/lib/types";

function errorMessageFrom(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    const value = (payload as { error: unknown }).error;
    if (typeof value === "string" && value.trim()) return value;
  }
  return fallback;
}

function LoadingView() {
  return (
    <main className="app-root">
      <div className="app-shell loading-shell" role="status" aria-live="polite">
        <div className="loading-chat">
          <div className="loading-brand">
            <LogoMark size={30} />
            <span className="brand-name">murmur</span>
          </div>
          <div className="skeleton sk-title" />
          <div className="skeleton sk-lede" />
          <div className="skeleton sk-bubble sk-b1" />
          <div className="skeleton sk-bubble sk-b2" />
          <div className="skeleton sk-bubble sk-b3" />
          <div className="skeleton sk-input" />
          <span className="sr-only">Opening Studio 07…</span>
        </div>
        <div className="loading-stage">
          <div className="loading-stage-inner">
            <Sparkles size={22} aria-hidden="true" />
            <span>Setting the stage…</span>
          </div>
        </div>
      </div>
    </main>
  );
}

function ErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="app-root app-error">
      <div className="error-card" role="alert">
        <LogoMark size={44} />
        <h1>The room is dark.</h1>
        <p>{message}</p>
        <p className="error-hint">
          If PostgreSQL is not running, start it with <code>npm run setup</code> in the project folder, then
          retry.
        </p>
        <button type="button" className="retry-btn" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" />
          Try again
        </button>
      </div>
    </main>
  );
}

export function ChatRoom() {
  const [ready, setReady] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [animations, setAnimations] = useState<StoredAnimation[]>([]);
  const [director, setDirector] = useState<DirectorStatus | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [playToken, setPlayToken] = useState(0);

  const [pending, setPending] = useState(false);
  const [pendingMessage, setPendingMessage] = useState<ChatMessage | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoadError(null);

    async function load(): Promise<void> {
      try {
        const response = await fetch("/api/chat", { signal: controller.signal, cache: "no-store" });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(errorMessageFrom(data, "The room could not load. Please try again."));
        }
        if (
          !data ||
          typeof data !== "object" ||
          !Array.isArray((data as ChatSnapshot).messages) ||
          !Array.isArray((data as ChatSnapshot).animations) ||
          !(data as ChatSnapshot).director
        ) {
          throw new Error("The room returned an unexpected response.");
        }
        if (!active) return;

        const snapshot = data as ChatSnapshot;
        setMessages(snapshot.messages);
        setAnimations(snapshot.animations);
        setDirector(snapshot.director);
        const latest = snapshot.animations[snapshot.animations.length - 1] ?? null;
        setSelectedId(latest?.id ?? null);
        setPlayToken((token) => token + 1);
        setReady(true);
      } catch (error) {
        if (!active) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLoadError(error instanceof Error ? error.message : "The room could not load. Please try again.");
      }
    }

    void load();

    return () => {
      active = false;
      controller.abort();
    };
  }, [loadAttempt]);

  const handleSend = useCallback(
    async (text: string): Promise<SendOutcome> => {
      // A second submit from the same render (double Enter or double click) is
      // already covered by the in-flight request; do not restore the draft.
      if (sendingRef.current) return "busy";
      sendingRef.current = true;
      setPending(true);
      setSendError(null);
      setNotice(null);
      setPendingMessage({
        id: `optimistic-${Date.now()}`,
        role: "user",
        authorName: "You",
        content: text,
        createdAt: new Date().toISOString(),
        animationId: null,
        animationTitle: null,
      });

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
        });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(errorMessageFrom(data, "The room could not finish that take. Please try again."));
        }

        const result = data as ChatPostResponse;
        if (!result.userMessage || !result.assistantMessage || !result.animation) {
          throw new Error("The room returned an incomplete take. Please try again.");
        }

        setMessages((current) => [...current, result.userMessage, result.assistantMessage]);
        setAnimations((current) => [...current, result.animation]);
        setDirector(result.director);
        setSelectedId(result.animation.id);
        setPlayToken((token) => token + 1);
        setNotice(result.notice ?? null);
        return "sent";
      } catch (error) {
        setSendError(
          error instanceof Error ? error.message : "The room could not finish that take. Please try again.",
        );
        return "failed";
      } finally {
        sendingRef.current = false;
        setPendingMessage(null);
        setPending(false);
      }
    },
    [],
  );

  const handleSelectAnimation = useCallback((id: string) => {
    setSelectedId(id);
    setPlayToken((token) => token + 1);
  }, []);

  const handleReplay = useCallback(() => {
    setPlayToken((token) => token + 1);
  }, []);

  if (loadError) {
    return <ErrorView message={loadError} onRetry={() => setLoadAttempt((attempt) => attempt + 1)} />;
  }

  if (!ready || !director) {
    return <LoadingView />;
  }

  const selected =
    animations.find((animation) => animation.id === selectedId) ?? animations[animations.length - 1];

  if (!selected) {
    return (
      <ErrorView
        message="The room loaded without any takes."
        onRetry={() => setLoadAttempt((attempt) => attempt + 1)}
      />
    );
  }

  const selectedIndex = Math.max(
    0,
    animations.findIndex((animation) => animation.id === selected.id),
  );

  return (
    <main className="app-root">
      <div className="app-shell">
        <ChatPanel
          roomName="Studio 07"
          messages={messages}
          animations={animations}
          selectedAnimationId={selected.id}
          pending={pending}
          pendingMessage={pendingMessage}
          director={director}
          notice={notice}
          error={sendError}
          onDismissNotice={() => setNotice(null)}
          onDismissError={() => setSendError(null)}
          onSelectAnimation={handleSelectAnimation}
          onSend={handleSend}
        />
        <StagePanel
          animations={animations}
          selected={selected}
          selectedIndex={selectedIndex}
          playToken={playToken}
          isComposing={pending}
          onReplay={handleReplay}
          onSelect={handleSelectAnimation}
        />
      </div>
    </main>
  );
}
