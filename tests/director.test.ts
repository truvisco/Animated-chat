import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { getDirectorProviders, getDirectorStatus } from "@/lib/director-config";
import { generateTurn } from "@/lib/director";
import { normalizePlan } from "@/lib/plan";

const ENV_KEYS = [
  "DIRECTOR_NAME",
  "DIRECTOR_BASE_URL",
  "DIRECTOR_MODEL",
  "DIRECTOR_API_KEY",
  "DIRECTOR_MAX_TOKENS",
  "DIRECTOR_TIMEOUT_MS",
  "DIRECTOR_SECONDARY_NAME",
  "DIRECTOR_SECONDARY_BASE_URL",
  "DIRECTOR_SECONDARY_MODEL",
  "DIRECTOR_SECONDARY_API_KEY",
  "DIRECTOR_SECONDARY_MAX_TOKENS",
  "DIRECTOR_SECONDARY_TIMEOUT_MS",
  "DIRECTOR_FALLBACK_NAME",
  "DIRECTOR_FALLBACK_BASE_URL",
  "DIRECTOR_FALLBACK_MODEL",
  "DIRECTOR_FALLBACK_API_KEY",
  "DIRECTOR_FALLBACK_MAX_TOKENS",
  "DIRECTOR_FALLBACK_TIMEOUT_MS",
  "BASETEN_API_KEY",
  "BASETEN_MODEL",
  "BASETEN_BASE_URL",
] as const;
type EnvSnapshot = Record<(typeof ENV_KEYS)[number], string | undefined>;

function captureEnv(): EnvSnapshot {
  const snapshot = {} as EnvSnapshot;
  for (const key of ENV_KEYS) snapshot[key] = process.env[key];
  return snapshot;
}

