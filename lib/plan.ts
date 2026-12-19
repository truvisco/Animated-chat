import { contrastRatio, normalizeHex } from "@/lib/color";
import { compileTimeline, MAX_TIMELINE_MS } from "@/lib/timeline";
import {
  ALLOWED_EASES,
  SHAPE_KINDS,
  type AnimationPlan,
  type EaseName,
  type Motion,
  type Palette,
  type SceneElement,
  type ShapeKind,
} from "@/lib/types";

export const PLAN_LIMITS = {
  elements: 14,
  textElements: 2,
  motions: 28,
  keyframes: 4,
} as const;

export const DEFAULT_PALETTE: Palette = {
  background: ["#17130f", "#2b2118"],
  ink: "#f8f1e4",
  colors: ["#ff6a3d", "#f5c84c", "#f2e9d8", "#7ed9c4"],
};

const FALLBACK_TITLES = ["Untitled Take", "New Take", "Room Tone"];
const FALLBACK_MOODS = ["expressive", "curious", "warm"];
const SAFE_EASES = new Set<string>(ALLOWED_EASES);
const SAFE_KINDS = new Set<string>(SHAPE_KINDS);

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function cleanLabel(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function sanitizeId(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned.slice(0, 24) || fallback;
}

function ensureInkContrast(background: [string, string], ink: string): string {
  const worst = (candidate: string) =>
    Math.min(contrastRatio(candidate, background[0]), contrastRatio(candidate, background[1]));

  if (worst(ink) >= 4.5) return ink;

  const light = "#f8f3e7";
  const dark = "#14110e";
  const candidates = [ink, light, dark, "#ffffff", "#000000"];
  let best = ink;
  for (const candidate of candidates) {
    if (worst(candidate) > worst(best)) best = candidate;
  }
  return best;
}

function ensureReadableText(color: string, palette: Palette): string {
  const worst = (candidate: string) =>
    Math.min(
      contrastRatio(candidate, palette.background[0]),
      contrastRatio(candidate, palette.background[1]),
    );
  return worst(color) >= 4.5 ? color : palette.ink;
}

export function normalizePalette(raw: unknown): Palette {
  const record = isRecord(raw) ? raw : {};

  const rawBackground = Array.isArray(record.background) ? record.background : [];
  const bg0 = normalizeHex(rawBackground[0]) ?? DEFAULT_PALETTE.background[0];
  const bg1 = normalizeHex(rawBackground[1]) ?? normalizeHex(rawBackground[0]) ?? DEFAULT_PALETTE.background[1];

  const rawColors = Array.isArray(record.colors) ? record.colors : [];
  const colors: string[] = [];
  for (const entry of rawColors) {
    const hex = normalizeHex(entry);
    if (hex && !colors.includes(hex)) colors.push(hex);
    if (colors.length >= 8) break;
  }
  for (const fallback of DEFAULT_PALETTE.colors) {
    if (colors.length >= 3) break;
    if (!colors.includes(fallback)) colors.push(fallback);
  }

  const requestedInk = normalizeHex(record.ink) ?? DEFAULT_PALETTE.ink;
  const ink = ensureInkContrast([bg0, bg1], requestedInk);

  return { background: [bg0, bg1], ink, colors };
}

function normalizeElements(raw: unknown, palette: Palette, fallbackTitle: string): SceneElement[] {
  if (!Array.isArray(raw)) return [];

  const elements: SceneElement[] = [];
  const usedIds = new Set<string>();
  let textCount = 0;

  for (let index = 0; index < raw.length && elements.length < PLAN_LIMITS.elements; index++) {
    const entry = raw[index];
    if (!isRecord(entry)) continue;

    const kindValue = typeof entry.kind === "string" ? entry.kind.toLowerCase().trim() : "";
    if (!SAFE_KINDS.has(kindValue)) continue;
    const kind = kindValue as ShapeKind;
    if (kind === "text" && textCount >= PLAN_LIMITS.textElements) continue;

    let id = sanitizeId(entry.id, `actor-${index + 1}`);
    const baseId = id;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId.slice(0, 20)}-${suffix++}`;
    }

    const x = clamp(finiteNumber(entry.x) ?? 50, 0, 100);
    const y = clamp(finiteNumber(entry.y) ?? 50, 0, 100);
    const rawSize = finiteNumber(entry.size) ?? (kind === "text" ? 11 : 24);
    const size =
      kind === "text" ? clamp(rawSize, 5, 22) : clamp(rawSize, 2, 110);

    const requestedColor =
      normalizeHex(entry.color) ?? palette.colors[index % palette.colors.length] ?? DEFAULT_PALETTE.colors[0];
    const color = kind === "text" ? ensureReadableText(requestedColor, palette) : requestedColor;
    const secondary = normalizeHex(entry.secondary) ?? undefined;
    const opacity = clamp(finiteNumber(entry.opacity) ?? 1, 0.08, 1);
    const rotation = clamp(finiteNumber(entry.rotation) ?? 0, -360, 360);

    let text: string | undefined;
    if (kind === "text") {
      const rawText =
        typeof entry.text === "string"
          ? entry.text.replace(/\r/g, "").replace(/[^\S\n]+/g, " ").trim()
          : "";
      text = (rawText || fallbackTitle.toUpperCase()).replace(/\n{3,}/g, "\n\n").slice(0, 28);
      textCount++;
    }

    usedIds.add(id);
    elements.push({
      id,
      kind,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      size: Math.round(size * 10) / 10,
      color,
      ...(secondary ? { secondary } : {}),
      ...(text ? { text } : {}),
      opacity: Math.round(opacity * 100) / 100,
      rotation: Math.round(rotation),
    });
  }

  return elements;
}

function normalizeKeyframes(
  raw: unknown,
  bounds: [number, number],
  step: number,
): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const values: number[] = [];
  for (const entry of raw) {
    const value = finiteNumber(entry);
    if (value === null) continue;
    values.push(clamp(value, bounds[0], bounds[1]));
    if (values.length >= PLAN_LIMITS.keyframes) break;
  }
  if (values.length < 2) return undefined;
  return values.map((value) => Math.round(value / step) * step);
}

function normalizeTargets(raw: unknown, ids: Set<string>): string | null {
  if (typeof raw !== "string") return null;
  const target = raw.trim().toLowerCase();
  if (target === "*" || target === "all" || target === "everyone") return "*";

  const resolved: string[] = [];
  for (const piece of raw.split(",")) {
    const candidate = piece.trim();
    if (ids.has(candidate) && !resolved.includes(candidate)) resolved.push(candidate);
    if (resolved.length >= 14) break;
  }
  return resolved.length > 0 ? resolved.join(",") : null;
}

function normalizeMotions(raw: unknown, ids: Set<string>): Motion[] {
  if (!Array.isArray(raw)) return [];

  const motions: Motion[] = [];
  for (const entry of raw) {
    if (motions.length >= PLAN_LIMITS.motions) break;
    if (!isRecord(entry)) continue;

    const target = normalizeTargets(entry.target, ids);
    if (!target) continue;

    const x = normalizeKeyframes(entry.x, [-90, 90], 0.1);
    const y = normalizeKeyframes(entry.y, [-90, 90], 0.1);
    const scale = normalizeKeyframes(entry.scale, [0, 3.2], 0.01);
    const rotate = normalizeKeyframes(entry.rotate, [-540, 540], 1);
    const opacity = normalizeKeyframes(entry.opacity, [0, 1], 0.01);

    if (!x && !y && !scale && !rotate && !opacity) continue;

    const rawEase = typeof entry.ease === "string" ? entry.ease.trim() : "";
    const ease: EaseName = SAFE_EASES.has(rawEase) ? (rawEase as EaseName) : "outExpo";
    const stagger = Math.round(clamp(finiteNumber(entry.stagger) ?? 0, 0, 160));
    const targetCount = target === "*" ? ids.size : target.split(",").length;
    const staggerTail = stagger * Math.max(0, targetCount - 1);
    const maxDuration = Math.min(4500, MAX_TIMELINE_MS - staggerTail);
    const duration = Math.round(clamp(finiteNumber(entry.duration) ?? 800, 150, maxDuration));
    const maxStart = Math.max(0, MAX_TIMELINE_MS - duration - staggerTail);
    const start = Math.round(clamp(finiteNumber(entry.start) ?? 0, 0, Math.min(6000, maxStart)));

    motions.push({
      target,
      ...(x ? { x } : {}),
      ...(y ? { y } : {}),
      ...(scale ? { scale } : {}),
      ...(rotate ? { rotate } : {}),
      ...(opacity ? { opacity } : {}),
      duration,
      start,
      ease,
      stagger,
    });
  }

  return motions;
}

/**
 * Validates untrusted plan data (from an LLM or the database) and returns a
 * browser-safe animation plan. Returns null when the data cannot be used.
 */
export function normalizePlan(raw: unknown): AnimationPlan | null {
  if (!isRecord(raw)) return null;

  const palette = normalizePalette(raw.palette);
  const title = cleanLabel(raw.title, 44);
  const safeTitle = title || FALLBACK_TITLES[0];
  const elements = normalizeElements(raw.elements, palette, safeTitle);
  if (elements.length === 0) return null;

  const ids = new Set(elements.map((element) => element.id));
  const motions = normalizeMotions(raw.motions, ids);
  if (motions.length === 0) return null;

  const mood = cleanLabel(raw.mood, 22).toLowerCase() || FALLBACK_MOODS[0];
  const caption = cleanLabel(raw.caption, 150);

  return {
    version: 1,
    title: safeTitle,
    mood,
    caption,
    palette,
    elements,
    motions,
  };
}

export function getTimelineStats(plan: AnimationPlan): {
  durationMs: number;
  actorCount: number;
  motionCount: number;
} {
  const compiled = compileTimeline(plan);
  return {
    durationMs: compiled.durationMs,
    actorCount: compiled.actorCount,
    motionCount: compiled.motionCount,
  };
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  return `${seconds.toFixed(seconds >= 10 ? 0 : 1)}s`;
}
