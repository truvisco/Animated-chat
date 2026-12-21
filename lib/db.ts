import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import { getDirectorStatus } from "@/lib/director-config";
import { generateLocalTurn } from "@/lib/local-director";
import { normalizePlan } from "@/lib/plan";
import {
  MUSE_NAME,
  ROOM_ID,
  ROOM_NAME,
  USER_NAME,
  type AnimationPlan,
  type ChatMessage,
  type ChatSnapshot,
  type DirectorContextMessage,
  type StoredAnimation,
} from "@/lib/types";

const WELCOME_MESSAGE =
  "Welcome to Studio 07. Tell me what is happening in the room, and I will turn it into motion.";

declare global {
  // eslint-disable-next-line no-var
  var __animatedChatPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __animatedChatSchema: Promise<void> | undefined;
}

type MessageRow = {
  id: string;
  role: string;
  author_name: string;
  content: string;
  created_at: Date | string;
  animation_id: string | null;
  animation_title: string | null;
};

type AnimationRow = {
  id: string;
  message_id: string;
  title: string;
  mood: string;
  caption: string;
  source: string;
  model: string | null;
  plan: unknown;
  created_at: Date | string;
};

function getPool(): Pool {
  if (globalThis.__animatedChatPool) return globalThis.__animatedChatPool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local and run `npm run setup`.");
  }

  const needsSsl = process.env.DATABASE_SSL === "true" || /[?&]sslmode=require\b/i.test(connectionString);

  globalThis.__animatedChatPool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 6_000,
    allowExitOnIdle: true,
    ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  return globalThis.__animatedChatPool;
}

async function loadSchema(): Promise<void> {
  const schemaPath = join(process.cwd(), "db", "schema.sql");
  const schema = readFileSync(schemaPath, "utf8");
  await getPool().query(schema);
}

