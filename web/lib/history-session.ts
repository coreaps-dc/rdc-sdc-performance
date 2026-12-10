import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Client } from 'pg';

export const historyCookie = 'daily_activity_history';
export const historySessionSeconds = 6 * 60 * 60;
const tokenPattern = /^[a-f0-9]{64}$/;
const emptyHash = '0'.repeat(64);
const ahiSites = new Set(['KENDARI', 'MAKASSAR', 'MANADO', 'PALU', 'SORONG']);
type Database = Pick<Client, 'query'>;

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function startHistorySession(db: Database, userId: string, key: string): Promise<string | null> {
  if (!userId.trim() || userId.length > 128 || !tokenPattern.test(key)) return null;
  const id = userId.trim();
  const { rows: [credential] } = await db.query<{ key_hash: string }>(`
    SELECT c.key_hash FROM daily_activity.history_credentials c
    JOIN daily_activity.archived_users u USING (user_id)
    WHERE c.user_id = $1
  `, [id]);
  const suppliedHash = hash(key);
  const matches = timingSafeEqual(Buffer.from(suppliedHash, 'hex'), Buffer.from(credential?.key_hash ?? emptyHash, 'hex'));
  if (!matches || !credential) return null;

  const token = randomBytes(32).toString('hex');
  const result = await db.query(`
    INSERT INTO daily_activity.history_sessions (user_id, token_hash, expires_at)
    SELECT user_id, $2, now() + $3::integer * interval '1 second'
    FROM daily_activity.history_credentials WHERE user_id = $1 AND key_hash = $4 FOR UPDATE
    ON CONFLICT (user_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at
  `, [id, hash(token), historySessionSeconds, suppliedHash]);
  return result.rowCount ? token : null;
}

export async function historySessionScopes(db: Database, token: string) {
  if (!tokenPattern.test(token)) return null;
  const { rows } = await db.query<{ dc: string }>(`
    SELECT site.code AS dc FROM daily_activity.history_sessions s
    JOIN daily_activity.archived_users u USING (user_id)
    JOIN daily_activity.master_sites site ON (site.code = u.dc OR u.role = 'Super User')
    WHERE s.token_hash = $1 AND s.expires_at > now() AND nullif(trim(u.role), '') IS NOT NULL
    ORDER BY site.code
  `, [hash(token)]);
  if (!rows.length) return null;
  return rows.flatMap(({ dc }) => ahiSites.has(dc)
    ? [{ dc, bu: 'HCI' as const }, { dc, bu: 'AHI' as const }]
    : [{ dc, bu: 'HCI' as const }]);
}

export async function endHistorySession(db: Database, token: string): Promise<void> {
  if (tokenPattern.test(token)) {
    await db.query('DELETE FROM daily_activity.history_sessions WHERE token_hash = $1', [hash(token)]);
  }
}
