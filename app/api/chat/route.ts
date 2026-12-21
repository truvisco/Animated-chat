import { NextResponse } from "next/server";
import { createTurn, ensureSchema, getRecentContext, getRoomSnapshot } from "@/lib/db";
import { getDirectorStatus } from "@/lib/director-config";
import { generateTurn } from "@/lib/director";
import { ROOM_ID, type ChatPostResponse, type DirectorContextMessage } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_MESSAGE_LENGTH = 1500;
const MAX_BODY_BYTES = 16_384;

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function logError(scope: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[api/chat] ${scope}: ${message}`);
}

export async function GET() {
  try {
    await ensureSchema();
    const snapshot = await getRoomSnapshot(ROOM_ID);
    return NextResponse.json(snapshot);
  } catch (error) {
    logError("GET failed", error);
    return NextResponse.json(
      { error: "The room could not load. Check the PostgreSQL connection and try again." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  // Browser cross-site requests are rejected before any model or database work.
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return jsonError("Cross-site requests are not allowed.", 403);
  }

  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return jsonError("Send the message as JSON.", 415);
  }

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return jsonError("That message is too large.", 413);
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return jsonError("Send a JSON body with a message.", 400);
  }
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonError("That message is too large.", 413);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonError("Send a JSON body with a message.", 400);
  }

  const rawMessage =
    typeof payload === "object" && payload !== null && "message" in payload
      ? (payload as { message?: unknown }).message
      : undefined;

  if (typeof rawMessage !== "string" || rawMessage.trim().length === 0) {
    return NextResponse.json({ error: "Write a message first." }, { status: 400 });
  }

  const message = rawMessage.trim();
  if (message.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json(
      { error: `Messages are limited to ${MAX_MESSAGE_LENGTH} characters.` },
      { status: 400 },
    );
  }

  try {
    await ensureSchema();

    const existing = await getRecentContext(ROOM_ID, 16);
    const context: DirectorContextMessage[] = [
      ...existing,
      { role: "user", content: message, animationTitle: null },
    ];

    const turn = await generateTurn(context);

    const created = await createTurn({
      roomId: ROOM_ID,
      userContent: message,
      assistantContent: turn.reply,
      plan: turn.plan,
      source: turn.source,
      model: turn.model,
    });

    const response: ChatPostResponse = {
      ...created,
      director: getDirectorStatus(turn.source, turn.model),
      ...(turn.notice ? { notice: turn.notice } : {}),
    };

    return NextResponse.json(response, { status: 201 });
  } catch (error) {
    logError("POST failed", error);
    return NextResponse.json(
      { error: "The room could not finish that take. Please try again." },
      { status: 500 },
    );
  }
}
