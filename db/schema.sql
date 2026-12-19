-- Animated Chat persistence schema (PostgreSQL 14+)

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY,
  seq BIGSERIAL NOT NULL,
  room_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  author_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep ordering deterministic for existing databases created before `seq` existed.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS seq BIGSERIAL;

CREATE INDEX IF NOT EXISTS messages_room_seq_idx
  ON messages (room_id, seq ASC);

CREATE TABLE IF NOT EXISTS animations (
  id UUID PRIMARY KEY,
  seq BIGSERIAL NOT NULL,
  room_id TEXT NOT NULL,
  message_id UUID NOT NULL UNIQUE REFERENCES messages (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  mood TEXT NOT NULL,
  caption TEXT NOT NULL,
  source TEXT NOT NULL,
  model TEXT,
  plan JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE animations ADD COLUMN IF NOT EXISTS seq BIGSERIAL;

CREATE INDEX IF NOT EXISTS animations_room_seq_idx
  ON animations (room_id, seq ASC);
