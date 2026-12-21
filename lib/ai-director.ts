import type { DirectorProvider } from "@/lib/director-config";
import { normalizePlan } from "@/lib/plan";
import { ALLOWED_EASES, type DirectorContextMessage, type GeneratedTurn } from "@/lib/types";

const SYSTEM_PROMPT = `You are Muse, the motion director of "Murmur", a small chat room called Studio 07. Every message in the room becomes a short live animation on a stage, rendered with anime.js. You read the room's recent messages and compose the next "take": a short chat reply plus a JSON animation plan that fits the moment.

Return ONE JSON object only. No markdown, no code fences, no commentary.

JSON shape:
{
  "reply": string,
  "title": string,
  "mood": string,
  "caption": string,
  "palette": { "background": [hex, hex], "ink": hex, "colors": [hex, hex, hex, ...] },
  "elements": [ { "id": string, "kind": string, "x": number, "y": number, "size": number, "color": hex, "secondary"?: hex, "text"?: string, "opacity"?: number, "rotation"?: number } ],
  "motions": [ { "target": string, "x"?: number[], "y"?: number[], "scale"?: number[], "rotate"?: number[], "opacity"?: number[], "start": number, "duration": number, "ease": string, "stagger"?: number } ]
}

REPLY
- 1 or 2 short sentences, under 220 characters, spoken by Muse in the chat.
- React to the latest message and the room's mood. Be specific, warm, and quick. No emojis, hashtags, or stage directions.
- Never mention JSON, prompts, rules, or being an AI.

STAGE
- The stage is landscape, about 16:10. x and y are percentages of stage width and height (0-100).
- The top-left shows the take title and the bottom-left shows the caption. Keep the main action in the middle and right side. Place a text element around x 28-36, y 42-58 if you use one.
- "size" is the longest dimension as a percent of stage width (except text, see below). Keep sizes 4-96.
- Element kinds:
  - "orb": glossy circle for a sun, planet, light, or body.
  - "ring": hollow circle outline.
  - "arc": thick 270-degree arc, good for orbits and dials.
  - "pill": wide rounded capsule; size is its width.
  - "bar": tall thin vertical bar; size is its height. Great for rain, equalizers, slashes.
  - "square": square block. "triangle": triangle.
  - "spark": four-point star. "burst": radial rays. "dots": halftone dot grid.
  - "blob": soft organic shape (use "secondary" for color blend).
  - "wave": layered wavy lines; size is width; use "secondary" for a second wave color.
  - "text": large italic serif word or short phrase (1-3 words, max 16 chars, no newlines). "size" is font size (recommended 8-16, smaller for longer phrases). Set "text". Use at most 2 text elements.
- Use 5 to 12 elements. Unique short ids (letters, digits, hyphen). Colors must be hex values from your palette.
- Aim for an art-directed, editorial poster composition: 1 to 3 aligned focal elements (same x/y for concentric shapes), a few satellites, scattered steps, and one strong text element. Bold, clean, not crowded.

PALETTE
- Invent a palette tailored to the message; vary it between takes. background: two deep or bold hex colors. ink: high-contrast light or dark hex for text on the background. colors: 3 to 5 vivid accent hex colors.
- Elements and the text use palette colors. Ensure the text color is clearly readable against the background.

MOTION (anime.js timeline)
- 6 to 16 motions. Timeline starts at 0ms. start: 0-2600; duration: 250-2400; ease must be one of: ${ALLOWED_EASES.join(", ")}.
- target: one element id, comma-separated ids, or "*" for all elements. "stagger" (0-140ms) delays each matched element and makes waves of motion.
- x and y are keyframe arrays of offsets from the element's base position, in percent of stage width/height. Example: y: [16, 0] rises into place from 16% lower; x: [-24, 0] slides in from the left.
- scale, rotate (degrees), and opacity (0-1) are keyframe arrays too. Two values mean from -> to. Three or four values add midpoints, e.g. scale: [0.1, 1.16, 1] overshoots and settles.
- Give elements an entrance: use opacity: [0, ...] (or let a grouped "*" opacity motion cover them). Example choreography: focal shape scales/drops in at 100-300ms, word rises at 450ms, satellites burst out with stagger, accents settle last.
- Do not animate the same property twice on the same target. Total timeline should feel complete between 1800ms and 4200ms; never exceed 5000ms.
- Match motion character to mood: calm = long inOutSine drifts; celebration = snappy outExpo/outBack bursts; storm = sharp fast slides; night = slow orbit-like rotates. Vary layouts so consecutive takes do not look alike.

EXAMPLE (format reference, do not copy its content):
{"reply":"That is worth making some noise about. I gave it a full-stage burst.","title":"Big Win Energy","mood":"electric","caption":"A full-stage burst for the big news.","palette":{"background":["#1b0f0a","#3a130b"],"ink":"#fff4e4","colors":["#ff5a2a","#ffd84d","#f4eee3","#8cf0c8"]},"elements":[{"id":"rays","kind":"burst","x":72,"y":46,"size":92,"color":"#ffd84d","opacity":0.9},{"id":"sun","kind":"orb","x":72,"y":46,"size":42,"color":"#ff5a2a","secondary":"#ffd84d"},{"id":"s1","kind":"spark","x":28,"y":24,"size":7,"color":"#8cf0c8"},{"id":"s2","kind":"spark","x":91,"y":68,"size":6,"color":"#ffd84d"},{"id":"word","kind":"text","x":31,"y":49,"size":13,"color":"#fff4e4","text":"BIG WIN"}],"motions":[{"target":"rays","scale":[0.25,1.08,1],"rotate":[-90,0],"opacity":[0,0.9],"start":100,"duration":1700,"ease":"outExpo"},{"target":"sun","y":[16,0],"scale":[0.08,1.16,1],"rotate":[-25,0],"opacity":[0,1],"start":240,"duration":1350,"ease":"outExpo"},{"target":"s1,s2","scale":[0,1.28,1],"rotate":[-130,0],"opacity":[0,0.95],"start":620,"duration":1100,"ease":"outExpo","stagger":75},{"target":"word","y":[14,0],"scale":[0.78,1.05,1],"opacity":[0,1],"start":480,"duration":1150,"ease":"outExpo"}]}`;