function restoreEnv(snapshot: EnvSnapshot): void {
  for (const key of ENV_KEYS) {
    const value = snapshot[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function clearEnv(): void {
  for (const key of ENV_KEYS) delete process.env[key];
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

function completion(content: string, model?: string): MockReply {
  return { body: { ...(model ? { model } : {}), choices: [{ message: { content } }] } };
}

test("generateTurn uses the local director when every provider fails", async () => {
  const env = captureEnv();
  try {
    clearEnv();
    await withMockProvider(
      () => ({ status: 503, body: { error: "temporarily unavailable" } }),
      async (baseUrl, calls) => {
        process.env.DIRECTOR_BASE_URL = baseUrl;
        process.env.DIRECTOR_SECONDARY_BASE_URL = baseUrl;
        process.env.DIRECTOR_FALLBACK_BASE_URL = baseUrl;

        const turn = await generateTurn([{ role: "user", content: "We closed the biggest deal of the year" }]);

        assert.equal(turn.source, "local-director");
        assert.equal(turn.model, "muse-local-v1");
        assert.match(turn.notice ?? "", /local director/i);
        assert.equal(calls.length, 3);
        assert.deepEqual(normalizePlan(turn.plan), turn.plan);
      },
    );
  } finally {
    restoreEnv(env);
  }
});

test("generateTurn sends a keyless request to the primary provider and parses a fenced JSON response", async () => {
  const env = captureEnv();
  try {
    clearEnv();
    const fenced = "```json\n" + JSON.stringify(RAW_PLAN) + "\n```";
    await withMockProvider(
      () => completion(fenced),
      async (baseUrl, calls) => {
        process.env.DIRECTOR_NAME = "OVH AI";
        process.env.DIRECTOR_MODEL = "mock/keyless-a";
        process.env.DIRECTOR_BASE_URL = baseUrl;

        const turn = await generateTurn([
          { role: "assistant", content: "Welcome.", animationTitle: "Warm Welcome" },
          { role: "user", content: "Hello room" },
        ]);

        assert.equal(turn.source, "ovh-ai");
        assert.equal(turn.model, "mock/keyless-a");
        assert.equal(turn.reply, "Mock take is ready.");
        assert.equal(turn.plan.title, "Mock Signal");
        assert.equal(turn.plan.mood, "bright");
        assert.equal(turn.plan.elements.length, 2);
        assert.equal(turn.notice, undefined);

        assert.equal(calls.length, 1);
        const call = calls[0];
        assert.equal(call.url, "/v1/chat/completions");
        assert.equal(call.auth, undefined);
        assert.equal(call.body.model, "mock/keyless-a");
        assert.equal(call.body.temperature, 0.9);
        assert.deepEqual(call.body.response_format, { type: "json_object" });
        assert.equal(call.body.messages?.[0].role, "system");
        assert.match(call.body.messages?.[0].content ?? "", /anime\.js/);
        const transcript = call.body.messages?.[1].content ?? "";
        assert.match(transcript, /Warm Welcome/);
        assert.match(transcript, /Hello room/);
        assert.match(transcript, /Latest message to answer \(You\): "Hello room"/);
      },
    );
  } finally {
    restoreEnv(env);
  }
});

test("generateTurn sends a bearer token when a provider has an API key", async () => {
  const env = captureEnv();
  try {
    clearEnv();
    await withMockProvider(
      () => completion(JSON.stringify(RAW_PLAN)),
      async (baseUrl, calls) => {
        process.env.DIRECTOR_NAME = "Baseten";
        process.env.DIRECTOR_MODEL = "mock/model-a";
        process.env.DIRECTOR_BASE_URL = baseUrl;
        process.env.DIRECTOR_API_KEY = "test-key";

        const turn = await generateTurn([{ role: "user", content: "Hello" }]);

        assert.equal(turn.source, "baseten");
        assert.equal(turn.model, "mock/model-a");
        assert.equal(calls.length, 1);
        assert.equal(calls[0].auth, "Bearer test-key");
      },
    );
  } finally {
    restoreEnv(env);
  }
});

test("generateTurn retries once without optional parameters when the provider rejects them", async () => {
  const env = captureEnv();
  try {
    clearEnv();
    await withMockProvider(
      (body) =>
        body.response_format
          ? { status: 400, body: { error: "response_format is not supported by this model" } }
          : completion(JSON.stringify(RAW_PLAN)),
      async (baseUrl, calls) => {
        process.env.DIRECTOR_NAME = "Baseten";
        process.env.DIRECTOR_MODEL = "mock/model-b";
        process.env.DIRECTOR_BASE_URL = baseUrl;
        process.env.DIRECTOR_API_KEY = "test-key";
        process.env.DIRECTOR_FALLBACK_BASE_URL = baseUrl;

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

test("generateTurn uses the secondary provider between the primary and the fallback", async () => {
  const env = captureEnv();
  try {
    clearEnv();
    await withMockProvider(
      (body) =>
        body.model === "mock/primary"
          ? { status: 429, body: { error: "rate limited" } }
          : completion(JSON.stringify(RAW_PLAN), "llama3.1-8B"),
      async (baseUrl, calls) => {
        process.env.DIRECTOR_NAME = "OVH AI";
        process.env.DIRECTOR_MODEL = "mock/primary";
        process.env.DIRECTOR_BASE_URL = baseUrl;
        process.env.DIRECTOR_SECONDARY_NAME = "Omni Hub";
        process.env.DIRECTOR_SECONDARY_MODEL = "auto";
        process.env.DIRECTOR_SECONDARY_BASE_URL = baseUrl;
        process.env.DIRECTOR_FALLBACK_NAME = "Kilo";
        process.env.DIRECTOR_FALLBACK_MODEL = "mock/fallback";
        process.env.DIRECTOR_FALLBACK_BASE_URL = baseUrl;

        const turn = await generateTurn([{ role: "user", content: "Hello secondary" }]);

        assert.equal(turn.source, "omni-hub");
        assert.equal(turn.model, "llama3.1-8B");
        assert.equal(turn.plan.title, "Mock Signal");
        assert.equal(turn.notice, undefined);
        assert.equal(calls.length, 2);
        assert.equal(calls[0].body.model, "mock/primary");
        assert.equal(calls[1].body.model, "auto");
        assert.equal(calls[0].auth, undefined);
        assert.equal(calls[1].auth, undefined);
      },
    );
  } finally {
    restoreEnv(env);
  }
});

test("generateTurn uses the fallback provider when the primary and secondary fail", async () => {
  const env = captureEnv();
  try {
    clearEnv();
    await withMockProvider(
      (body) =>
        body.model === "mock/fallback"
          ? completion(JSON.stringify(RAW_PLAN))
          : { status: 429, body: { error: "rate limited" } },
      async (baseUrl, calls) => {
        process.env.DIRECTOR_NAME = "OVH AI";
        process.env.DIRECTOR_MODEL = "mock/primary";
        process.env.DIRECTOR_BASE_URL = baseUrl;
        process.env.DIRECTOR_SECONDARY_NAME = "Omni Hub";
        process.env.DIRECTOR_SECONDARY_MODEL = "mock/secondary";
        process.env.DIRECTOR_SECONDARY_BASE_URL = baseUrl;
        process.env.DIRECTOR_FALLBACK_NAME = "Kilo";
        process.env.DIRECTOR_FALLBACK_MODEL = "mock/fallback";
        process.env.DIRECTOR_FALLBACK_BASE_URL = baseUrl;

        const turn = await generateTurn([{ role: "user", content: "Hello fallback" }]);

        assert.equal(turn.source, "kilo");
        assert.equal(turn.model, "mock/fallback");
        assert.equal(turn.plan.title, "Mock Signal");
        assert.equal(turn.notice, undefined);
        assert.equal(calls.length, 3);
        assert.equal(calls[0].body.model, "mock/primary");
        assert.equal(calls[1].body.model, "mock/secondary");
        assert.equal(calls[2].body.model, "mock/fallback");
        for (const call of calls) assert.equal(call.auth, undefined);
      },
    );
  } finally {
    restoreEnv(env);
  }
});

test("generateTurn falls back when the provider returns unusable content", async () => {
  const env = captureEnv();
  try {
    clearEnv();
    await withMockProvider(
      () => completion("Sorry, I cannot produce JSON right now."),
      async (baseUrl) => {
        process.env.DIRECTOR_BASE_URL = baseUrl;
        process.env.DIRECTOR_SECONDARY_BASE_URL = baseUrl;
        process.env.DIRECTOR_FALLBACK_BASE_URL = baseUrl;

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

test("default provider chain orders OVH, Omni Hub, and Kilo", () => {
  const env = captureEnv();
  try {
    clearEnv();
    const providers = getDirectorProviders();
    assert.deepEqual(
      providers.map((provider) => provider.id),
      ["ovh-ai", "omni-hub", "kilo"],
    );
    assert.deepEqual(
      providers.map((provider) => provider.name),
      ["OVH AI", "Omni Hub", "Kilo"],
    );
    assert.deepEqual(
      providers.map((provider) => provider.baseUrl),
      [
        "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1",
        "https://omni-hub-api.vercel.app/v1",
        "https://api.kilo.ai/api/gateway/v1",
      ],
    );
    assert.deepEqual(
      providers.map((provider) => provider.model),
      ["Qwen3.8-27B", "auto", "kilo-auto/free"],
    );
    assert.ok(providers.every((provider) => provider.apiKey === null));
  } finally {
    restoreEnv(env);
  }
});

test("getDirectorStatus reports the provider that answered", () => {
  const env = captureEnv();
  try {
    clearEnv();
    assert.deepEqual(getDirectorStatus(), {
      mode: "live",
      provider: "OVH AI",
      model: "Qwen3.8-27B",
      label: "OVH AI · Qwen3.8-27B",
    });
    assert.deepEqual(getDirectorStatus("omni-hub", "llama3.1-8B"), {
      mode: "live",
      provider: "Omni Hub",
      model: "llama3.1-8B",
      label: "Omni Hub · llama3.1-8B",
    });
    assert.deepEqual(getDirectorStatus("kilo", "kilo-auto/free"), {
      mode: "live",
      provider: "Kilo",
      model: "kilo-auto/free",
      label: "Kilo · kilo-auto/free",
    });
    assert.deepEqual(getDirectorStatus("local-director", "muse-local-v1"), {
      mode: "local",
      provider: "Local",
      model: "muse-local-v1",
      label: "Local director",
    });
  } finally {
    restoreEnv(env);
  }
});

test("legacy BASETEN_API_KEY still configures a single live provider", async () => {
  const env = captureEnv();
  try {
    clearEnv();
    await withMockProvider(
      () => completion(JSON.stringify(RAW_PLAN)),
      async (baseUrl, calls) => {
        process.env.BASETEN_API_KEY = "test-key";
        process.env.BASETEN_BASE_URL = baseUrl;
        process.env.BASETEN_MODEL = "mock/baseten";

        const turn = await generateTurn([{ role: "user", content: "Hello legacy" }]);

        assert.equal(turn.source, "baseten");
        assert.equal(turn.model, "mock/baseten");
        assert.equal(calls.length, 1);
        assert.equal(calls[0].auth, "Bearer test-key");
      },
    );
  } finally {
    restoreEnv(env);
  }
});
