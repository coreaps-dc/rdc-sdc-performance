BEGIN;

CREATE VIEW daily_activity.archived_users AS
SELECT DISTINCT ON (r->'values'->>12)
  r->'values'->>12 AS user_id,
  upper(trim(r->'values'->>15)) AS dc,
  r->'values'->>16 AS role
FROM daily_activity.master_imports m
CROSS JOIN LATERAL jsonb_array_elements(m.source_rows) r
WHERE nullif(trim(r->'values'->>12), '') IS NOT NULL
ORDER BY r->'values'->>12, (r->>'rowNumber')::integer DESC;

CREATE TABLE daily_activity.history_credentials (
  user_id text PRIMARY KEY,
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$')
);

CREATE TABLE daily_activity.history_sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id text NOT NULL UNIQUE REFERENCES daily_activity.history_credentials ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

COMMIT;
