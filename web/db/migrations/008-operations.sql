BEGIN;
CREATE SCHEMA IF NOT EXISTS daily_activity;

CREATE TABLE IF NOT EXISTS daily_activity.operation_records (
  dataset text NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  cells jsonb NOT NULL CHECK (jsonb_typeof(cells) = 'array'),
  PRIMARY KEY (dataset, position)
);

CREATE TABLE IF NOT EXISTS daily_activity.operation_settings (
  key text PRIMARY KEY,
  value text NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_activity.operation_credentials (
  user_id text PRIMARY KEY,
  key_hash text NOT NULL UNIQUE CHECK (key_hash ~ '^[a-f0-9]{64}$')
);

CREATE TABLE IF NOT EXISTS daily_activity.operation_sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  user_id text NOT NULL REFERENCES daily_activity.operation_credentials ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS operation_session_expiry
  ON daily_activity.operation_sessions (expires_at);
COMMIT;
