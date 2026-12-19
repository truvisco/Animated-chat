import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "@/app/api/chat/route";

function postRequest(body: string, headers: Record<string, string> = { "content-type": "application/json" }) {
  return new Request("http://127.0.0.1:3040/api/chat", {
    method: "POST",
    headers,
    body,
  });
}

test("POST /api/chat rejects non-JSON content types before any work", async () => {
  const response = await POST(postRequest('{"message":"hello"}', { "content-type": "text/plain" }));
  assert.equal(response.status, 415);
  const payload = (await response.json()) as { error?: string };
  assert.match(payload.error ?? "", /JSON/i);

  const formResponse = await POST(postRequest("message=hello", { "content-type": "application/x-www-form-urlencoded" }));
  assert.equal(formResponse.status, 415);
});

test("POST /api/chat rejects cross-site browser requests", async () => {
  const response = await POST(
    postRequest('{"message":"hello"}', { "content-type": "application/json", "sec-fetch-site": "cross-site" }),
  );
  assert.equal(response.status, 403);
  const payload = (await response.json()) as { error?: string };
  assert.match(payload.error ?? "", /Cross-site/i);
});

test("POST /api/chat rejects oversized bodies", async () => {
  const response = await POST(postRequest(JSON.stringify({ message: "x".repeat(20_000) })));
  assert.equal(response.status, 413);

  const declared = await POST(
    postRequest('{"message":"hello"}', { "content-type": "application/json", "content-length": "99999" }),
  );
  assert.equal(declared.status, 413);
});

test("POST /api/chat validates malformed, empty, and long messages", async () => {
  const malformed = await POST(postRequest("{not json"));
  assert.equal(malformed.status, 400);

  const missing = await POST(postRequest("{}"));
  assert.equal(missing.status, 400);

  const whitespace = await POST(postRequest('{"message":"   \\n  "}'));
  assert.equal(whitespace.status, 400);

  const tooLong = await POST(postRequest(JSON.stringify({ message: "a".repeat(1501) })));
  assert.equal(tooLong.status, 400);
  const payload = (await tooLong.json()) as { error?: string };
  assert.match(payload.error ?? "", /1500/);

  const notString = await POST(postRequest('{"message":42}'));
  assert.equal(notString.status, 400);
});
