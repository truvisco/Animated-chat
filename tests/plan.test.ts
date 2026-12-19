import test from "node:test";
import assert from "node:assert/strict";
import { contrastRatio, normalizeHex } from "@/lib/color";
import {
  DEFAULT_PALETTE,
  formatDuration,
  getTimelineStats,
  normalizePalette,
  normalizePlan,
} from "@/lib/plan";
import type { AnimationPlan } from "@/lib/types";

function miniPlan(overrides: Partial<AnimationPlan> = {}): AnimationPlan {
  return {
    version: 1,
    title: "Test Take",
    mood: "calm",
    caption: "Caption",
    palette: DEFAULT_PALETTE,
    elements: [
      { id: "a", kind: "orb", x: 50, y: 50, size: 30, color: "#ff6a3d", opacity: 1, rotation: 0 },
      { id: "b", kind: "ring", x: 50, y: 50, size: 50, color: "#f5c84c", opacity: 1, rotation: 0 },
      { id: "c", kind: "text", x: 30, y: 45, size: 12, color: "#f8f1e4", opacity: 1, rotation: 0, text: "HI" },
    ],
    motions: [
      {
        target: "a",
        scale: [0, 1],
        duration: 800,
        start: 0,
        ease: "outExpo",
        stagger: 0,
      },
    ],
    ...overrides,
  };
}

test("normalizePlan rejects unusable input", () => {
  assert.equal(normalizePlan(null), null);
  assert.equal(normalizePlan("hello"), null);
  assert.equal(normalizePlan([]), null);
  assert.equal(normalizePlan({}), null);
  assert.equal(normalizePlan({ elements: [], motions: [] }), null);
  assert.equal(
    normalizePlan({
      elements: [{ id: "x", kind: "not-a-shape" }],
      motions: [{ target: "x", scale: [0, 1], duration: 500 }],
    }),
    null,
  );
  assert.equal(
    normalizePlan({
      elements: [{ id: "x", kind: "orb" }],
      motions: [{ target: "missing", scale: [0, 1], duration: 500 }],
    }),
    null,
  );
  assert.equal(
    normalizePlan({
      elements: [{ id: "x", kind: "orb" }],
      motions: [{ target: "x", opacity: [1], duration: 500 }, { target: "x", scale: "big" }],
    }),
    null,
  );
});

test("normalizePlan clamps, filters, and sanitizes untrusted values", () => {
  const plan = normalizePlan({
    title: "  A very long title that keeps going far past the allowed length for a take title  ",
    mood: "  Electric Blue Mood With Extra Words  ",
    caption: "x".repeat(300),
    palette: {
      background: ["#abc", "nope"],
      ink: "#fff",
      colors: ["#112233", "bad", "#112233", "#445566"],
    },
    elements: [
      { id: "hero", kind: "ORB", x: 140, y: -20, size: 500, color: "#zzzzzz", opacity: 5, rotation: 999 },
      { id: "hero", kind: "text", x: 30, y: 40, size: 100, color: "#ffffff", text: "  HELLO   WORLD  " },
      { id: "t2", kind: "text", text: "SECOND" },
      { id: "t3", kind: "text", text: "THIRD" },
      { id: "bad", kind: "dragon" },
      { id: "star", kind: "spark", color: "#ff0000", secondary: "#00ff00", opacity: -1 },
    ],
    motions: [
      {
        target: "all",
        x: [-200, 200],
        scale: [0, 1.1, 1, 1.05, 2, 3],
        rotate: [0, 720],
        opacity: [0, 1],
        duration: 99999,
        start: -50,
        ease: "bogusEase",
        stagger: 999,
      },
      { target: "hero", opacity: [0.5], duration: 1000 },
      { target: "ghost", scale: [0, 1] },
      { target: "ghost,star", x: [0, 10], duration: 10, start: 20000, ease: "inOutSine", stagger: -5 },
      { target: "hero", scale: [0, 1], duration: 1000, ease: "outBack", start: 100 },
    ],
  });

  assert.ok(plan);
  assert.equal(plan.version, 1);
  assert.ok(plan.title.length <= 44);
  assert.equal(plan.mood, "electric blue mood wit");
  assert.ok(plan.mood.length <= 22);
  assert.equal(plan.caption.length, 150);
  assert.deepEqual(plan.palette.background, ["#aabbcc", "#aabbcc"]);
  assert.ok(new Set(plan.palette.colors).size === plan.palette.colors.length);
  assert.ok(plan.palette.colors.length >= 3);
  assert.ok(plan.palette.colors.every((color) => normalizeHex(color) === color));

  assert.equal(plan.elements.length, 4);
  const [hero, heroText, secondText, star] = plan.elements;
  assert.equal(hero.id, "hero");
  assert.equal(hero.kind, "orb");
  assert.equal(hero.x, 100);
  assert.equal(hero.y, 0);
  assert.equal(hero.size, 110);
  assert.equal(hero.opacity, 1);
  assert.equal(hero.rotation, 360);
  assert.ok(plan.palette.colors.includes(hero.color));

  assert.equal(heroText.id, "hero-2");
  assert.equal(heroText.kind, "text");
  assert.equal(heroText.text, "HELLO WORLD");
  assert.equal(heroText.size, 22);
  assert.equal(heroText.color, plan.palette.ink);
  assert.ok(contrastRatio(heroText.color, plan.palette.background[0]) >= 4.5);
  assert.equal(secondText.id, "t2");
  assert.equal(secondText.text, "SECOND");
  assert.equal(secondText.x, 50);
  assert.equal(star.opacity, 0.08);
  assert.equal(star.secondary, "#00ff00");

  assert.equal(plan.motions.length, 3);
  const first = plan.motions[0];
  assert.equal(first.target, "*");
  assert.deepEqual(first.x, [-90, 90]);
  assert.deepEqual(first.scale, [0, 1.1, 1, 1.05]);
  assert.deepEqual(first.rotate, [0, 540]);
  assert.equal(first.duration, 4500);
  assert.equal(first.start, 0);
  assert.equal(first.ease, "outExpo");
  assert.equal(first.stagger, 160);

  const second = plan.motions[1];
  assert.equal(second.target, "star");
  assert.deepEqual(second.x, [0, 10]);
  assert.equal(second.duration, 150);
  assert.equal(second.start, 4850);
  assert.ok(second.start + second.duration <= 5000);
  assert.equal(second.ease, "inOutSine");
  assert.equal(second.stagger, 0);

  assert.equal(plan.motions[2].target, "hero");
  assert.equal(plan.motions[2].ease, "outBack");
});