export function ensureSchema(): Promise<void> {
  if (!globalThis.__animatedChatSchema) {
    globalThis.__animatedChatSchema = loadSchema().catch((error: unknown) => {
      globalThis.__animatedChatSchema = undefined;
      throw error;
    });
  }
  return globalThis.__animatedChatSchema;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapMessageRow(row: MessageRow, validAnimationIds?: Set<string>): ChatMessage {
  const hasAnimation = Boolean(row.animation_id && (!validAnimationIds || validAnimationIds.has(row.animation_id)));
  return {
    id: row.id,
    role: row.role === "assistant" ? "assistant" : "user",
    authorName: row.author_name,
    content: row.content,
    createdAt: iso(row.created_at),
    animationId: hasAnimation ? row.animation_id : null,
    animationTitle: hasAnimation ? row.animation_title : null,
  };
}

function mapAnimationRow(row: AnimationRow): StoredAnimation | null {
  const plan = normalizePlan(row.plan);
  if (!plan) return null;
  return {
    id: row.id,
    messageId: row.message_id,
    title: row.title,
    mood: row.mood,
    caption: row.caption,
    source: row.source,
    model: row.model,
    plan,
    createdAt: iso(row.created_at),
  };
}

async function seedRoomIfEmpty(roomId: string): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`animated-chat:seed:${roomId}`]);
    const existing = await client.query("SELECT 1 FROM messages WHERE room_id = $1 LIMIT 1", [roomId]);
    if (existing.rows.length > 0) {
      await client.query("COMMIT");
      return;
    }

    const local = generateLocalTurn([
      { role: "user", content: "hello welcome, first light in studio 07" },
    ]);
    const messageId = randomUUID();
    const animationId = randomUUID();
    const createdAt = new Date();

    await client.query(
      `INSERT INTO messages (id, room_id, role, author_name, content, created_at)
       VALUES ($1, $2, 'assistant', $3, $4, $5)`,
      [messageId, roomId, MUSE_NAME, WELCOME_MESSAGE, createdAt],
    );
    await client.query(
      `INSERT INTO animations (id, room_id, message_id, title, mood, caption, source, model, plan, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)`,
      [
        animationId,
        roomId,
        messageId,
        local.plan.title,
        local.plan.mood,
        local.plan.caption,
        local.source,
        local.model,
        JSON.stringify(local.plan),
        createdAt,
      ],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function getRoomSnapshot(roomId: string = ROOM_ID): Promise<ChatSnapshot> {
  await seedRoomIfEmpty(roomId);

  const pool = getPool();
  const [messageResult, animationResult] = await Promise.all([
    pool.query<MessageRow>(
      `SELECT * FROM (
         SELECT m.seq, m.id, m.role, m.author_name, m.content, m.created_at,
                a.id AS animation_id, a.title AS animation_title
         FROM messages m
         LEFT JOIN animations a ON a.message_id = m.id
         WHERE m.room_id = $1
         ORDER BY m.seq DESC
         LIMIT 120
       ) recent
       ORDER BY seq ASC`,
      [roomId],
    ),
    pool.query<AnimationRow>(
      `SELECT * FROM (
         SELECT seq, id, message_id, title, mood, caption, source, model, plan, created_at
         FROM animations
         WHERE room_id = $1
         ORDER BY seq DESC
         LIMIT 30
       ) recent
       ORDER BY seq ASC`,
      [roomId],
    ),
  ]);

  const animations = animationResult.rows
    .map(mapAnimationRow)
    .filter((animation): animation is StoredAnimation => animation !== null);
  const validAnimationIds = new Set(animations.map((animation) => animation.id));
  const messages = messageResult.rows.map((row) => mapMessageRow(row, validAnimationIds));

  const latestAnimation = animations[animations.length - 1];

  return {
    room: { id: roomId, name: ROOM_NAME },
    messages,
    animations,
    director: getDirectorStatus(latestAnimation?.source, latestAnimation?.model),
  };
}

export async function getRecentContext(
  roomId: string = ROOM_ID,
  limit = 16,
): Promise<DirectorContextMessage[]> {
  const result = await getPool().query<{
    role: string;
    content: string;
    animation_title: string | null;
    created_at: Date | string;
    id: string;
  }>(
    `SELECT * FROM (
       SELECT m.seq, m.role, m.content, a.title AS animation_title
       FROM messages m
       LEFT JOIN animations a ON a.message_id = m.id
       WHERE m.room_id = $1
       ORDER BY m.seq DESC
       LIMIT $2
     ) recent
     ORDER BY seq ASC`,
    [roomId, limit],
  );

  return result.rows.map((row) => ({
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    animationTitle: row.animation_title,
  }));
}

export type CreateTurnInput = {
  roomId?: string;
  userContent: string;
  assistantContent: string;
  plan: AnimationPlan;
  source: string;
  model: string | null;
};

export async function createTurn(input: CreateTurnInput): Promise<{
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  animation: StoredAnimation;
}> {
  const roomId = input.roomId ?? ROOM_ID;
  const client = await getPool().connect();

  const userId = randomUUID();
  const assistantId = randomUUID();
  const animationId = randomUUID();
  const now = Date.now();
  const userTime = new Date(now);
  const assistantTime = new Date(now + 1);
  const animationTime = new Date(now + 2);

  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO messages (id, room_id, role, author_name, content, created_at)
       VALUES ($1, $2, 'user', $3, $4, $5)`,
      [userId, roomId, USER_NAME, input.userContent, userTime],
    );
    await client.query(
      `INSERT INTO messages (id, room_id, role, author_name, content, created_at)
       VALUES ($1, $2, 'assistant', $3, $4, $5)`,
      [assistantId, roomId, MUSE_NAME, input.assistantContent, assistantTime],
    );
    await client.query(
      `INSERT INTO animations (id, room_id, message_id, title, mood, caption, source, model, plan, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)`,
      [
        animationId,
        roomId,
        assistantId,
        input.plan.title,
        input.plan.mood,
        input.plan.caption,
        input.source,
        input.model,
        JSON.stringify(input.plan),
        animationTime,
      ],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  return {
    userMessage: {
      id: userId,
      role: "user",
      authorName: USER_NAME,
      content: input.userContent,
      createdAt: userTime.toISOString(),
      animationId: null,
      animationTitle: null,
    },
    assistantMessage: {
      id: assistantId,
      role: "assistant",
      authorName: MUSE_NAME,
      content: input.assistantContent,
      createdAt: assistantTime.toISOString(),
      animationId,
      animationTitle: input.plan.title,
    },
    animation: {
      id: animationId,
      messageId: assistantId,
      title: input.plan.title,
      mood: input.plan.mood,
      caption: input.plan.caption,
      source: input.source,
      model: input.model,
      plan: input.plan,
      createdAt: animationTime.toISOString(),
    },
  };
}
