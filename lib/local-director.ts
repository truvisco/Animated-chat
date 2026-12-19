import { normalizePlan } from "@/lib/plan";
import type {
  DirectorContextMessage,
  EaseName,
  GeneratedTurn,
  Motion,
  Palette,
  SceneElement,
  ShapeKind,
} from "@/lib/types";

type Theme =
  | "morning"
  | "celebrate"
  | "party"
  | "love"
  | "ship"
  | "idea"
  | "storm"
  | "rain"
  | "calm"
  | "night"
  | "greeting";

type Rng = () => number;

type DraftElement = Omit<SceneElement, "opacity" | "rotation"> & {
  opacity?: number;
  rotation?: number;
  /** Keeps concentric or carefully aligned elements from drifting. */
  pin?: boolean;
};

type BeatProps = Partial<Pick<Motion, "x" | "y" | "scale" | "rotate" | "opacity" | "stagger">>;

type DraftMotion = Pick<Motion, "target" | "duration" | "start" | "ease"> & BeatProps;

type Recipe = { elements: DraftElement[]; motions: DraftMotion[] };

type ThemeMeta = {
  palette: Palette;
  titles: string[];
  moods: string[];
  words: string[];
  captions: string[];
  replies: string[];
};

/* -------------------------------------------------------------------------- */
/*  Deterministic randomness                                                   */
/* -------------------------------------------------------------------------- */

