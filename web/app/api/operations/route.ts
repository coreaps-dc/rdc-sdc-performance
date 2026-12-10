import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { withDatabase } from '../../../lib/database';
import { withOperations } from '../../../lib/operations-store.mjs';

const headers = { 'Cache-Control': 'no-store' };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const value = (result: unknown) => Response.json({ ok: true, value: result }, { headers });
const failure = (error: string, status: number) => Response.json({ ok: false, error }, { status, headers });

export async function POST(request: NextRequest) {
  const host = request.headers.get('host') ?? request.nextUrl.host;
  if (request.headers.get('origin') !== request.nextUrl.protocol + '//' + host) {
    return failure('Asal permintaan tidak valid.', 403);
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw) > 128_000) return failure('Permintaan terlalu besar.', 413);
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return failure('Permintaan tidak valid.', 400);
  }
  if (typeof input?.fn !== 'string' || !Array.isArray(input?.args) || input.args.length > 5) {
    return failure('Permintaan tidak valid.', 400);
  }
  const { fn, args } = input;
  const [credential, ...parameters] = args;
  if (typeof credential !== 'string' || !/^[a-f0-9]{64}$/.test(credential)) {
    if (fn === 'getBootstrap') return value({ authorized: false });
    return failure(fn === 'loginUser' ? 'Kode akses tidak valid.' : 'Sesi berakhir. Silakan login kembali.', 401);
  }
  const digest = hash(credential);

  try {
    return await withDatabase(async database => {
      if (fn === 'loginUser') {
        const token = randomBytes(32).toString('hex');
        await database.query('DELETE FROM daily_activity.operation_sessions WHERE expires_at <= now()');
        const session = await database.query(`
          INSERT INTO daily_activity.operation_sessions (token_hash, user_id, expires_at)
          SELECT $1, user_id, now() + interval '6 hours'
          FROM daily_activity.operation_credentials WHERE key_hash = $2
        `, [hash(token), digest]);
        return session.rowCount ? value({ token }) : failure('Kode akses tidak valid.', 401);
      }
      if (fn === 'logoutUser') {
        await database.query('DELETE FROM daily_activity.operation_sessions WHERE token_hash = $1', [digest]);
        return value(true);
      }

      const session = await database.query<{user_id: string}>(`
        SELECT user_id FROM daily_activity.operation_sessions WHERE token_hash = $1 AND expires_at > now()
      `, [digest]);
      const actor = session.rows[0]?.user_id;
      if (!actor) {
        return fn === 'getBootstrap' ? value({ authorized: false }) : failure('Sesi berakhir. Silakan login kembali.', 401);
      }

      try {
        return await withOperations(database, actor, (workflow: { actions: object }) => {
          if (!Object.hasOwn(workflow.actions, fn)) return failure('Aksi tidak tersedia.', 400);
          const actions = workflow.actions as Record<string, (...args: unknown[]) => unknown>;
          try {
            const result = actions[fn](credential, ...parameters);
            if (fn === 'getBootstrap' && result && typeof result === 'object' && 'user' in result && 'masters' in result) {
              const boot = result as { user: { dc: string; role: string }; masters: { users: { dc: string }[] } };
              if (boot.user.role !== 'Super User') {
                boot.masters.users = boot.masters.users.filter(user => user.dc === boot.user.dc);
              }
            }
            return value(result);
          } catch (error) {
            throw new OperationError(error instanceof Error && error.name === 'Error'
              ? error.message : 'Parameter operasional tidak valid.');
          }
        });
      } catch (error) {
        if (error instanceof OperationError) return failure(error.message, 400);
        throw error;
      }
    });
  } catch (error) {
    console.error('Operations database request failed', error instanceof Error ? error.name : 'Unknown error');
    return failure('Hasil belum terkonfirmasi. Muat ulang data sebelum mencoba lagi.', 503);
  }
}

class OperationError extends Error {}
