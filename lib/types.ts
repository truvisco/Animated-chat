export const ROOM_ID = "studio-07";
export const ROOM_NAME = "Studio 07";
export const MUSE_NAME = "Muse";
export const USER_NAME = "You";

export const SHAPE_KINDS = [
  "orb",
  "ring",
  "arc",
  "pill",
  "bar",
  "square",
  "triangle",
  "spark",
  "blob",
  "wave",
  "burst",
  "dots",
  "text",
] as const;

export type ShapeKind = (typeof SHAPE_KINDS)[number];

export const ALLOWED_EASES = [
  "linear",
  "inQuad",
  "outQuad",
  "inOutQuad",
  "inCubic",
  "outCubic",
  "inOutCubic",
  "inQuart",
  "outQuart",
  "inOutQuart",
  "inOutSine",
  "inOutExpo",
  "outExpo",
  "outBack",
  "outBounce",
  "outElastic",
] as const;

export type EaseName = (typeof ALLOWED_EASES)[number];

export type Palette = {
  background: [string, string];
  ink: string;
  colors: string[];
};

export type SceneElement = {
  id: string;
  kind: ShapeKind;
  /** Center X position, percent of stage width. */
  x: number;
  /** Center Y position, percent of stage height. */
  y: number;
  /** Longest dimension, percent of stage width (font-size for text). */
  size: number;
  color: string;
  secondary?: string;
  text?: string;
  opacity: number;
  rotation: number;
};

export type Motion = {
  /** Element id, comma-separated ids, or "*" for every element. */
  target: string;
  /** Keyframes as percent offsets of stage width/height. */
  x?: number[];
  y?: number[];
  /** Keyframes of scale multipliers. */
  scale?: number[];
  /** Keyframes of rotation in degrees. */
  rotate?: number[];
  /** Keyframes of opacity, 0 to 1. */
  opacity?: number[];
  duration: number;
  start: number;
  ease: EaseName;
  stagger: number;
};

export type AnimationPlan = {
  version: 1;
  title: string;
  mood: string;
  caption: string;
  palette: Palette;
  elements: SceneElement[];
  motions: Motion[];
};

export type DirectorContextMessage = {
  role: "user" | "assistant";
  content: string;
  animationTitle?: string | null;
};

export type GeneratedTurn = {
  reply: string;
  plan: AnimationPlan;
  source: string;
  model: string | null;
  notice?: string;
};

export type DirectorStatus = {
  mode: "live" | "local";
  provider: string;
  model: string;
  label: string;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  authorName: string;
  content: string;
  createdAt: string;
  animationId: string | null;
  animationTitle: string | null;
};

export type StoredAnimation = {
  id: string;
  messageId: string;
  title: string;
  mood: string;
  caption: string;
  source: string;
  model: string | null;
  plan: AnimationPlan;
  createdAt: string;
};

export type ChatSnapshot = {
  room: { id: string; name: string };
  messages: ChatMessage[];
  animations: StoredAnimation[];
  director: DirectorStatus;
};

export type ChatPostResponse = {
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  animation: StoredAnimation;
  director: DirectorStatus;
  notice?: string;
};

export type SendOutcome = "sent" | "failed" | "busy";
