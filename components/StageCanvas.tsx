"use client";

import { useEffect, useId, useMemo, useRef, type CSSProperties } from "react";
import { createDrawable, createTimeline, stagger, type AnimationParams } from "animejs";
import { RotateCcw } from "lucide-react";
import { mixHex, rgba, relativeLuminance } from "@/lib/color";
import { formatDuration, getTimelineStats } from "@/lib/plan";
import type { AnimationPlan, SceneElement, StoredAnimation } from "@/lib/types";

type StageCanvasProps = {
  animation: StoredAnimation;
  takeNumber: number;
  playToken: number;
  isComposing: boolean;
  onReplay: () => void;
};

const BURST_RAYS = Array.from({ length: 16 }, (_, index) => {
  const angle = (index * Math.PI * 2) / 16;
  const isMajor = index % 2 === 0;
  const inner = isMajor ? 24 : 30;
  const outer = isMajor ? 48 : 39;
  return {
    x1: 50 + Math.cos(angle) * inner,
    y1: 50 + Math.sin(angle) * inner,
    x2: 50 + Math.cos(angle) * outer,
    y2: 50 + Math.sin(angle) * outer,
    opacity: isMajor ? 1 : 0.6,
  };
});

function DotsShape() {
  const patternId = `dots-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <pattern id={patternId} width="10" height="10" patternUnits="userSpaceOnUse">
          <circle cx="2.2" cy="2.2" r="1.4" style={{ fill: "var(--c)" }} />
        </pattern>
      </defs>
      <rect width="100" height="100" fill={`url(#${patternId})`} />
    </svg>
  );
}

function ActorShape({ element }: { element: SceneElement }) {
  switch (element.kind) {
    case "orb":
      return <span className="shape" />;
    case "ring":
    case "arc":
    case "pill":
    case "bar":
    case "square":
    case "triangle":
    case "blob":
      return null;
    case "spark":
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <path
            d="M50 1 C54.5 30 70 45.5 99 50 C70 54.5 54.5 70 50 99 C45.5 70 30 54.5 1 50 C30 45.5 45.5 30 50 1 Z"
            style={{ fill: "var(--c)" }}
          />
        </svg>
      );
    case "burst":
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {BURST_RAYS.map((ray, index) => (
            <line
              key={index}
              x1={ray.x1}
              y1={ray.y1}
              x2={ray.x2}
              y2={ray.y2}
              strokeWidth="2.4"
              strokeLinecap="round"
              style={{ stroke: "var(--c)", opacity: ray.opacity }}
            />
          ))}
        </svg>
      );
    case "dots":
      return <DotsShape />;
    case "wave":
      return (
        <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M0 112 C70 54 130 58 200 102 C270 146 330 154 400 104 C470 54 530 58 600 92"
            fill="none"
            strokeWidth="2.8"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            style={{ stroke: "var(--c)" }}
          />
          <path
            d="M0 134 C80 88 150 84 230 122 C310 160 380 174 460 126 C520 92 560 90 600 106"
            fill="none"
            strokeWidth="2.2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            style={{ stroke: "var(--c2)", opacity: 0.85 }}
          />
          <path
            d="M0 90 C90 48 160 66 240 88 C310 108 390 122 470 84 C530 56 570 52 600 66"
            fill="none"
            strokeWidth="1.2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            style={{ stroke: "var(--c)", opacity: 0.45 }}
          />
        </svg>
      );
    case "text":
      return <>{element.text ?? ""}</>;
    default:
      return null;
  }
}

function actorStyle(element: SceneElement): CSSProperties {
  return {
    "--s": element.size,
    "--c": element.color,
    "--c2": element.secondary ?? mixHex(element.color, "#ffffff", 0.3),
    "--c-light": mixHex(element.color, "#ffffff", 0.44),
    "--c-dark": mixHex(element.color, "#000000", 0.4),
    "--c-glow": rgba(element.color, 0.34),
    "--c-glow-soft": rgba(element.color, 0.16),
    opacity: 0,
  } as CSSProperties;
}

