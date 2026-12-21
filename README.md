# Murmur — a chat room that moves

Murmur is a small chat room for **Studio 07**. Every message you send is read by **Muse**, an AI motion director. Muse writes a short reply and directs a live motion piece for the message using [anime.js](https://animejs.com/). Messages and generated animation plans are stored in PostgreSQL, so the room, its conversation, and its recent takes survive a reload.

![Murmur](https://img.shields.io/badge/anime.js-5.1-ff5a36) ![Next.js](https://img.shields.io/badge/Next.js-16.5-black) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14%2B-336791)

## What it does

- **Chat with a director.** Type a message or pick a starter prompt. Muse answers in the room voice and turns the mood into a stage piece.
- **Live anime.js stage.** Each take is a validated animation plan rendered with DOM and SVG actors, then played with an anime.js timeline (`createTimeline`, `stagger`, and `createDrawable` for the wave line).
- **Takes filmstrip.** Every turn becomes a take. Select any take to replay it, including earlier ones from PostgreSQL.
- **Two director modes.** By default Muse calls keyless live models: OVH `Qwen3.8-27B` first, then the Omni Hub gateway, then Kilo Auto Free. When all live providers fail, the built-in deterministic local director builds a themed plan and the UI marks the fallback.
- **Safe by construction.** Untrusted model output is clamped and filtered before it reaches the browser: allow-listed shapes and eases, capped element and motion counts, bounded numbers, normalized hex colors, and enforced ink contrast.
- **Reduced motion respected.** With `prefers-reduced-motion: reduce`, takes show their final frame and only play when you press Replay.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- anime.js 5
- PostgreSQL via `pg`
- Fontsource fonts (Instrument Serif, Manrope, JetBrains Mono), custom CSS, lucide-react icons
- Node's built-in test runner (`node:test`) with `tsx`

## Quick start

Requirements: Node 20.19+ (or 22.9+) and Docker (for the bundled local PostgreSQL container), or any PostgreSQL 14+ database.

```bash
npm install
cp .env.example .env.local
npm run setup   # starts Docker container animated-chat-postgres and applies db/schema.sql
npm run dev     # http://127.0.0.1:3040
```

`npm run setup` starts a `postgres:17-alpine` container named `animated-chat-postgres` bound to `127.0.0.1:54329` with database, user, and password all set to `animated_chat`. The port avoids clashing with other local Postgres instances. The schema is also ensured lazily by the app on first use, and the room seeds its welcome take exactly once.

### Using another PostgreSQL database

Set `DATABASE_URL` in `.env.local` to your own instance and run `npm run db:migrate`. For hosted providers that require TLS, either include `sslmode=require` in the URL or set `DATABASE_SSL=true`.

## The AI director

Muse calls live OpenAI-compatible providers by default, keyless:

1. Primary: OVH AI, model `Qwen3.8-27B`, base URL `https://oai.endpoints.kepler.ai.cloud.ovh.net/v1` (no key).
2. Secondary: Omni Hub, model `auto`, base URL `https://omni-hub-api.vercel.app/v1` (no key). Omni Hub is a community keyless gateway. It picks an available free upstream model and reports which model answered in the response.
3. Fallback: Kilo, model `kilo-auto/free`, base URL `https://api.kilo.ai/api/gateway/v1` (no key).
4. Final fallback: the built-in local director. It detects a theme in the room's recent messages (celebration, ideas, love, storms, rain, shipping, night, morning, party, calm, greetings) and composes a matching animation recipe from a seeded generator. The UI shows a small notice when it is used.

The provider config is generic and keyless-capable. Override it in `.env.local` with:

```bash
DIRECTOR_NAME=OVH AI
DIRECTOR_BASE_URL=https://oai.endpoints.kepler.ai.cloud.ovh.net/v1
DIRECTOR_MODEL=Qwen3.8-27B
DIRECTOR_API_KEY=            # optional; empty means keyless
DIRECTOR_MAX_TOKENS=2400
DIRECTOR_TIMEOUT_MS=30000
DIRECTOR_SECONDARY_NAME=Omni Hub
DIRECTOR_SECONDARY_BASE_URL=https://omni-hub-api.vercel.app/v1
DIRECTOR_SECONDARY_MODEL=auto
DIRECTOR_SECONDARY_API_KEY=   # optional; empty means keyless
DIRECTOR_SECONDARY_MAX_TOKENS=2400
DIRECTOR_SECONDARY_TIMEOUT_MS=15000
DIRECTOR_FALLBACK_NAME=Kilo
DIRECTOR_FALLBACK_BASE_URL=https://api.kilo.ai/api/gateway/v1
DIRECTOR_FALLBACK_MODEL=kilo-auto/free
DIRECTOR_FALLBACK_API_KEY=   # optional; empty means keyless
DIRECTOR_FALLBACK_MAX_TOKENS=8000
DIRECTOR_FALLBACK_TIMEOUT_MS=90000
```

Legacy Baseten settings still work: if `BASETEN_API_KEY` is set and no `DIRECTOR_BASE_URL` or `DIRECTOR_MODEL` is set, Baseten is the single live provider.

The app calls the OpenAI-compatible `POST /v1/chat/completions` endpoint and sends an `Authorization` header only when a provider has an API key. It extracts the JSON object and runs it through the same `normalizePlan` guard as local plans. If the provider rejects JSON mode (HTTP 400 or 422), the request is retried once without optional parameters. If a provider fails or returns unusable output, Muse tries the next provider. The stored animation records the provider id in `source` and the model that answered in `model` (from the response when present, otherwise the configured model). The header pill shows the provider and model that answered the latest take. Before the first live take it shows the local director, because the seeded welcome take uses it.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the dev server on `127.0.0.1:3040` |
| `npm run build` | Production build |
| `npm run start` | Serve the production build on port 3040 |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm test` | Run all tests (loads `.env.local` if present) |
| `npm run setup` | Start local Postgres container and apply the schema |
| `npm run db:start` / `db:stop` | Start or stop the local Postgres container |
| `npm run db:migrate` | Apply `db/schema.sql` to `DATABASE_URL` |

## Tests

```bash
npm test
```

The test suite covers:

- **`tests/color.test.ts`** — hex parsing, color mixing, alpha, and WCAG contrast math.
- **`tests/plan.test.ts`** — plan validation, clamping, limits, palette contrast enforcement, and timeline stats.
- **`tests/local-director.test.ts`** — theme detection, plan validity for every recipe, actor-kind coverage, determinism, title variety, quoted stage words, and long/empty input.
- **`tests/director.test.ts`** — default chain order (OVH, Omni Hub, Kilo), keyless primary and secondary requests, bearer-token providers, response model and director status reporting, fallback provider order, legacy Baseten config, retry without optional parameters on 400, and local fallback on provider errors or unusable content.
- **`tests/db.test.ts`** — schema creation, one-time room seeding, transactional turns, ordering, animation linkage, recent context, JSONB persistence, and cascade deletes.

Database tests need `DATABASE_URL` pointing to a migrated PostgreSQL database. They create a uniquely named test room and delete it afterward, so they never touch `studio-07`.

## Architecture

```
app/
  api/chat/route.ts   GET room snapshot; POST a message -> reply + animation
  globals.css         design tokens, layout, stage actors, responsive rules
  layout.tsx, page.tsx
components/
  ChatRoom.tsx        client state, send/select/replay, loading and error views
  ChatPanel.tsx       header, messages, take chips, starters, composer
  StagePanel.tsx      stage + takes filmstrip
  StageCanvas.tsx     renders plan actors and runs the anime.js timeline
  TakeStrip.tsx       take cards with active-take auto-centering
lib/
  types.ts            shared types and room constants
  plan.ts             plan normalization, limits, palette contrast
  timeline.ts         shared timeline compiler (motions, auto-fades, wave draws)
  local-director.ts   deterministic themed director
  ai-director.ts      prompt, fetch, JSON extraction for OpenAI-compatible providers
  director.ts         provider chain with local fallback notice
  director-config.ts  generic provider configuration and status
  db.ts               pg pool, schema ensure, seed, snapshot, context, createTurn
db/schema.sql         messages + animations tables and indexes
scripts/migrate.mjs   schema migration helper
```

### Request flow

1. `POST /api/chat` validates the message (1–1500 characters after trimming).
2. `getRecentContext` loads the latest messages with their take titles.
3. `generateTurn` asks the live provider chain for `{ reply, plan }`, or the local director when every live provider fails.
4. `normalizePlan` validates and clamps the plan.
5. `createTurn` inserts the user message, Muse's message, and the animation plan in one transaction.
6. The route returns the two new messages, the stored animation, the status of the provider that answered, and an optional fallback notice. On load, `GET /api/chat` returns a snapshot with the latest 120 messages, 30 animations, and the status of the latest take.

### Database schema

- **`messages`** — `id` UUID, `seq` identity for deterministic order, `room_id`, `role` (`user` | `assistant`), `author_name`, `content`, `created_at`.
- **`animations`** — `id` UUID, `seq`, `room_id`, `message_id` (unique, cascade delete), `title`, `mood`, `caption`, `source` (provider id, e.g. `ovh-ai` | `omni-hub` | `kilo`, or `local-director`), `model`, `plan` JSONB, `created_at`.

### Animation plan limits

`normalizePlan` enforces these before a plan is saved or rendered:

- Up to 14 elements and 2 text elements
- Up to 28 motions and 4 keyframes per motion
- Positions 0–100; shape sizes 2–110 (percent of stage width); text sizes 5–22
- Motion durations 150–4500 ms and starts 0–6000 ms as input, clamped so every motion finishes within 5000 ms including its stagger
- Allow-listed shape kinds and easings
- Background, ink, and accent colors normalized to hex; ink and text-actor colors are adjusted when needed to keep at least 4.5:1 contrast on every background color

`lib/timeline.ts` compiles a validated plan into the exact anime.js timeline: explicit motions, automatic 650 ms fade-ins for actors without an opacity motion, and wave line draws (1500 ms with stagger). The compiler caps the whole timeline at 5000 ms and is the single source of truth for both playback and the duration shown on the stage. The stage renders shapes as plain React elements inside a clipped canvas and reverts the timeline on unmount or plan change.

## Notes

- The app runs on port **3040**.
- `.env.local` is ignored by git. Never commit API keys.
- Next.js's generated `AGENTS.md` is ignored.
- On load, the room returns the latest 120 messages and 30 animations; all rows stay in PostgreSQL. Older takes are outside the current room view.
- `POST /api/chat` accepts only `application/json`, rejects cross-site browser requests (`Sec-Fetch-Site`), and caps request bodies at 16 KiB. The endpoint has no user auth or rate limit; add access control or rate limiting in front of it before a public deployment with a paid AI key.
- The live provider chain is covered by mocked tests. The default OVH, Omni Hub, and Kilo providers are keyless and shared, so rate limits and model routing can change. Free tiers can log prompts, so do not send sensitive data.
