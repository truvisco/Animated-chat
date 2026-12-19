import test from "node:test";
import assert from "node:assert/strict";
import { normalizeHex } from "@/lib/color";
import { generateLocalTurn } from "@/lib/local-director";
import { getTimelineStats, normalizePlan } from "@/lib/plan";
import { SHAPE_KINDS, type AnimationPlan } from "@/lib/types";

type ThemeCase = {
  theme: string;
  message: string;
  titles: string[];
};

const THEME_CASES: ThemeCase[] = [
  {
    theme: "celebrate",
    message: "We closed the biggest deal of the year",
    titles: ["Big Win Energy", "Electric Yes", "Full Bloom", "Sparks Up"],
  },
  {
    theme: "rain",
    message: "Rainy afternoon, feeling quiet",
    titles: ["Blue Hour", "Rain Study", "Grey Weather", "Low Clouds"],
  },
  {
    theme: "idea",
    message: "Brainstorming a new product idea",
    titles: ["What If Machine", "Spark Theory", "Lightbulb Hour", "First Draft"],
  },
  {
    theme: "love",
    message: "Date night with my crush, so romantic",
    titles: ["Two Orbits", "Warm Gravity", "Heart Static", "Close Orbit"],
  },
  {
    theme: "storm",
    message: "This deadline is chaos, I am so stressed",
    titles: ["Weather Warning", "Red Sky", "Static Season", "Thunder Head"],
  },
  {
    theme: "ship",
    message: "The build is green and we shipped the code",
    titles: ["Green Build", "Ship It", "Terminal Bloom", "Clean Run"],
  },
  {
    theme: "night",
    message: "Late night under the stars and moon",
    titles: ["After Hours", "Midnight Orbit", "Moon Math", "Low Beams"],
  },
  {
    theme: "morning",
    message: "Good morning, coffee on the balcony",
    titles: ["First Light", "Slow Morning", "Sunday Glow", "Open Windows"],
  },
  {
    theme: "party",
    message: "Friday night, time to dance",
    titles: ["House Lights Low", "Confetti Weather", "Friday Frequency", "Dance Floor"],
  },
  {
    theme: "calm",
    message: "Let's meditate and breathe",
    titles: ["Slow Exhale", "Soft Landing", "Quiet Water", "Low Tide"],
  },
  {
    theme: "greeting",
    message: "Hey there, hello!",
    titles: ["Open Door", "First Light", "Hello Room", "Warm Welcome"],
  },
];

function assertValidPlan(plan: AnimationPlan): void {
  assert.deepEqual(normalizePlan(plan), plan);
  assert.equal(plan.version, 1);
  assert.ok(plan.title.length > 0 && plan.title.length <= 44);
  assert.ok(plan.mood.length > 0 && plan.mood.length <= 22);
  assert.ok(plan.caption.length > 0 && plan.caption.length <= 150);

  const background = plan.palette.background;
  assert.equal(background.length, 2);
  for (const color of background) assert.equal(normalizeHex(color), color);
  assert.equal(normalizeHex(plan.palette.ink), plan.palette.ink);
  assert.ok(plan.palette.colors.length >= 3 && plan.palette.colors.length <= 8);
  for (const color of plan.palette.colors) assert.equal(normalizeHex(color), color);

  assert.ok(plan.elements.length >= 5 && plan.elements.length <= 14);
  assert.ok(plan.motions.length >= 6 && plan.motions.length <= 16);
  const ids = new Set(plan.elements.map((element) => element.id));
  assert.equal(ids.size, plan.elements.length);
  const textElements = plan.elements.filter((element) => element.kind === "text");
  assert.ok(textElements.length >= 1 && textElements.length <= 2);

  for (const element of plan.elements) {
    assert.ok((SHAPE_KINDS as readonly string[]).includes(element.kind));
    assert.equal(normalizeHex(element.color), element.color);
    assert.ok(element.x >= 0 && element.x <= 100);
    assert.ok(element.y >= 0 && element.y <= 100);
    assert.ok(element.size > 0);
    assert.ok(element.opacity > 0 && element.opacity <= 1);
    if (element.kind === "text") {
      assert.ok(element.text && element.text.length > 0 && element.text.length <= 28);
    }
  }

  for (const motion of plan.motions) {
    if (motion.target !== "*") {
      for (const id of motion.target.split(",")) assert.ok(ids.has(id), `Unknown target ${id}`);
    }
    assert.ok(motion.duration >= 150 && motion.duration <= 4500);
    assert.ok(motion.start >= 0 && motion.start <= 6000);
    assert.ok(motion.stagger >= 0 && motion.stagger <= 160);
    const animated = [motion.x, motion.y, motion.scale, motion.rotate, motion.opacity].filter(Boolean);
    assert.ok(animated.length > 0);
    for (const values of animated) {
      assert.ok(Array.isArray(values));
      assert.ok(values.length >= 2 && values.length <= 4);
      assert.ok(values.every((value) => Number.isFinite(value)));
    }
  }

  const stats = getTimelineStats(plan);
  assert.ok(stats.durationMs >= 1500, `Timeline too short: ${stats.durationMs}`);
  assert.ok(stats.durationMs <= 5000, `Timeline too long: ${stats.durationMs}`);
}