function hashString(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: Rng, items: T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

function pickFresh<T>(rng: Rng, items: T[], avoid: Array<T | null | undefined>): T {
  const used = new Set(avoid.filter((item): item is T => item !== null && item !== undefined));
  const fresh = items.filter((item) => !used.has(item));
  return pick(rng, fresh.length > 0 ? fresh : items);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function oneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/* -------------------------------------------------------------------------- */
/*  Theme direction                                                            */
/* -------------------------------------------------------------------------- */

const THEME_ORDER: Theme[] = [
  "morning",
  "celebrate",
  "party",
  "love",
  "ship",
  "idea",
  "storm",
  "rain",
  "calm",
  "night",
  "greeting",
];

const THEME_PATTERNS: Record<Theme, Array<[RegExp, number]>> = {
  morning: [
    [/\b(morning|sunrise|sunshine|breakfast|coffee|brunch|wake|woke|waking|fresh day)\b/g, 3],
    [/\b(sun|daylight|early|start)\b/g, 1],
  ],
  celebrate: [
    [/\b(win|won|wins|winning|deal|deals|closed|signed|sold|success|successful|congrats|congratulations|celebrate|celebration|milestone|promotion|award|approved|accepted|champion|record|shipped it|nailed it|we did it)\b/g, 2],
    [/\b(offer|goal|great news|good news|big news|finally)\b/g, 1],
  ],
  party: [
    [/\b(party|dance|dancing|music|friday|weekend|birthday|fun|concert|festival|karaoke|drinks|toast|cheers|playlist|song|groove|disco|night out|let'?s go)\b/g, 2],
  ],
  love: [
    [/\b(love|hearts?|crush|valentine|adore|soulmate|romance|romantic|dating|wedding|anniversary)\b/g, 2],
    [/\b(so sweet|miss you|love you|cute)\b/g, 3],
  ],
  ship: [
    [/\b(ship|shipped|shipping|code|coding|deploy|deployed|build|bug|fix|fixed|merge|merged|commit|repo|release|released|api|app|feature|tests?|pull request|production|prod|terminal|database|server)\b/g, 2],
    [/\b(works|working|done|live|green|ready)\b/g, 1],
  ],
  idea: [
    [/\b(idea|ideas|brainstorm|brainstorming|invent|invention|concept|prototype|design|imagine|curious|maybe|what if|think|thinking|question|hypothesis|sketch|plan|planning)\b/g, 2],
  ],
  storm: [
    [/\b(angry|mad|chaos|storm|furious|rage|stress|stressed|stressful|deadline|panic|panic|fight|argue|argument|broken|outage|fire|urgent|blocked|frustrated|overwhelmed)\b/g, 2],
  ],
  rain: [
    [/\b(rain|rainy|raining|sad|unhappy|blue|cry|crying|tears?|lonely|alone|grey|gray|clouds|cloudy|gloomy|down|heavy|melancholy|miss)\b/g, 2],
    [/\b(quiet afternoon|quiet evening|slow afternoon)\b/g, 1],
  ],
  calm: [
    [/\b(calm|relax|relaxed|relaxing|breathe|breathing|quiet|peace|peaceful|slow|zen|meditate|meditation|rest|gentle|soft|chill|cozy|unplug|still|serene)\b/g, 2],
  ],
  night: [
    [/\b(night|midnight|moon|stars?|starry|late|insomnia|sleepy|sleep|dream|dreams|cosmic|space|galaxy|planet|after hours|3am|2am)\b/g, 2],
  ],
  greeting: [
    [/\b(hello|hi|hey|yo|welcome|howdy|greetings|good to see you|first light)\b/g, 2],
  ],
};

const THEME_META: Record<Theme, ThemeMeta> = {
  celebrate: {
    palette: {
      background: ["#1b0f0a", "#3a130b"],
      ink: "#fff4e4",
      colors: ["#ff5a2a", "#ffd84d", "#f4eee3", "#8cf0c8", "#ff8fb8"],
    },
    titles: ["Big Win Energy", "Electric Yes", "Full Bloom", "Sparks Up"],
    moods: ["electric", "radiant", "triumphant"],
    words: ["BIG WIN", "YES!", "WE DID IT", "BOOM", "NAILED IT"],
    captions: [
      "A full-stage burst for the big news.",
      "Sparks up. The room is celebrating.",
      "Cue the confetti and turn the lights up.",
    ],
    replies: [
      "That is worth making some noise about. I gave it a full-stage burst.",
      "Big moment. The room is cheering in shapes now.",
      "Noted: the room is winning today. Cue the sparks.",
    ],
  },
  party: {
    palette: {
      background: ["#071723", "#0d2c3c"],
      ink: "#f8f5ea",
      colors: ["#ff6b4a", "#ffe45c", "#66e0ff", "#ff8fcf", "#9cff8f"],
    },
    titles: ["House Lights Low", "Confetti Weather", "Friday Frequency", "Dance Floor"],
    moods: ["playful", "loud", "buoyant"],
    words: ["DANCE", "LET'S GO", "FEVER", "ENCORE"],
    captions: [
      "A little pulse for the room's dance floor.",
      "Equalizer bars up. The floor is open.",
      "Color, rhythm, and a reason to move.",
    ],
    replies: [
      "The floor is officially open. I built a little pulse for that one.",
      "Say less. The room is dancing now.",
      "Energy received. Here is a take with the lights down low.",
    ],
  },
  calm: {
    palette: {
      background: ["#0c1a22", "#1d323c"],
      ink: "#eef6f4",
      colors: ["#8fd3e8", "#d7e8ea", "#f3c9a8", "#5d8fa6"],
    },
    titles: ["Slow Exhale", "Soft Landing", "Quiet Water", "Low Tide"],
    moods: ["weightless", "soft", "still"],
    words: ["BREATHE", "SLOW", "EXHALE", "SOFTLY"],
    captions: [
      "A slow breath, drawn in soft motion.",
      "Long waves and a lower tempo.",
      "Room tone: quiet, with space to spare.",
    ],
    replies: [
      "Let us slow the room down. Soft shapes and a long exhale.",
      "Understood. The stage is breathing with you now.",
      "I lowered the tempo. Take a slow look at this one.",
    ],
  },
  rain: {
    palette: {
      background: ["#0c1622", "#16283c"],
      ink: "#eef3fa",
      colors: ["#6e9ac2", "#a9c7e8", "#e6eef7", "#3e638a", "#f3c9a8"],
    },
    titles: ["Blue Hour", "Rain Study", "Grey Weather", "Low Clouds"],
    moods: ["blue", "pensive", "moody"],
    words: ["RAIN", "BLUE HOUR", "HEAVY", "GREY SKY"],
    captions: [
      "Falling lines for a quieter mood.",
      "Let it rain in soft verticals.",
      "Blue hour, with a little weather.",
    ],
    replies: [
      "That mood deserves some weather. I let it rain in soft lines.",
      "I hear you. The room is a little blue right now, and that is allowed.",
      "Let us sit with it. Here is a quiet take for the grey.",
    ],
  },
  love: {
    palette: {
      background: ["#240b12", "#43131f"],
      ink: "#fff1ea",
      colors: ["#ff5d7a", "#ffb1c1", "#ffe7dc", "#ff8c42"],
    },
    titles: ["Two Orbits", "Warm Gravity", "Heart Static", "Close Orbit"],
    moods: ["tender", "warm", "swoony"],
    words: ["LOVE", "XOXO", "SWOON", "HEART"],
    captions: [
      "Two shapes find the same orbit.",
      "Warm colors leaning in close.",
      "A small collision of hearts and light.",
    ],
    replies: [
      "The room just got warmer. Two shapes found the same orbit.",
      "Soft landing. I let the colors lean in close.",
      "That is a heart talking. Here is a take to match.",
    ],
  },
  storm: {
    palette: {
      background: ["#121212", "#2a0c0c"],
      ink: "#f7f0e6",
      colors: ["#ff4d36", "#f2ede4", "#ffb000", "#6c7a89"],
    },
    titles: ["Weather Warning", "Red Sky", "Static Season", "Thunder Head"],
    moods: ["charged", "sharp", "loud"],
    words: ["STORM", "RED ALERT", "STATIC", "HOLD ON"],
    captions: [
      "Tension, cut into hard angles.",
      "The forecast called for red.",
      "All the room's static, on one stage.",
    ],
    replies: [
      "Okay, the room is loud. I gave that tension some red and some edges.",
      "That is a lot of weather. Let us put it on the stage instead.",
      "I felt the static. Here is a take with the volume up.",
    ],
  },
  idea: {
    palette: {
      background: ["#10120a", "#1e2610"],
      ink: "#f8f7ec",
      colors: ["#d9ff57", "#ffe45c", "#f4f1e4", "#ff8a3d"],
    },
    titles: ["What If Machine", "Spark Theory", "Lightbulb Hour", "First Draft"],
    moods: ["curious", "bright", "inventive"],
    words: ["WHAT IF", "IDEA!", "OH!", "WAIT..."],
    captions: [
      "A small spark, blown up in light.",
      "Rays out. The idea is taking shape.",
      "A lightbulb moment with a pulse.",
    ],
    replies: [
      "Now that is a spark. I lit the stage around it.",
      "I like where that is going. Here is what the idea looks like in motion.",
      "Curiosity received. Cue the lightbulb.",
    ],
  },
  ship: {
    palette: {
      background: ["#07130f", "#0d2620"],
      ink: "#effaf4",
      colors: ["#7cffb2", "#e8ff7a", "#f2f0e6", "#53c8ff"],
    },
    titles: ["Green Build", "Ship It", "Terminal Bloom", "Clean Run"],
    moods: ["locked in", "snappy", "green"],
    words: ["SHIPPED", "IT WORKS", "GREEN", "DEPLOY"],
    captions: [
      "Blocks click into place. The build is green.",
      "A clean run, rendered in neon.",
      "Momentum, assembled piece by piece.",
    ],
    replies: [
      "Green light. I assembled a take for the build.",
      "That sounds shipped. The room is running clean.",
      "Momentum noted. Here is a take that clicks into place.",
    ],
  },
  morning: {
    palette: {
      background: ["#2a160b", "#4a2a12"],
      ink: "#fff6e8",
      colors: ["#ffb347", "#ffe08a", "#fff3de", "#ff6f3c", "#7ed9a7"],
    },
    titles: ["First Light", "Slow Morning", "Sunday Glow", "Open Windows"],
    moods: ["sun-soaked", "easy", "fresh"],
    words: ["MORNING", "FRESH", "SLOW START", "HELLO"],
    captions: [
      "A low sun and a gentle start.",
      "Warm light rolling in like a tide.",
      "Soft edges for the first hours of the day.",
    ],
    replies: [
      "A slow start looks good on this room. Warm light, low tempo.",
      "Morning received. I poured some sunrise into the stage.",
      "Fresh start. Here is a gentle take to ease in.",
    ],
  },
  night: {
    palette: {
      background: ["#080b1a", "#111a3a"],
      ink: "#f5f1e8",
      colors: ["#f6e7a8", "#8fa8ff", "#ff8f6b", "#dce4f7"],
    },
    titles: ["After Hours", "Midnight Orbit", "Moon Math", "Low Beams"],
    moods: ["nocturnal", "dreamy", "cool"],
    words: ["AFTER HOURS", "MOON", "NIGHT OWL", "DREAM"],
    captions: [
      "Lights low. Stars out.",
      "A small planet for the late shift.",
      "The room after dark, in slow orbit.",
    ],
    replies: [
      "The room is in after-hours mode. I dimmed the lights and rolled out the stars.",
      "Late-night thoughts deserve a little space. Here is a quiet orbit.",
      "I turned the volume down and let the moon do the talking.",
    ],
  },
  greeting: {
    palette: {
      background: ["#17130f", "#2b2118"],
      ink: "#f8f1e4",
      colors: ["#ff6a3d", "#f5c84c", "#f2e9d8", "#7ed9c4"],
    },
    titles: ["Open Door", "First Light", "Hello Room", "Warm Welcome"],
    moods: ["open", "warm", "bright"],
    words: ["HELLO", "WELCOME", "HI THERE", "GOOD DAY"],
    captions: [
      "A warm opener for the room.",
      "Shapes in motion, ready for what comes next.",
      "First take of the conversation.",
    ],
    replies: [
      "Welcome in. I broke the ice with a little motion.",
      "Hello back. Here is a first take to set the tone.",
      "Good to see you in the room. Let us start with something warm.",
    ],
  },
};

function detectTheme(text: string): Theme {
  const haystack = ` ${text.toLowerCase()} `;
  let bestTheme: Theme = "greeting";
  let bestScore = 0;

  for (const theme of THEME_ORDER) {
    let score = 0;
    for (const [pattern, weight] of THEME_PATTERNS[theme]) {
      const matches = haystack.match(pattern);
      if (matches) score += matches.length * weight;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTheme = theme;
    }
  }
  return bestTheme;
}

function chooseWord(message: string, theme: Theme, rng: Rng): string {
  const quoted = message.match(/["“”'‘’]([^"“”'‘’]{2,14})["“”'‘’]/);
  if (quoted) {
    const phrase = quoted[1].trim().replace(/\s+/g, " ").toUpperCase();
    if (phrase.length >= 2) return phrase;
  }

  const caps = message.match(/\b[A-Z][A-Z0-9!?]{1,}(?:\s+[A-Z][A-Z0-9!?]{1,})?\b/);
  if (caps && caps[0].length <= 13) {
    const phrase = caps[0].trim();
    const words = phrase.split(/\s+/);
    if (words.length <= 3 && phrase.length >= 2) return phrase;
  }

  return pick(rng, THEME_META[theme].words);
}

function wordSize(word: string, base: number): number {
  const longestLine = Math.max(...word.split("\n").map((line) => line.length));
  if (longestLine <= 4) return base + 1.5;
  if (longestLine <= 6) return base + 0.5;
  if (longestLine <= 8) return base - 0.5;
  if (longestLine <= 10) return base - 1.8;
  if (longestLine <= 12) return base - 2.8;
  return base - 3.8;
}

function wordX(word: string): number {
  return word.length > 9 ? 28.5 : 31.5;
}

/* -------------------------------------------------------------------------- */
/*  Draft helpers                                                              */
/* -------------------------------------------------------------------------- */

function el(
  id: string,
  kind: ShapeKind,
  x: number,
  y: number,
  size: number,
  color: string,
  extra: Partial<DraftElement> = {},
): DraftElement {
  return { id, kind, x, y, size, color, ...extra };
}

function beat(target: string, start: number, duration: number, ease: EaseName, props: BeatProps = {}): DraftMotion {
  return { target, start, duration, ease, ...props };
}

function swatch(palette: Palette, index: number): string {
  return palette.colors[index % palette.colors.length];
}

function jitterElements(elements: DraftElement[], rng: Rng): DraftElement[] {
  return elements.map((element) => {
    if (element.kind === "text" || element.pin) return element;
    const dx = (rng() - 0.5) * 4;
    const dy = (rng() - 0.5) * 3.6;
    const factor = 1 + (rng() - 0.5) * 0.07;
    return {
      ...element,
      x: clamp(element.x + dx, 3, 97),
      y: clamp(element.y + dy, 4, 94),
      size: element.size * factor,
    };
  });
}

function getElement(elements: DraftElement[], id: string): DraftElement {
  const element = elements.find((item) => item.id === id);
  if (!element) throw new Error(`Missing element "${id}" in local recipe`);
  return element;
}

function driftFrom(
  origin: { x: number; y: number },
  target: DraftElement,
  start: number,
  duration: number,
  staggerOffset = 0,
): DraftMotion {
  return beat(target.id, start + staggerOffset, duration, "outExpo", {
    x: [oneDecimal(origin.x - target.x), 0],
    y: [oneDecimal(origin.y - target.y), 0],
  });
}

/* -------------------------------------------------------------------------- */
/*  Recipes                                                                    */
/* -------------------------------------------------------------------------- */

function buildCelebrate(palette: Palette, word: string, rng: Rng): Recipe {
  const c = palette.colors;
  const sparkDefs: Array<[string, number, number, number, string]> = [
    ["spark1", 26, 24, 7, swatch(palette, 3)],
    ["spark2", 90, 22, 6, swatch(palette, 1)],
    ["spark3", 56, 76, 8, swatch(palette, 3)],
    ["spark4", 92, 66, 5.5, swatch(palette, 4)],
    ["spark5", 40, 68, 5, swatch(palette, 1)],
    ["spark6", 80, 14, 4.5, swatch(palette, 2)],
  ];

  const elements = jitterElements(
    [
      el("rays", "burst", 72, 46, 96, swatch(palette, 1), { opacity: 0.9, pin: true }),
      el("halo", "ring", 72, 46, 64, swatch(palette, 2), { opacity: 0.65, pin: true }),
      el("sun", "orb", 72, 46, 42, swatch(palette, 0), { secondary: swatch(palette, 1), pin: true }),
      el("ribbon", "pill", 72, 82, 28, swatch(palette, 2), { opacity: 0.92, rotation: -4, pin: true }),
      ...sparkDefs.map(([id, x, y, size, color]) => el(id, "spark", x, y, size, color, { opacity: 0.95 })),
      el("confetti1", "square", 83, 56, 5, swatch(palette, 3), { opacity: 0.9, rotation: 20 }),
      el("confetti2", "triangle", 62, 26, 6, swatch(palette, 4), { opacity: 0.9, rotation: -15 }),
      el("confetti3", "square", 88, 38, 4, swatch(palette, 2), { opacity: 0.85, rotation: 35 }),
      el("word", "text", wordX(word), 49, wordSize(word, 13), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const sun = getElement(elements, "sun");
  const sparks = sparkDefs.map(([id]) => getElement(elements, id));

  const motions: DraftMotion[] = [
    beat("rays", 100, 1700, "outExpo", { scale: [0.25, 1.08, 1], rotate: [-90, 0], opacity: [0, 0.9] }),
    beat("halo", 180, 1500, "outExpo", { scale: [0.3, 1.06, 1], rotate: [25, 0], opacity: [0, 0.65] }),
    beat("sun", 240, 1350, "outExpo", { y: [16, 0], scale: [0.08, 1.16, 1], rotate: [-25, 0], opacity: [0, 1] }),
    beat("ribbon", 820, 1100, "outExpo", {
      x: [26, 0],
      scale: [0.55, 1.08, 1],
      rotate: [-14, -4],
      opacity: [0, 0.92],
    }),
    beat("word", 480, 1150, "outExpo", { y: [14, 0], scale: [0.78, 1.05, 1], rotate: [-5, 0], opacity: [0, 1] }),
    beat(sparks.map((spark) => spark.id).join(","), 620, 1100, "outExpo", {
      scale: [0, 1.28, 1],
      rotate: [-130, 0],
      opacity: [0, 0.95],
      stagger: 75,
    }),
    ...sparks.map((spark, index) => driftFrom(sun, spark, 620, 1100, index * 75)),
    beat("confetti1,confetti2,confetti3", 880, 1250, "outCubic", {
      y: [-34, 0],
      rotate: [-210, 0],
      scale: [0.5, 1.08, 1],
      opacity: [0, 0.9],
      stagger: 90,
    }),
  ];

  return { elements, motions };
}

function buildParty(palette: Palette, word: string, rng: Rng): Recipe {
  const barColors = [0, 1, 2, 3, 4, 0, 1];
  const barHeights = [18, 28, 22, 34, 26, 38, 20];
  const barXs = [48, 55, 62, 69, 76, 83, 90];

  const barElements = barXs.map((x, index) =>
    el(`bar${index + 1}`, "bar", x, 76, barHeights[index], swatch(palette, barColors[index]), {
      opacity: 0.95,
    }),
  );

  const elements = jitterElements(
    [
      el("ring", "ring", 72, 37, 42, swatch(palette, 2), { opacity: 0.9, pin: true }),
      el("core", "orb", 72, 37, 19, swatch(palette, 1), { secondary: swatch(palette, 0), pin: true }),
      el("blob", "blob", 23, 78, 24, swatch(palette, 3), { secondary: swatch(palette, 0), opacity: 0.88 }),
      ...barElements,
      el("spark1", "spark", 43, 20, 6.5, swatch(palette, 1), { opacity: 0.95 }),
      el("spark2", "spark", 92, 20, 5, swatch(palette, 3), { opacity: 0.95 }),
      el("spark3", "spark", 34, 66, 5.5, swatch(palette, 2), { opacity: 0.9 }),
      el("word", "text", wordX(word), 48, wordSize(word, 13.5), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const barTargets = barElements.map((bar) => bar.id).join(",");
  const motions: DraftMotion[] = [
    beat("ring", 60, 1600, "outExpo", { scale: [0.25, 1.08, 1], rotate: [-140, 0], opacity: [0, 0.9] }),
    beat("core", 300, 1300, "outExpo", { scale: [0, 1.25, 0.92, 1], rotate: [0, 180], opacity: [0, 1] }),
    beat(barTargets, 420, 1000, "outExpo", {
      y: [28, -4, 0],
      scale: [0.6, 1.06, 1],
      opacity: [0, 0.95],
      stagger: 70,
    }),
    beat("word", 560, 1100, "outExpo", { y: [12, 0], rotate: [-4, 0], scale: [0.84, 1.06, 1], opacity: [0, 1] }),
    beat("blob", 700, 1300, "outExpo", { x: [-22, 0], rotate: [40, 0], scale: [0.5, 1.08, 1], opacity: [0, 0.88] }),
    beat("spark1,spark2,spark3", 920, 1000, "outBack", {
      scale: [0, 1.28, 1],
      rotate: [-100, 0],
      opacity: [0, 0.95],
      stagger: 90,
    }),
  ];

  return { elements, motions };
}

function buildCalm(palette: Palette, word: string, rng: Rng): Recipe {
  const elements = jitterElements(
    [
      el("blob", "blob", 72, 52, 58, swatch(palette, 0), { secondary: swatch(palette, 2), opacity: 0.92, pin: true }),
      el("ring", "ring", 72, 52, 74, swatch(palette, 1), { opacity: 0.55, pin: true }),
      el("wave1", "wave", 67, 79, 82, swatch(palette, 0), { secondary: swatch(palette, 1), opacity: 0.85 }),
      el("wave2", "wave", 58, 89, 96, swatch(palette, 1), { secondary: swatch(palette, 2), opacity: 0.42 }),
      el("s1", "spark", 29, 26, 7, swatch(palette, 2), { opacity: 0.9 }),
      el("s2", "spark", 90, 70, 5, swatch(palette, 0), { opacity: 0.85 }),
      el("word", "text", wordX(word), 47, wordSize(word, 13), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const motions: DraftMotion[] = [
    beat("blob", 0, 2200, "inOutSine", { y: [10, 0], scale: [0.55, 1.06, 1], rotate: [-20, 5], opacity: [0, 0.92] }),
    beat("ring", 160, 2400, "inOutSine", { scale: [0.6, 1.06, 1], rotate: [30, -5], opacity: [0, 0.55] }),
    beat("wave1", 200, 2000, "inOutSine", { x: [-18, 0], scale: [0.93, 1.04, 1], opacity: [0, 0.85] }),
    beat("wave2", 340, 2300, "inOutSine", { x: [16, 0], scale: [0.95, 1.03, 1], opacity: [0, 0.42] }),
    beat("word", 480, 1500, "outCubic", { y: [10, 0], scale: [0.93, 1.03, 1], opacity: [0, 1] }),
    beat("s1", 900, 1400, "outExpo", { scale: [0, 1.2, 1], rotate: [-100, 0], opacity: [0, 0.9] }),
    beat("s2", 1080, 1400, "outExpo", { scale: [0, 1.2, 1], rotate: [-100, 0], opacity: [0, 0.85] }),
  ];

  return { elements, motions };
}

function buildRain(palette: Palette, word: string, rng: Rng): Recipe {
  const dropDefs: Array<[string, number, number, number, string]> = [
    ["d1", 25, 22, 16, swatch(palette, 0)],
    ["d2", 36, 18, 20, swatch(palette, 1)],
    ["d3", 52, 24, 18, swatch(palette, 3)],
    ["d4", 62, 38, 26, swatch(palette, 2)],
    ["d5", 70, 22, 16, swatch(palette, 1)],
    ["d6", 76, 50, 24, swatch(palette, 0)],
    ["d7", 92, 46, 24, swatch(palette, 3)],
  ];

  const elements = jitterElements(
    [
      el("moon", "ring", 87, 24, 25, swatch(palette, 2), { opacity: 0.9, pin: true }),
      el("puddle", "blob", 70, 85, 46, swatch(palette, 3), { secondary: swatch(palette, 0), opacity: 0.55, pin: true }),
      el("wave1", "wave", 68, 80, 90, swatch(palette, 1), { secondary: swatch(palette, 0), opacity: 0.65 }),
      el("wave2", "wave", 52, 90, 102, swatch(palette, 3), { secondary: swatch(palette, 1), opacity: 0.4 }),
      ...dropDefs.map(([id, x, y, size, color]) => el(id, "bar", x, y, size, color, { opacity: 0.85 })),
      el("word", "text", wordX(word), 50, wordSize(word, 13), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const dropTargets = dropDefs.map(([id]) => id).join(",");
  const motions: DraftMotion[] = [
    beat("moon", 80, 1700, "outExpo", { y: [-10, 0], scale: [0.5, 1.06, 1], opacity: [0, 0.9] }),
    beat("puddle", 180, 1600, "outCubic", { y: [8, 0], scale: [0.35, 1.06, 1], opacity: [0, 0.55] }),
    beat("wave1", 220, 1900, "inOutSine", { x: [-16, 0], scale: [0.94, 1.04, 1], opacity: [0, 0.65] }),
    beat("wave2", 360, 2100, "inOutSine", { x: [14, 0], scale: [0.95, 1.03, 1], opacity: [0, 0.4] }),
    beat("word", 420, 1300, "outCubic", { y: [10, 0], scale: [0.92, 1.03, 1], opacity: [0, 1] }),
    beat(dropTargets, 520, 1200, "outCubic", {
      y: [-26, 0],
      rotate: [6, -5],
      scale: [0.7, 1.02, 1],
      opacity: [0, 0.85],
      stagger: 80,
    }),
  ];

  return { elements, motions };
}

function buildLove(palette: Palette, word: string, rng: Rng): Recipe {
  const sparkDefs: Array<[string, number, number, number, string]> = [
    ["s1", 44, 24, 7, swatch(palette, 2)],
    ["s2", 91, 66, 6, swatch(palette, 3)],
    ["s3", 52, 74, 5, swatch(palette, 1)],
    ["s4", 89, 22, 5, swatch(palette, 2)],
  ];

  const elements = jitterElements(
    [
      el("ring", "ring", 68, 47, 62, swatch(palette, 2), { opacity: 0.5, pin: true }),
      el("left", "orb", 60, 47, 34, swatch(palette, 0), { secondary: swatch(palette, 2), pin: true }),
      el("right", "orb", 76, 47, 34, swatch(palette, 1), { secondary: swatch(palette, 2), pin: true }),
      el("pill", "pill", 68, 76, 30, swatch(palette, 3), { opacity: 0.9, pin: true }),
      ...sparkDefs.map(([id, x, y, size, color]) => el(id, "spark", x, y, size, color, { opacity: 0.95 })),
      el("word", "text", wordX(word), 47, wordSize(word, 12.5), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const center = { x: 68, y: 47 };
  const sparks = sparkDefs.map(([id]) => getElement(elements, id));

  const motions: DraftMotion[] = [
    beat("ring", 320, 1900, "outExpo", { scale: [0.35, 1.06, 1], rotate: [-70, 15], opacity: [0, 0.5] }),
    beat("left", 40, 1500, "outExpo", { x: [-24, 0], scale: [0.4, 1.08, 1], rotate: [-25, 0], opacity: [0, 1] }),
    beat("right", 140, 1500, "outExpo", { x: [24, 0], scale: [0.4, 1.08, 1], rotate: [25, 0], opacity: [0, 1] }),
    beat("pill", 760, 1200, "outExpo", {
      x: [26, 0],
      scale: [0.55, 1.06, 1],
      rotate: [10, 0],
      opacity: [0, 0.9],
    }),
    beat("word", 520, 1200, "outExpo", { y: [10, 0], scale: [0.86, 1.05, 1], rotate: [-4, 0], opacity: [0, 1] }),
    beat(sparks.map((spark) => spark.id).join(","), 880, 1000, "outBack", {
      scale: [0, 1.25, 1],
      rotate: [-110, 0],
      opacity: [0, 0.95],
      stagger: 100,
    }),
    ...sparks.map((spark, index) => driftFrom(center, spark, 880, 1000, index * 100)),
  ];

  return { elements, motions };
}

function buildStorm(palette: Palette, word: string, rng: Rng): Recipe {
  const elements = jitterElements(
    [
      el("dots", "dots", 88, 26, 26, swatch(palette, 2), { opacity: 0.32, pin: true }),
      el("ring", "ring", 71, 47, 60, swatch(palette, 1), { opacity: 0.45, pin: true }),
      el("slash1", "bar", 62, 44, 72, swatch(palette, 0), { opacity: 0.92, rotation: 34, pin: true }),
      el("slash2", "bar", 74, 56, 64, swatch(palette, 2), { opacity: 0.82, rotation: -40, pin: true }),
      el("s1", "spark", 42, 24, 7, swatch(palette, 1), { opacity: 0.95 }),
      el("s2", "spark", 90, 74, 6.5, swatch(palette, 0), { opacity: 0.95 }),
      el("s3", "spark", 54, 78, 5.5, swatch(palette, 2), { opacity: 0.9 }),
      el("s4", "spark", 30, 78, 5, swatch(palette, 1), { opacity: 0.9 }),
      el("word", "text", wordX(word), 49, wordSize(word, 13.5), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const motions: DraftMotion[] = [
    beat("dots", 0, 1700, "outCubic", { rotate: [0, -35], scale: [0.75, 1.06, 1], opacity: [0, 0.32] }),
    beat("slash1", 80, 1050, "outExpo", { x: [-52, 0], scale: [0.5, 1.06, 1], rotate: [-75, 0], opacity: [0, 0.92] }),
    beat("slash2", 180, 1100, "outExpo", { x: [48, 0], scale: [0.5, 1.06, 1], rotate: [70, 0], opacity: [0, 0.82] }),
    beat("ring", 240, 1650, "outExpo", {
      scale: [0.15, 1.18, 0.95, 1],
      rotate: [-55, 25],
      opacity: [0, 0.45],
    }),
    beat("word", 480, 950, "outExpo", {
      scale: [1.32, 0.95, 1],
      rotate: [3, -2, 0],
      opacity: [0, 1],
    }),
    beat("s1,s2,s3,s4", 780, 950, "outBack", {
      scale: [0, 1.3, 1],
      rotate: [-150, 0],
      opacity: [0, 0.95],
      stagger: 70,
    }),
  ];

  return { elements, motions };
}

function buildIdea(palette: Palette, word: string, rng: Rng): Recipe {
  const sparkDefs: Array<[string, number, number, number, string]> = [
    ["s1", 42, 24, 7, swatch(palette, 2)],
    ["s2", 92, 32, 6, swatch(palette, 3)],
    ["s3", 58, 74, 5.5, swatch(palette, 1)],
    ["s4", 92, 60, 5, swatch(palette, 2)],
  ];

  const elements = jitterElements(
    [
      el("rays", "burst", 72, 46, 88, swatch(palette, 1), { opacity: 0.92, pin: true }),
      el("ring", "ring", 72, 46, 58, swatch(palette, 2), { opacity: 0.6, pin: true }),
      el("bulb", "orb", 72, 46, 36, swatch(palette, 0), { secondary: swatch(palette, 1), pin: true }),
      el("dots", "dots", 86, 78, 26, swatch(palette, 2), { opacity: 0.45 }),
      el("pill", "pill", 72, 81, 28, swatch(palette, 3), { opacity: 0.92, pin: true }),
      ...sparkDefs.map(([id, x, y, size, color]) => el(id, "spark", x, y, size, color, { opacity: 0.95 })),
      el("word", "text", wordX(word), 48, wordSize(word, 13), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const bulb = getElement(elements, "bulb");
  const sparks = sparkDefs.map(([id]) => getElement(elements, id));

  const motions: DraftMotion[] = [
    beat("rays", 80, 1800, "outExpo", { rotate: [-110, 0], scale: [0.25, 1.08, 1], opacity: [0, 0.92] }),
    beat("ring", 260, 1800, "outExpo", { rotate: [55, -8], scale: [0.4, 1.05, 1], opacity: [0, 0.6] }),
    beat("bulb", 140, 1400, "outExpo", {
      y: [14, 0],
      scale: [0.08, 1.16, 0.96, 1],
      opacity: [0, 1],
    }),
    beat("dots", 620, 1500, "outCubic", { rotate: [0, 38], scale: [0.7, 1.04, 1], opacity: [0, 0.45] }),
    beat("pill", 860, 1200, "outExpo", {
      x: [-22, 0],
      y: [12, 0],
      scale: [0.5, 1.08, 1],
      rotate: [-10, 0],
      opacity: [0, 0.92],
    }),
    beat("word", 520, 1200, "outExpo", { y: [12, 0], rotate: [-3, 0], scale: [0.86, 1.04, 1], opacity: [0, 1] }),
    beat(sparks.map((spark) => spark.id).join(","), 920, 1000, "outBack", {
      scale: [0, 1.28, 1],
      rotate: [-130, 0],
      opacity: [0, 0.95],
      stagger: 95,
    }),
    ...sparks.map((spark, index) => driftFrom(bulb, spark, 920, 1000, index * 95)),
  ];

  return { elements, motions };
}

function buildShip(palette: Palette, word: string, rng: Rng): Recipe {
  const elements = jitterElements(
    [
      el("grid", "dots", 70, 50, 74, swatch(palette, 0), { opacity: 0.24, pin: true }),
      el("arc", "arc", 70, 48, 58, swatch(palette, 0), { opacity: 0.8, pin: true }),
      el("block1", "square", 56, 64, 16, swatch(palette, 0), { opacity: 0.95, rotation: 8 }),
      el("block2", "square", 70, 46, 22, swatch(palette, 1), { opacity: 0.95, rotation: -10 }),
      el("block3", "pill", 82, 66, 28, swatch(palette, 3), { opacity: 0.9, rotation: 6 }),
      el("s1", "spark", 44, 25, 6.5, swatch(palette, 2), { opacity: 0.95 }),
      el("s2", "spark", 91, 30, 6, swatch(palette, 1), { opacity: 0.95 }),
      el("s3", "spark", 83, 84, 5, swatch(palette, 3), { opacity: 0.9 }),
      el("word", "text", wordX(word), 48, wordSize(word, 12.5), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const motions: DraftMotion[] = [
    beat("grid", 0, 1800, "outCubic", { rotate: [0, 28], scale: [0.75, 1.04, 1], opacity: [0, 0.24] }),
    beat("arc", 140, 1500, "outExpo", { rotate: [-110, 15], scale: [0.3, 1.05, 1], opacity: [0, 0.8] }),
    beat("block1", 300, 1100, "outExpo", {
      y: [24, 0],
      rotate: [-45, 0],
      scale: [0.35, 1.12, 1],
      opacity: [0, 0.95],
    }),
    beat("block2", 430, 1100, "outExpo", {
      y: [-22, 0],
      rotate: [35, 0],
      scale: [0.35, 1.1, 1],
      opacity: [0, 0.95],
    }),
    beat("block3", 570, 1100, "outExpo", {
      x: [24, 0],
      rotate: [18, 0],
      scale: [0.45, 1.06, 1],
      opacity: [0, 0.9],
    }),
    beat("word", 520, 1150, "outExpo", { y: [10, 0], scale: [0.9, 1.04, 1], opacity: [0, 1] }),
    beat("s1,s2,s3", 940, 1000, "outBack", {
      scale: [0, 1.25, 1],
      rotate: [-110, 0],
      opacity: [0, 0.95],
      stagger: 110,
    }),
  ];

  return { elements, motions };
}

function buildMorning(palette: Palette, word: string, rng: Rng): Recipe {
  const elements = jitterElements(
    [
      el("halo", "ring", 72, 40, 56, swatch(palette, 1), { opacity: 0.55, pin: true }),
      el("sun", "orb", 72, 40, 34, swatch(palette, 0), { secondary: swatch(palette, 1), pin: true }),
      el("wave1", "wave", 68, 78, 86, swatch(palette, 1), { secondary: swatch(palette, 0), opacity: 0.85 }),
      el("wave2", "wave", 58, 88, 98, swatch(palette, 3), { secondary: swatch(palette, 4), opacity: 0.45 }),
      el("s1", "spark", 40, 26, 6.5, swatch(palette, 2), { opacity: 0.95 }),
      el("s2", "spark", 92, 58, 5.5, swatch(palette, 2), { opacity: 0.95 }),
      el("s3", "spark", 48, 72, 5, swatch(palette, 4), { opacity: 0.9 }),
      el("word", "text", wordX(word), 47, wordSize(word, 13), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const motions: DraftMotion[] = [
    beat("halo", 80, 1700, "outExpo", { scale: [0.3, 1.08, 1], rotate: [35, 0], opacity: [0, 0.55] }),
    beat("sun", 120, 1750, "outExpo", { y: [22, 0], scale: [0.2, 1.1, 1], rotate: [-18, 0], opacity: [0, 1] }),
    beat("wave1", 240, 1900, "inOutSine", { x: [-18, 0], scale: [0.94, 1.04, 1], opacity: [0, 0.85] }),
    beat("wave2", 340, 2100, "inOutSine", { x: [18, 0], scale: [0.95, 1.03, 1], opacity: [0, 0.45] }),
    beat("word", 480, 1200, "outExpo", { y: [10, 0], scale: [0.9, 1.04, 1], opacity: [0, 1] }),
    beat("s1,s2,s3", 900, 1000, "outBack", {
      scale: [0, 1.25, 1],
      rotate: [-100, 0],
      opacity: [0, 0.95],
      stagger: 100,
    }),
  ];

  return { elements, motions };
}

function buildNight(palette: Palette, word: string, rng: Rng): Recipe {
  const elements = jitterElements(
    [
      el("stars", "dots", 62, 40, 92, swatch(palette, 3), { opacity: 0.33, pin: true }),
      el("orbit", "arc", 72, 47, 64, swatch(palette, 0), { opacity: 0.85, rotation: 25, pin: true }),
      el("planet", "orb", 72, 47, 34, swatch(palette, 1), { secondary: swatch(palette, 0), pin: true }),
      el("moon", "orb", 86, 28, 10, swatch(palette, 0), { opacity: 1 }),
      el("pill", "pill", 75, 79, 26, swatch(palette, 2), { opacity: 0.9, pin: true }),
      el("s1", "spark", 48, 24, 6, swatch(palette, 0), { opacity: 0.95 }),
      el("s2", "spark", 92, 68, 5.5, swatch(palette, 2), { opacity: 0.95 }),
      el("s3", "spark", 56, 74, 5, swatch(palette, 3), { opacity: 0.9 }),
      el("word", "text", wordX(word), 47, wordSize(word, 13), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const motions: DraftMotion[] = [
    beat("stars", 0, 2200, "inOutSine", { rotate: [0, 12], scale: [0.88, 1.03, 1], opacity: [0, 0.33] }),
    beat("planet", 160, 1700, "outExpo", { x: [18, 0], scale: [0.2, 1.07, 1], rotate: [-30, 0], opacity: [0, 1] }),
    beat("orbit", 280, 1900, "outExpo", { rotate: [-95, 0], scale: [0.45, 1.05, 1], opacity: [0, 0.85] }),
    beat("moon", 680, 1300, "outExpo", { x: [14, 0], y: [-10, 0], scale: [0, 1.2, 1], opacity: [0, 1] }),
    beat("pill", 840, 1200, "outExpo", {
      x: [22, 0],
      scale: [0.55, 1.07, 1],
      rotate: [12, 0],
      opacity: [0, 0.9],
    }),
    beat("word", 480, 1250, "outExpo", { y: [10, 0], scale: [0.92, 1.03, 1], rotate: [-2, 0], opacity: [0, 1] }),
    beat("s1,s2,s3", 960, 1100, "outBack", {
      scale: [0, 1.22, 1],
      rotate: [-100, 0],
      opacity: [0, 0.95],
      stagger: 110,
    }),
  ];

  return { elements, motions };
}

function buildGreeting(palette: Palette, word: string, rng: Rng): Recipe {
  const elements = jitterElements(
    [
      el("wave", "wave", 66, 84, 94, swatch(palette, 3), { secondary: swatch(palette, 1), opacity: 0.45, pin: true }),
      el("arc", "arc", 72, 46, 72, swatch(palette, 3), { opacity: 0.65, rotation: 40, pin: true }),
      el("ring", "ring", 72, 46, 62, swatch(palette, 2), { opacity: 0.6, pin: true }),
      el("orb", "orb", 72, 46, 36, swatch(palette, 0), { secondary: swatch(palette, 1), pin: true }),
      el("pill", "pill", 72, 82, 28, swatch(palette, 1), { opacity: 0.95, rotation: -3, pin: true }),
      el("s1", "spark", 44, 24, 6.5, swatch(palette, 1), { opacity: 0.95 }),
      el("s2", "spark", 92, 68, 5.5, swatch(palette, 3), { opacity: 0.95 }),
      el("s3", "spark", 54, 70, 5, swatch(palette, 2), { opacity: 0.9 }),
      el("word", "text", wordX(word), 49, wordSize(word, 13), palette.ink, { text: word, pin: true }),
    ],
    rng,
  );

  const motions: DraftMotion[] = [
    beat("wave", 360, 1900, "inOutSine", { x: [-16, 0], scale: [0.94, 1.04, 1], opacity: [0, 0.45] }),
    beat("arc", 260, 1800, "outExpo", { rotate: [90, 0], scale: [0.5, 1.04, 1], opacity: [0, 0.65] }),
    beat("ring", 200, 1700, "outExpo", { rotate: [60, -8], scale: [0.35, 1.06, 1], opacity: [0, 0.6] }),
    beat("orb", 100, 1500, "outExpo", {
      x: [16, 0],
      y: [8, 0],
      scale: [0.15, 1.1, 1],
      rotate: [-25, 0],
      opacity: [0, 1],
    }),
    beat("pill", 650, 1200, "outExpo", {
      x: [24, 0],
      scale: [0.5, 1.08, 1],
      rotate: [-12, -3],
      opacity: [0, 0.95],
    }),
    beat("word", 480, 1200, "outExpo", { y: [12, 0], rotate: [-3, 0], scale: [0.88, 1.04, 1], opacity: [0, 1] }),
    beat("s1,s2,s3", 950, 950, "outBack", {
      scale: [0, 1.25, 1],
      rotate: [-110, 0],
      opacity: [0, 0.95],
      stagger: 105,
    }),
  ];

  return { elements, motions };
}

const RECIPES: Record<Theme, (palette: Palette, word: string, rng: Rng) => Recipe> = {
  celebrate: buildCelebrate,
  party: buildParty,
  calm: buildCalm,
  rain: buildRain,
  love: buildLove,
  storm: buildStorm,
  idea: buildIdea,
  ship: buildShip,
  morning: buildMorning,
  night: buildNight,
  greeting: buildGreeting,
};

/* -------------------------------------------------------------------------- */
/*  Public API                                                                 */
/* -------------------------------------------------------------------------- */

function clonePalette(palette: Palette): Palette {
  return {
    background: [palette.background[0], palette.background[1]],
    ink: palette.ink,
    colors: [...palette.colors],
  };
}

export function generateLocalTurn(context: DirectorContextMessage[]): GeneratedTurn {
  const latestUser = [...context].reverse().find((message) => message.role === "user");
  const prompt = latestUser?.content?.trim() || "hello room";
  const recentTitles = context.slice(-8).map((message) => message.animationTitle ?? null);
  const seed = `${prompt.toLowerCase()}::${context.length}::${recentTitles.filter(Boolean).join("|")}`;
  const rng = mulberry32(hashString(seed));

  const theme = detectTheme(prompt);
  const meta = THEME_META[theme];
  const palette = clonePalette(meta.palette);
  if (rng() < 0.35) {
    palette.background = [palette.background[1], palette.background[0]];
  }

  const title = pickFresh(rng, meta.titles, recentTitles);
  const word = chooseWord(prompt, theme, rng);
  const caption = pick(rng, meta.captions);
  const reply = pick(rng, meta.replies);
  const mood = pick(rng, meta.moods);

  const recipe = RECIPES[theme](palette, word, rng);
  const plan = normalizePlan({
    version: 1,
    title,
    mood,
    caption,
    palette,
    elements: recipe.elements,
    motions: recipe.motions,
  });

  if (!plan) {
    throw new Error("The local director could not build a valid animation plan.");
  }

  return {
    reply,
    plan,
    source: "local-director",
    model: "muse-local-v1",
  };
}