test("normalizePalette enforces readable ink on every background color", () => {
  const lightPalette = normalizePalette({
    background: ["#ffffff", "#f5f5f5"],
    ink: "#ffffff",
    colors: ["#000000"],
  });
  assert.ok(contrastRatio(lightPalette.ink, "#ffffff") >= 4.5);
  assert.ok(contrastRatio(lightPalette.ink, "#f5f5f5") >= 4.5);
  assert.ok(lightPalette.colors.length >= 3);

  const darkPalette = normalizePalette({
    background: ["#050505", "#111111"],
    ink: "#000000",
    colors: [],
  });
  assert.ok(contrastRatio(darkPalette.ink, "#050505") >= 4.5);
  assert.ok(contrastRatio(darkPalette.ink, "#111111") >= 4.5);

  const fallback = normalizePalette(undefined);
  assert.deepEqual(fallback.background, DEFAULT_PALETTE.background);
  assert.equal(fallback.ink, DEFAULT_PALETTE.ink);
  assert.ok(fallback.colors.length >= 3);
  assert.deepEqual(fallback.colors.slice(0, 3), DEFAULT_PALETTE.colors.slice(0, 3));
});

test("limit guards cap elements, text elements, and motions", () => {
  const elements = Array.from({ length: 20 }, (_, index) => ({
    id: `e${index}`,
    kind: index < 5 ? "text" : "orb",
    x: 50,
    y: 50,
    size: 20,
    color: "#ff0000",
    text: `T${index}`,
  }));
  const motions = Array.from({ length: 40 }, () => ({
    target: "e0",
    scale: [0, 1],
    duration: 500,
    start: 0,
    ease: "outExpo",
  }));
  const plan = normalizePlan({ elements, motions });
  assert.ok(plan);
  assert.equal(plan.elements.length, 14);
  assert.equal(plan.elements.filter((element) => element.kind === "text").length, 2);
  assert.equal(plan.motions.length, 28);
});

test("getTimelineStats accounts for stagger, grouped targets, and auto fades", () => {
  const plan = miniPlan({
    motions: [
      { target: "*", x: [-10, 0], duration: 1000, start: 500, ease: "outExpo", stagger: 100 },
      { target: "a,b", scale: [0, 1], duration: 400, start: 0, ease: "outExpo", stagger: 50 },
    ],
  });
  const stats = getTimelineStats(plan);
  assert.equal(stats.actorCount, 3);
  assert.equal(stats.motionCount, 2);
  assert.equal(stats.durationMs, 1700);

  const defaultPlan = miniPlan({
    motions: [{ target: "a", scale: [0, 1], duration: 300, start: 0, ease: "outExpo", stagger: 0 }],
  });
  // The shortest compiled timeline is bounded by the 850ms backdrop fade.
  assert.equal(getTimelineStats(defaultPlan).durationMs, 850);
});

test("formatDuration formats milliseconds and seconds", () => {
  assert.equal(formatDuration(800), "800ms");
  assert.equal(formatDuration(1000), "1.0s");
  assert.equal(formatDuration(1700), "1.7s");
  assert.equal(formatDuration(10400), "10s");
});
