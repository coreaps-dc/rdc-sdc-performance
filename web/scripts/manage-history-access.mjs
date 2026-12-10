import { createHash } from 'node:crypto';
import { Client } from 'pg';

const [mode, id, ...extra] = process.argv.slice(2);
const key = process.env.HISTORY_ACCESS_KEY;
if (!['grant', 'revoke'].includes(mode) || !id?.trim() || id.length > 128 || extra.length ||
  !process.env.DATABASE_URL || (mode === 'grant' && !/^[a-f0-9]{64}$/.test(key ?? ''))) {
  console.error('Gunakan grant atau revoke diikuti ID User. Isi DATABASE_URL dan, untuk grant, HISTORY_ACCESS_KEY (64 karakter hex acak).');
  process.exitCode = 1;
} else {
  const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    if (mode === 'grant') {
      await client.query('BEGIN');
      const result = await client.query(`
        INSERT INTO daily_activity.history_credentials (user_id, key_hash)
        SELECT user_id, $2 FROM daily_activity.archived_users WHERE user_id = $1
        ON CONFLICT (user_id) DO UPDATE SET key_hash = excluded.key_hash
      `, [id.trim(), createHash('sha256').update(key).digest('hex')]);
      if (!result.rowCount) throw new Error('unknown_user');
      await client.query('DELETE FROM daily_activity.history_sessions WHERE user_id = $1', [id.trim()]);
      await client.query('COMMIT');
    } else {
      await client.query('DELETE FROM daily_activity.history_credentials WHERE user_id = $1', [id.trim()]);
    }
    console.log(mode === 'grant' ? 'Akses Histori diberikan.' : 'Akses Histori dicabut.');
  } catch (error) {
    console.error(error.message === 'unknown_user' ? 'ID User tidak ditemukan pada arsip Master.' : 'Pengaturan akses gagal.');
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}
