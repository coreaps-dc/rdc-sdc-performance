import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { withOperations } from '../lib/operations-store.mjs';

const [source] = process.argv.slice(2);
if (!source || !process.env.DATABASE_URL) throw new Error('Berikan file konfigurasi dan DATABASE_URL.');
const config = JSON.parse(await readFile(source, 'utf8'));
const users = config.users ?? [];
if (!users.some(user => user.role === 'Super User') || users.some(user =>
  typeof user.id !== 'string' || !user.id.trim() || !user.name || !/^[a-f0-9]{64}$/.test(user.keyHash)
)) {
  throw new Error('Konfigurasi harus berisi user, minimal satu Super User, dan hash kode akses SHA-256.');
}
const approver = users.find(user => user.role === 'Super User');
const database = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
await database.connect();
try {
  await database.query(await readFile(new URL('../db/migrations/008-operations.sql', import.meta.url), 'utf8'));
  await withOperations(database, approver.id, async (workflow, storage) => {
    const existing = await database.query("SELECT 1 FROM daily_activity.operation_records WHERE dataset = 'Master' LIMIT 1");
    if (!existing.rowCount) {
      workflow.setupApp();
      workflow.migrateMppModel_();
      storage.seedApprover(approver);
      if (config.demo === true) await database.query(
        "INSERT INTO daily_activity.operation_settings (key, value) VALUES ('OPERATIONS_DEMO', 'true')",
      );
    }
    for (const { keyHash, ...user } of users) {
      workflow.saveUser('provision', user);
      const current = await database.query('SELECT key_hash FROM daily_activity.operation_credentials WHERE user_id = $1', [user.id]);
      if (current.rowCount && current.rows[0].key_hash !== keyHash) {
        await database.query('DELETE FROM daily_activity.operation_sessions WHERE user_id = $1', [user.id]);
      }
      await database.query(`
        INSERT INTO daily_activity.operation_credentials (user_id, key_hash) VALUES ($1, $2)
        ON CONFLICT (user_id) DO UPDATE SET key_hash = excluded.key_hash
      `, [user.id, keyHash]);
      if (user.role === 'Admin' && config.hours?.[user.dc] !== undefined) {
        storage.setHours(user.dc, config.hours[user.dc]);
      }
    }
    for (const kind of ['inbound', 'outbound']) {
      const rows = config[kind];
      if (rows === undefined) continue;
      if (!Array.isArray(rows) || !rows.length || rows.some(row => !Array.isArray(row) || row.length !== rows[0].length)) {
        throw new Error('Baris sumber Plan tidak valid: ' + kind);
      }
      storage.replacePlanSource(kind, rows);
      if (kind === 'inbound') workflow.syncPlanInboundSnapshot_(false);
      else workflow.syncPlanOutboundSnapshot_(false);
    }
  });
  console.log('Master, akses dan sumber Plan operasional siap.');
} finally {
  await database.end();
}
