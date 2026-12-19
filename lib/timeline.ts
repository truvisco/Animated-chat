import type { AnimationPlan, Motion } from "@/lib/types";

/** The whole compiled timeline must finish within this budget. */
export const MAX_TIMELINE_MS = 5000;

export const BACKDROP_ANIMATION = {
  start: 0,
  duration: 850,
  ease: "outQuad",
} as const;

export const AUTO_FADE = {
  duration: 650,
  staggerStep: 55,
  maxStart: 650,
  ease: "outCubic",
} as const;

export const WAVE_DRAW = {
  start: 100,
  duration: 1500,
  maxStagger: 110,
  ease: "inOutSine",
} as const;

/** Each wave actor renders three SVG paths. */
export const WAVE_PATHS_PER_ELEMENT = 3;

export type CompiledMotion = {
  motion: Motion;
  targets: string[];
};

export type CompiledWaveDraw = {
  pathCount: number;
  start: number;
  duration: number;
  ease: typeof WAVE_DRAW.ease;
  stagger: number;
};

export type CompiledTimeline = {
  backdrop: { start: number; duration: number; ease: typeof BACKDROP_ANIMATION.ease };
  motions: CompiledMotion[];
  autoFades: Array<{ elementId: string; start: number; duration: number; opacity: number }>;
  waves: CompiledWaveDraw | null;
  durationMs: number;
  actorCount: number;
  motionCount: number;
};

export function resolveMotionTargets(target: string, plan: AnimationPlan): string[] {
  if (target === "*") return plan.elements.map((element) => element.id);
  const ids = new Set(plan.elements.map((element) => element.id));
  return target
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0 && ids.has(id));
}

/**
 * Single source of truth for timeline timing. Both the anime.js stage and the
 * duration stats shown in the UI consume this output.
 */
export function compileTimeline(plan: AnimationPlan): CompiledTimeline {
  const actorCount = plan.elements.length;
  let durationMs: number = BACKDROP_ANIMATION.duration;

  const motions: CompiledMotion[] = [...plan.motions]
    .sort((a, b) => a.start - b.start)
    .map((motion) => ({ motion, targets: resolveMotionTargets(motion.target, plan) }))
    .filter((entry) => entry.targets.length > 0);

  for (const { motion, targets } of motions) {
    const staggerTail =
      motion.stagger > 0 && targets.length > 1 ? motion.stagger * (targets.length - 1) : 0;
    durationMs = Math.max(durationMs, motion.start + motion.duration + staggerTail);
  }

  const opacityCovered = new Set<string>();
  for (const { motion, targets } of motions) {
    if (!motion.opacity) continue;
    for (const id of targets) opacityCovered.add(id);
  }

  const autoFades: CompiledTimeline["autoFades"] = [];
  plan.elements.forEach((element, index) => {
    if (opacityCovered.has(element.id)) return;
    const start = Math.min(AUTO_FADE.maxStart, index * AUTO_FADE.staggerStep);
    autoFades.push({ elementId: element.id, start, duration: AUTO_FADE.duration, opacity: element.opacity });
    durationMs = Math.max(durationMs, start + AUTO_FADE.duration);
  });

  const waveCount = plan.elements.filter((element) => element.kind === "wave").length;
  let waves: CompiledWaveDraw | null = null;
  if (waveCount > 0) {
    const pathCount = waveCount * WAVE_PATHS_PER_ELEMENT;
    const waveBudget = Math.max(0, MAX_TIMELINE_MS - WAVE_DRAW.start - WAVE_DRAW.duration);
    const stagger =
      pathCount > 1 ? Math.min(WAVE_DRAW.maxStagger, Math.floor(waveBudget / (pathCount - 1))) : 0;
    waves = {
      pathCount,
      start: WAVE_DRAW.start,
      duration: WAVE_DRAW.duration,
      ease: WAVE_DRAW.ease,
      stagger,
    };
    durationMs = Math.max(durationMs, WAVE_DRAW.start + WAVE_DRAW.duration + stagger * Math.max(0, pathCount - 1));
  }

  return {
    backdrop: { ...BACKDROP_ANIMATION },
    motions,
    autoFades,
    waves,
    durationMs: Math.round(durationMs),
    actorCount,
    motionCount: plan.motions.length,
  };
}