function stageStyle(plan: AnimationPlan): CSSProperties {
  const ink = plan.palette.ink;
  const inkIsLight = relativeLuminance(ink) > 0.4;
  const scrimBase = inkIsLight ? "#070605" : "#fbf7ef";
  const [bg0, bg1] = plan.palette.background;
  const accent = plan.palette.colors[0] ?? ink;

  return {
    "--bg0": bg0,
    "--bg1": bg1,
    "--ink": ink,
    "--ink-90": rgba(ink, 0.9),
    "--ink-80": rgba(ink, 0.8),
    "--ink-66": rgba(ink, 0.66),
    "--ink-44": rgba(ink, 0.44),
    "--ink-22": rgba(ink, 0.22),
    "--ink-12": rgba(ink, 0.12),
    "--glass": rgba(scrimBase, 0.34),
    "--glass-strong": rgba(scrimBase, 0.56),
    "--glass-border": rgba(ink, 0.26),
    "--glass-border-hover": rgba(ink, 0.5),
    "--c0": accent,
    color: ink,
  } as CSSProperties;
}

function targetIdsForMotion(target: string, plan: AnimationPlan): string[] {
  if (target === "*") return plan.elements.map((element) => element.id);
  return target.split(",").map((id) => id.trim()).filter(Boolean);
}

