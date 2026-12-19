import test from "node:test";
import assert from "node:assert/strict";
import { contrastRatio } from "@/lib/color";
import { getTimelineStats, normalizePlan } from "@/lib/plan";
import { compileTimeline, MAX_TIMELINE_MS } from "@/lib/timeline";

test("compileTimeline includes wave draws and auto-fades in the duration", () => {
  const plan = normalizePlan({
    title: "Rain Study",
    palette: { background: ["#101418", "#1c2630"], ink: "#f5f1e6", colors: ["#7cc4ff", "#b7e3ff", "#f5f1e6"] },
    elements: [
      { id: "rain", kind: "wave", x: 50, y: 60, size: 90 },
      { id: "orb", kind: "orb", x: 50, y: 45, size: 30 },
      { id: "tag", kind: "text", x: 30, y: 45, size: 12, text: "RAIN" },
    ],
    motions: [{ target: "orb", scale: [0, 1], duration: 600, start: 0, ease: "outExpo" }],
  });
  assert.ok(plan);

  const compiled = compileTimeline(plan);
  assert.ok(compiled.waves);
  assert.equal(compiled.waves.pathCount, 3);
  assert.equal(compiled.waves.start, 100);
  assert.equal(compiled.waves.duration, 1500);
  assert.equal(compiled.waves.stagger, 110);
  assert.equal(compiled.autoFades.length, 3);
  assert.deepEqual(
    compiled.autoFades.map((fade) => [fade.elementId, fade.start, fade.duration]),
    [
      ["rain", 0, 650],
      ["orb", 55, 650],
      ["tag", 110, 650],
    ],
  );
  // 100ms delay + 1500ms draw + 2 staggered paths × 110ms.
  assert.equal(compiled.durationMs, 1820);
  assert.equal(getTimelineStats(plan).durationMs, compiled.durationMs);
  assert.equal(getTimelineStats(plan).actorCount, 3);
  assert.equal(getTimelineStats(plan).motionCount, 1);
});

test("compileTimeline caps auto-fade stagger and counts grouped motion stagger", () => {
  const elements = Array.from({ length: 14 }, (_, index) => ({
    id: `e${index}`,
    kind: "orb",
    x: 50,
    y: 50,
    size: 20,
    color: "#ff6a3d",
  }));
  const plan = normalizePlan({
    elements,
    motions: [
      { target: "e0", opacity: [0, 1], duration: 400, start: 0, ease: "outExpo" },
      { target: "e1,e2,e3", scale: [0, 1], duration: 500, start: 200, ease: "outExpo", stagger: 100 },
    ],
  });
  assert.ok(plan);

  const compiled = compileTimeline(plan);
  assert.equal(compiled.autoFades.length, 13);
  assert.equal(compiled.autoFades.at(-1)?.elementId, "e13");
  assert.equal(compiled.autoFades.at(-1)?.start, 650);
  assert.equal(compiled.durationMs, 1300);
  // 200 start + 500 duration + 2 × 100ms stagger.
  const grouped = compiled.motions.find((entry) => entry.motion.target === "e1,e2,e3");
  assert.ok(grouped);
  assert.equal(grouped.targets.length, 3);
  assert.ok(grouped.motion.start + grouped.motion.duration + 200 <= compiled.durationMs);
});

test("normalizePlan caps long motions and many waves inside the timeline budget", () => {
  const longMotionPlan = normalizePlan({
    elements: [{ id: "hero", kind: "orb", x: 50, y: 50, size: 40 }],
    motions: [
      { target: "hero", y: [12, 0], duration: 99_999, start: 99_999, ease: "outExpo" },
    ],
  });
  assert.ok(longMotionPlan);
  assert.equal(longMotionPlan.motions[0].duration, 4500);
  assert.equal(longMotionPlan.motions[0].start, 500);
  assert.equal(compileTimeline(longMotionPlan).durationMs, MAX_TIMELINE_MS);
  assert.equal(getTimelineStats(longMotionPlan).durationMs, MAX_TIMELINE_MS);

  const waveElements = Array.from({ length: 14 }, (_, index) => ({
    id: `w${index}`,
    kind: "wave",
    x: 50,
    y: 20 + index * 5,
    size: 80,
    color: "#7cc4ff",
  }));
  const wavePlan = normalizePlan({
    elements: waveElements,
    motions: [{ target: "*", opacity: [0, 1], duration: 300, start: 0, ease: "outExpo" }],
  });
  assert.ok(wavePlan);
  const compiled = compileTimeline(wavePlan);
  assert.equal(compiled.waves?.pathCount, 42);
  assert.ok(compiled.waves && compiled.waves.stagger < 110);
  assert.ok(compiled.durationMs <= MAX_TIMELINE_MS);
  assert.equal(getTimelineStats(wavePlan).durationMs, compiled.durationMs);
});

test("normalizePlan forces readable colors on text actors", () => {
  const plan = normalizePlan({
    palette: { background: ["#101010", "#141414"], ink: "#ffffff", colors: ["#ff5533", "#ffdd55", "#55eebb"] },
    elements: [
      { id: "dark", kind: "text", x: 30, y: 45, size: 12, color: "#101010", text: "DARK" },
      { id: "bright", kind: "text", x: 60, y: 45, size: 12, color: "#f5f5f5", text: "BRIGHT" },
      { id: "orb", kind: "orb", x: 80, y: 50, size: 30, color: "#ff5533" },
    ],
    motions: [{ target: "*", opacity: [0, 1], duration: 700, start: 0, ease: "outExpo" }],
  });
  assert.ok(plan);

  const dark = plan.elements.find((element) => element.id === "dark");
  const bright = plan.elements.find((element) => element.id === "bright");
  assert.equal(dark?.color, plan.palette.ink);
  assert.equal(bright?.color, "#f5f5f5");
  for (const element of plan.elements.filter((item) => item.kind === "text")) {
    for (const background of plan.palette.background) {
      assert.ok(
        contrastRatio(element.color, background) >= 4.5,
        `${element.id} (${element.color}) lacks contrast on ${background}`,
      );
    }
  }
});
