import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createTurn, ensureSchema, getRecentContext, getRoomSnapshot } from "@/lib/db";
import { generateLocalTurn } from "@/lib/local-director";
import { normalizePlan } from "@/lib/plan";
import { MUSE_NAME } from "@/lib/types";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error(
    "DATABASE_URL is required for database tests. Run `npm run setup` and keep `.env.local` in place.",
  );
}

const needsSsl =
  process.env.DATABASE_SSL === "true" || /[?&]sslmode=require\b/i.test(connectionString);
const inspector = new pg.Pool({
  connectionString,
  max: 2,
  ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
});
const roomId = `test-room-${randomUUID()}`;

async function roomCounts(): Promise<{ messages: number; animations: number }> {
  const { rows } = await inspector.query<{ messages: number; animations: number }>(
    `SELECT
       (SELECT COUNT(*)::int FROM messages WHERE room_id = $1) AS messages,
       (SELECT COUNT(*)::int FROM animations WHERE room_id = $1) AS animations`,
    [roomId],
  );
  return rows[0];
}

after(async () => {
  await inspector.query("DELETE FROM messages WHERE room_id = $1", [roomId]).catch(() => undefined);
  await inspector.end();
});

test("ensureSchema and getRoomSnapshot seed an empty room exactly once", async () => {
  await ensureSchema();

  const first = await getRoomSnapshot(roomId);
  assert.equal(first.room.id, roomId);
  assert.equal(first.room.name, "Studio 07");
  assert.equal(first.messages.length, 1);
  assert.equal(first.messages[0].role, "assistant");
  assert.equal(first.messages[0].authorName, MUSE_NAME);
  assert.match(first.messages[0].content, /Welcome to Studio 07/);
  assert.ok(["live", "local"].includes(first.director.mode));
  assert.ok(first.director.label.length > 0);

  assert.equal(first.animations.length, 1);
  const animation = first.animations[0];
  assert.equal(first.messages[0].animationId, animation.id);
  assert.equal(first.messages[0].animationTitle, animation.title);
  assert.equal(animation.messageId, first.messages[0].id);
  assert.equal(animation.source, "local-director");
  assert.equal(animation.model, "muse-local-v1");
  assert.deepEqual(normalizePlan(animation.plan), animation.plan);

  const second = await getRoomSnapshot(roomId);
  assert.equal(second.messages.length, 1);
  assert.equal(second.animations.length, 1);
  assert.deepEqual(await roomCounts(), { messages: 1, animations: 1 });
});

test("createTurn persists turns in order, links animations, and builds recent context", async () => {
  const prompts = ["We closed the biggest deal of the year", "Rainy afternoon, feeling quiet"];
  const turns = prompts.map((prompt) => generateLocalTurn([{ role: "user", content: prompt }]));

  const created = [];
  for (let index = 0; index < prompts.length; index++) {
    const turn = turns[index];
    created.push(
      await createTurn({
        roomId,
        userContent: prompts[index],
        assistantContent: turn.reply,
        plan: turn.plan,
        source: turn.source,
        model: turn.model,
      }),
    );
  }

  assert.ok(new Date(created[0].userMessage.createdAt).getTime() <= new Date(created[1].userMessage.createdAt).getTime());
  assert.equal(created[0].userMessage.animationId, null);
  assert.equal(created[0].assistantMessage.animationId, created[0].animation.id);
  assert.equal(created[0].assistantMessage.animationTitle, turns[0].plan.title);
  assert.equal(created[0].animation.source, "local-director");
  assert.equal(created[0].animation.model, "muse-local-v1");
  assert.deepEqual(created[0].animation.plan, normalizePlan(turns[0].plan));

  const snapshot = await getRoomSnapshot(roomId);
  assert.equal(snapshot.messages.length, 5);
  assert.deepEqual(
    snapshot.messages.map((message) => message.role),
    ["assistant", "user", "assistant", "user", "assistant"],
  );
  assert.equal(snapshot.messages[1].content, prompts[0]);
  assert.equal(snapshot.messages[2].content, turns[0].reply);
  assert.equal(snapshot.messages[2].animationId, created[0].animation.id);
  assert.equal(snapshot.messages[3].content, prompts[1]);
  assert.equal(snapshot.messages[4].animationId, created[1].animation.id);
  assert.equal(snapshot.messages[4].animationTitle, turns[1].plan.title);

  assert.equal(snapshot.animations.length, 3);
  assert.deepEqual(
    snapshot.animations.slice(1).map((animation) => animation.id),
    created.map((item) => item.animation.id),
  );
  assert.deepEqual(snapshot.animations[2].plan, normalizePlan(turns[1].plan));
  assert.deepEqual(await roomCounts(), { messages: 5, animations: 3 });

  const stored = await inspector.query<{ plan: unknown }>(
    "SELECT plan FROM animations WHERE id = $1",
    [created[0].animation.id],
  );
  assert.deepEqual(stored.rows[0].plan, normalizePlan(turns[0].plan));

  const recentThree = await getRecentContext(roomId, 3);
  assert.equal(recentThree.length, 3);
  assert.equal(recentThree[0].role, "assistant");
  assert.equal(recentThree[0].content, turns[0].reply);
  assert.equal(recentThree[0].animationTitle, turns[0].plan.title);
  assert.equal(recentThree[1].role, "user");
  assert.equal(recentThree[1].content, prompts[1]);
  assert.equal(recentThree[1].animationTitle, null);
  assert.equal(recentThree[2].role, "assistant");
  assert.equal(recentThree[2].content, turns[1].reply);
  assert.equal(recentThree[2].animationTitle, turns[1].plan.title);

  const allRecent = await getRecentContext(roomId, 20);
  assert.equal(allRecent.length, 5);
  assert.match(allRecent[0].content, /Welcome to Studio 07/);
  assert.equal(allRecent[0].role, "assistant");
});

test("deleting room messages also removes their stored animations", async () => {
  await inspector.query("DELETE FROM messages WHERE room_id = $1", [roomId]);
  assert.deepEqual(await roomCounts(), { messages: 0, animations: 0 });
});
