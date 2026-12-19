import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { generateTurn } from "@/lib/director";
import { normalizePlan } from "@/lib/plan";

const ENV_KEYS = ["BASETEN_API_KEY", "BASETEN_MODEL", "BASETEN_BASE_URL"] as const;
type EnvSnapshot = Record<(typeof ENV_KEYS)[number], string | undefined>;

function captureEnv(): EnvSnapshot {
  return {
    BASETEN_API_KEY: process.env.BASETEN_API_KEY,
    BASETEN_MODEL: process.env.BASETEN_MODEL,
    BASETEN_BASE_URL: process.env.BASETEN_BASE_URL,
  };
}

function restoreEnv(snapshot: EnvSnapshot): void {
  for (const key of ENV_KEYS) {
    const value = snapshot[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

type ChatRequestBody = {
  model?: string;
  messages?: Array<{ role: string; content: string }>;
  temperature?: number;
  max_tokens?: number;
  response_format?: { type?: string };
};

type RecordedCall = { url: string; auth: string | undefined; body: ChatRequestBody };
type MockReply = { status?: number; body: unknown };

async function withMockProvider(
  handler: (body: ChatRequestBody, callIndex: number) => MockReply,
  run: (baseUrl: string, calls: RecordedCall[]) => Promise<void>,
): Promise<void> {
  const calls: RecordedCall[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = "";
    request.on("data", (chunk: Buffer | string) => {
      raw += chunk.toString();
    });
    request.on("end", () => {
      let body: ChatRequestBody = {};
      try {
        body = JSON.parse(raw) as ChatRequestBody;
      } catch {
        body = {};
      }
      calls.push({ url: request.url ?? "", auth: request.headers.authorization, body });
      const reply = handler(body, calls.length - 1);
      response.writeHead(reply.status ?? 200, { "content-type": "application/json" });
      response.end(JSON.stringify(reply.body));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  try {
    await run(`http://127.0.0.1:${port}/v1`, calls);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

const RAW_PLAN = {
  reply: "Mock take is ready.",
  title: "Mock Signal",
  mood: "Bright",
  caption: "A mock plan for tests.",
  palette: {
    background: ["#101010", "#222222"],
    ink: "#ffffff",
    colors: ["#ff5533", "#ffdd55", "#55eebb"],
  },
  elements: [
    { id: "orb", kind: "orb", x: 70, y: 50, size: 36, color: "#ff5533" },
    { id: "word", kind: "text", x: 30, y: 48, size: 13, color: "#ffffff", text: "MOCK" },
  ],
  motions: [
    { target: "orb", scale: [0, 1], opacity: [0, 1], start: 0, duration: 900, ease: "outExpo" },
    { target: "word", y: [10, 0], opacity: [0, 1], start: 200, duration: 800, ease: "outExpo" },
  ],
};

function completion(content: string): MockReply {
  return { body: { choices: [{ message: { content } }] } };
}

test("generateTurn uses the local director when no API key is configured", async () => {
  const env = captureEnv();
  try {
    delete process.env.BASETEN_API_KEY;
    const turn = await generateTurn([
      { role: "user", content: "We closed the biggest deal of the year" },
    ]);
    assert.equal(turn.source, "local-director");
    assert.equal(turn.model, "muse-local-v1");
    assert.equal(turn.notice, undefined);
    assert.deepEqual(normalizePlan(turn.plan), turn.plan);
  } finally {
    restoreEnv(env);
  }
});

test("generateTurn calls Baseten with room context and parses a fenced JSON response", async () => {
  const env = captureEnv();
  try {
    const fenced = "```json\n" + JSON.stringify(RAW_PLAN) + "\n```";
    await withMockProvider(
      () => completion(fenced),
      async (baseUrl, calls) => {
        process.env.BASETEN_API_KEY = "test-key";
        process.env.BASETEN_MODEL = "mock/model-a";
        process.env.BASETEN_BASE_URL = baseUrl;

        const turn = await generateTurn([
          { role: "assistant", content: "Welcome.", animationTitle: "Warm Welcome" },
          { role: "user", content: "Hello room" },
        ]);

        assert.equal(turn.source, "baseten");
        assert.equal(turn.model, "mock/model-a");
        assert.equal(turn.reply, "Mock take is ready.");
        assert.equal(turn.plan.title, "Mock Signal");
        assert.equal(turn.plan.mood, "bright");
        assert.equal(turn.plan.elements.length, 2);
        assert.equal(turn.notice, undefined);

        assert.equal(calls.length, 1);
        const call = calls[0];
        assert.equal(call.url, "/v1/chat/completions");
        assert.equal(call.auth, "Bearer test-key");
        assert.equal(call.body.model, "mock/model-a");
        assert.equal(call.body.temperature, 0.9);
        assert.deepEqual(call.body.response_format, { type: "json_object" });
        assert.equal(call.body.messages?.[0].role, "system");
        assert.match(call.body.messages?.[0].content ?? "", /anime\.js/);
        const transcript = call.body.messages?.[1].content ?? "";
        assert.match(transcript, /Warm Welcome/);
        assert.match(transcript, /Hello room/);
      },
    );
  } finally {
    restoreEnv(env);
  }
});

test("generateTurn retries once without optional parameters when the provider rejects them", async () => {
  const env = captureEnv();
  try {
    await withMockProvider(
      (body) =>
        body.response_format
          ? { status: 400, body: { error: "response_format is not supported by this model" } }
          : completion(JSON.stringify(RAW_PLAN)),
      async (baseUrl, calls) => {
        process.env.BASETEN_API_KEY = "test-key";
        process.env.BASETEN_MODEL = "mock/model-b";
        process.env.BASETEN_BASE_URL = baseUrl;

        const turn = await generateTurn([{ role: "user", content: "Hello" }]);

        assert.equal(turn.source, "baseten");
        assert.equal(turn.plan.title, "Mock Signal");
        assert.equal(calls.length, 2);
        assert.ok(calls[0].body.response_format);
        assert.equal(calls[1].body.response_format, undefined);
        assert.equal(calls[1].body.temperature, undefined);
        assert.equal(calls[1].body.model, "mock/model-b");
        assert.equal(calls[1].body.messages?.length, 2);
      },
    );
  } finally {
    restoreEnv(env);
  }
});

test("generateTurn falls back to the local director when the provider fails", async () => {
  const env = captureEnv();
  try {
    await withMockProvider(
      () => ({ status: 503, body: { error: "temporarily unavailable" } }),
      async (baseUrl, calls) => {
        process.env.BASETEN_API_KEY = "test-key";
        process.env.BASETEN_BASE_URL = baseUrl;

        const turn = await generateTurn([
          { role: "user", content: "We closed the biggest deal of the year" },
        ]);

        assert.equal(turn.source, "local-director");
        assert.equal(turn.model, "muse-local-v1");
        assert.match(turn.notice ?? "", /local director/i);
        assert.equal(calls.length, 1);
        assert.ok(
          ["Big Win Energy", "Electric Yes", "Full Bloom", "Sparks Up"].includes(turn.plan.title),
        );
        assert.deepEqual(normalizePlan(turn.plan), turn.plan);
      },
    );
  } finally {
    restoreEnv(env);
  }
});

test("generateTurn falls back when the provider returns unusable content", async () => {
  const env = captureEnv();
  try {
    await withMockProvider(
      () => completion("Sorry, I cannot produce JSON right now."),
      async (baseUrl) => {
        process.env.BASETEN_API_KEY = "test-key";
        process.env.BASETEN_BASE_URL = baseUrl;

        const turn = await generateTurn([{ role: "user", content: "Brainstorming a new product idea" }]);

        assert.equal(turn.source, "local-director");
        assert.match(turn.notice ?? "", /local director/i);
        assert.ok(
          ["What If Machine", "Spark Theory", "Lightbulb Hour", "First Draft"].includes(turn.plan.title),
        );
      },
    );
  } finally {
    restoreEnv(env);
  }
});