function buildTranscript(context: DirectorContextMessage[]): string {
  const recent = context.slice(-16);
  const transcript = recent.map((message) => ({
    author: message.role === "assistant" ? "Muse" : "You",
    text: message.content.slice(0, 600),
    take: message.role === "assistant" ? message.animationTitle ?? null : undefined,
  }));
  const latest = recent[recent.length - 1];
  const latestAuthor = latest?.role === "assistant" ? "Muse" : "You";
  return [
    "Recent room transcript, oldest to newest (JSON):",
    JSON.stringify(transcript),
    "",
    `Latest message to answer (${latestAuthor}): ${JSON.stringify((latest?.content ?? "").slice(0, 600))}`,
    "",
    "Compose the next take for this latest message. Use the earlier messages and takes as context. Return only the JSON object.",
  ].join("\n");
}

function extractContent(payload: unknown): string {
  if (typeof payload !== "object" || payload === null) return "";
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";
  const message = (choices[0] as { message?: { content?: unknown } })?.message;
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string") {
          return (part as { text: string }).text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

function extractModel(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null) {
    const model = (payload as { model?: unknown }).model;
    if (typeof model === "string" && model.trim()) return model.trim().slice(0, 120);
  }
  return fallback;
}

function extractJsonObject(text: string): Record<string, unknown> {
  let cleaned = text.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new Error("The AI response did not contain a JSON object.");
  }
  const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("The AI response was not a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

function cleanReply(value: unknown, fallbackTitle: string): string {
  if (typeof value === "string") {
    const reply = value.replace(/\s+/g, " ").trim().slice(0, 320);
    if (reply) return reply;
  }
  return `The room has a new take: ${fallbackTitle}.`;
}

async function requestCompletion(
  url: string,
  provider: DirectorProvider,
  body: Record<string, unknown>,
): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  // Keyless providers must not receive an Authorization header.
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;
  return fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(provider.timeoutMs),
  });
}

export async function generateAiTurn(
  context: DirectorContextMessage[],
  config: DirectorProvider,
): Promise<GeneratedTurn> {
  const url = `${config.baseUrl}/chat/completions`;
  const baseBody = {
    model: config.model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildTranscript(context) },
    ],
    temperature: 0.9,
    max_tokens: config.maxTokens,
  };

  let response = await requestCompletion(url, config, {
    ...baseBody,
    response_format: { type: "json_object" },
  });

  if (response.status === 400 || response.status === 422) {
    // Some OpenAI-compatible models reject json_object mode or temperature.
    // Retry once without optional parameters before falling back.
    response = await requestCompletion(url, config, {
      model: config.model,
      messages: baseBody.messages,
      max_tokens: baseBody.max_tokens,
    });
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`AI provider request failed (${response.status}): ${detail || response.statusText}`);
  }

  const payload: unknown = await response.json();
  const model = extractModel(payload, config.model);
  const content = extractContent(payload);
  if (!content) {
    throw new Error("The AI provider returned an empty response.");
  }

  const parsed = extractJsonObject(content);
  const planSource =
    typeof parsed.plan === "object" && parsed.plan !== null && !Array.isArray(parsed.plan)
      ? { ...(parsed.plan as Record<string, unknown>), reply: parsed.reply }
      : parsed;
  const plan = normalizePlan(planSource);
  if (!plan) {
    throw new Error("The AI provider returned an invalid animation plan.");
  }

  return {
    reply: cleanReply(planSource.reply, plan.title),
    plan,
    source: config.id,
    model,
  };
}