test("local director recognizes each theme and builds a valid plan", () => {
  for (const item of THEME_CASES) {
    const turn = generateLocalTurn([{ role: "user", content: item.message, animationTitle: null }]);
    assert.ok(
      item.titles.includes(turn.plan.title),
      `Expected ${item.theme} title for "${item.message}", got "${turn.plan.title}"`,
    );
    assert.equal(turn.source, "local-director");
    assert.equal(turn.model, "muse-local-v1");
    assert.ok(turn.reply.length >= 10 && turn.reply.length <= 320);
    assert.equal(turn.notice, undefined);
    assertValidPlan(turn.plan);
  }
});

test("local recipes cover every supported actor kind", () => {
  const kinds = new Set<string>();
  for (const item of THEME_CASES) {
    const turn = generateLocalTurn([{ role: "user", content: item.message }]);
    for (const element of turn.plan.elements) kinds.add(element.kind);
  }
  assert.deepEqual([...kinds].sort(), [...SHAPE_KINDS].sort());
});

test("local director is deterministic for the same context", () => {
  const context = [
    { role: "assistant" as const, content: "Welcome.", animationTitle: "Warm Welcome" },
    { role: "user" as const, content: "Brainstorming a new product idea", animationTitle: null },
  ];
  assert.deepEqual(generateLocalTurn(context), generateLocalTurn(context));
});

test("local director avoids repeating recently used titles", () => {
  const message = "We closed the biggest deal of the year";
  const avoided = ["Big Win Energy", "Electric Yes", "Full Bloom"];
  const context = [
    ...avoided.map((title) => ({ role: "assistant" as const, content: "Take.", animationTitle: title })),
    { role: "user" as const, content: message, animationTitle: null },
  ];
  const turn = generateLocalTurn(context);
  assert.equal(turn.plan.title, "Sparks Up");
  assertValidPlan(turn.plan);
});

test("local director turns quoted words and caps into stage text", () => {
  const quoted = generateLocalTurn([{ role: "user", content: 'The vibe is "Electric" tonight' }]);
  const quotedText = quoted.plan.elements.find((element) => element.kind === "text");
  assert.equal(quotedText?.text, "ELECTRIC");

  const caps = generateLocalTurn([{ role: "user", content: "We need to SHIP IT now" }]);
  const capsText = caps.plan.elements.find((element) => element.kind === "text");
  assert.equal(capsText?.text, "SHIP IT");
  assertValidPlan(caps.plan);
});

test("local director handles empty and long message input", () => {
  const empty = generateLocalTurn([]);
  assertValidPlan(empty.plan);
  assert.ok(empty.reply.length > 0);

  const long = generateLocalTurn([{ role: "user", content: "idea ".repeat(600) }]);
  assertValidPlan(long.plan);
  const word = long.plan.elements.find((element) => element.kind === "text");
  assert.ok(word?.text && word.text.length <= 28);
});