export function StageCanvas({
  animation,
  takeNumber,
  playToken,
  isComposing,
  onReplay,
}: StageCanvasProps) {
  const plan = animation.plan;
  const stats = useMemo(() => getTimelineStats(plan), [plan]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const forcePlayRef = useRef(false);

  const [bg0, bg1] = plan.palette.background;
  const colors = plan.palette.colors;
  const c0 = colors[0] ?? plan.palette.ink;
  const c1 = colors[1] ?? c0;
  const c2 = colors[2] ?? c1;
  const ink = plan.palette.ink;
  const inkIsLight = relativeLuminance(ink) > 0.4;
  const scrimBase = inkIsLight ? "#070605" : "#fbf7ef";

  const backdrop = [
    `radial-gradient(88% 82% at 18% 12%, ${rgba(c0, 0.3)}, transparent 62%)`,
    `radial-gradient(72% 78% at 88% 92%, ${rgba(c2, 0.26)}, transparent 64%)`,
    `linear-gradient(145deg, ${bg0} 0%, ${bg1} 100%)`,
  ].join(", ");

  const scrim = [
    `linear-gradient(180deg, ${rgba(scrimBase, 0.64)} 0%, ${rgba(scrimBase, 0.3)} 17%, rgba(0,0,0,0) 35%)`,
    `linear-gradient(0deg, ${rgba(scrimBase, 0.68)} 0%, ${rgba(scrimBase, 0.24)} 13%, rgba(0,0,0,0) 31%)`,
  ].join(", ");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const height = Math.max(rect.height, 1);

    const actorNodes = new Map<string, HTMLElement>();
    canvas.querySelectorAll<HTMLElement>("[data-actor]").forEach((node) => {
      const id = node.dataset.actor;
      if (id) actorNodes.set(id, node);
    });

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const forcePlay = forcePlayRef.current;
    forcePlayRef.current = false;
    const skipAutoplay = reducedMotion && !forcePlay;

    const progressBar = progressRef.current;
    if (progressBar) progressBar.style.transform = "scaleX(0)";

    const timeline = createTimeline({
      defaults: { ease: "outExpo", duration: 800 },
      autoplay: !skipAutoplay,
      onUpdate: (self) => {
        const bar = progressRef.current;
        if (bar) {
          const progress = Math.max(0, Math.min(1, self.progress || 0));
          bar.style.transform = `scaleX(${progress})`;
        }
      },
      onComplete: () => {
        const bar = progressRef.current;
        if (bar) bar.style.transform = "scaleX(1)";
      },
    });

    if (backdropRef.current) {
      timeline.add(backdropRef.current, { opacity: [0.35, 1], duration: 850, ease: "outQuad" }, 0);
    }

    const opacityCovered = new Set<string>();
    for (const motion of plan.motions) {
      if (motion.opacity) {
        for (const id of targetIdsForMotion(motion.target, plan)) opacityCovered.add(id);
      }
    }

    const sortedMotions = [...plan.motions].sort((a, b) => a.start - b.start);
    for (const motion of sortedMotions) {
      const ids = targetIdsForMotion(motion.target, plan);
      const nodes = ids.map((id) => actorNodes.get(id)).filter((node): node is HTMLElement => Boolean(node));
      if (nodes.length === 0) continue;

      const params: AnimationParams = {
        duration: motion.duration,
        ease: motion.ease,
      };

      if (motion.x) params.x = motion.x.map((value) => (value / 100) * width);
      if (motion.y) params.y = motion.y.map((value) => (value / 100) * height);
      if (motion.scale) params.scale = motion.scale;
      if (motion.rotate) params.rotate = motion.rotate;
      if (motion.opacity) params.opacity = motion.opacity;
      if (motion.stagger > 0 && nodes.length > 1) params.delay = stagger(motion.stagger);

      timeline.add(nodes, params, motion.start);
    }

    plan.elements.forEach((element, index) => {
      if (opacityCovered.has(element.id)) return;
      const node = actorNodes.get(element.id);
      if (!node) return;
      timeline.add(
        node,
        { opacity: [0, element.opacity], duration: 650, ease: "outCubic" },
        Math.min(650, index * 55),
      );
    });

    const wavePaths: SVGPathElement[] = [];
    for (const element of plan.elements) {
      if (element.kind !== "wave") continue;
      const node = actorNodes.get(element.id);
      node?.querySelectorAll<SVGPathElement>("path").forEach((path) => wavePaths.push(path));
    }
    if (wavePaths.length > 0) {
      const drawables = createDrawable(wavePaths);
      timeline.add(
        drawables,
        { draw: ["0 0", "0 1"], duration: 1500, ease: "inOutSine", delay: stagger(110) },
        100,
      );
    }

    if (skipAutoplay) {
      timeline.seek(timeline.duration, true);
      if (progressBar) progressBar.style.transform = "scaleX(1)";
    }

    return () => {
      timeline.revert();
    };
  }, [plan, playToken]);

  const handleReplay = () => {
    forcePlayRef.current = true;
    onReplay();
  };

  const takeLabel = `TAKE ${String(Math.max(1, takeNumber)).padStart(2, "0")}`;

  return (
    <div
      ref={canvasRef}
      className={`stage-canvas${isComposing ? " is-composing" : ""}`}
      style={stageStyle(plan)}
    >
      <div ref={backdropRef} className="stage-backdrop" style={{ background: backdrop }} />
      <div className="stage-grain" aria-hidden="true" />

      <div className="stage-actors" aria-hidden="true">
        {plan.elements.map((element, index) => (
          <div
            key={element.id}
            className="actor-anchor"
            style={{ left: `${element.x}%`, top: `${element.y}%`, zIndex: index + 1 }}
          >
            <div
              className="actor-offset"
              style={{ transform: `translate(-50%, -50%) rotate(${element.rotation}deg)` }}
            >
              <div
                className={`actor actor-${element.kind}`}
                data-actor={element.id}
                style={actorStyle(element)}
              >
                <ActorShape element={element} />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="stage-scrim" style={{ background: scrim }} aria-hidden="true" />
      <div className="stage-composing-stripe" aria-hidden="true" />

      <header className="stage-head">
        <div className="stage-topline">
          <div className="stage-overline" aria-live="polite">
            <span className="live-dot" aria-hidden="true" />
            <span>{isComposing ? "STUDIO 07 · COMPOSING NEW TAKE" : "STUDIO 07 · NOW PLAYING"}</span>
          </div>
          <div className="stage-top-actions">
            <span className="take-badge">{takeLabel}</span>
            <button
              type="button"
              className="replay-btn"
              onClick={handleReplay}
              aria-label="Replay animation"
              title="Replay animation"
            >
              <RotateCcw size={16} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>

        <h2 className="stage-title">{plan.title}</h2>

        <div className="stage-mood-row">
          <span className="mood-chip">
            <i aria-hidden="true" />
            {plan.mood}
          </span>
        </div>
      </header>

      <footer className="stage-foot">
        <p className="stage-caption">{plan.caption}</p>
        <div className="stage-specs" title="Rendered live with anime.js">
          <span>{stats.actorCount} actors</span>
          <span className="dot">·</span>
          <span>{stats.motionCount} motions</span>
          <span className="dot">·</span>
          <span>{formatDuration(stats.durationMs)}</span>
        </div>
      </footer>

      <div className="stage-progress" aria-hidden="true">
        <span ref={progressRef} className="stage-progress-fill" />
      </div>
    </div>
  );
}
