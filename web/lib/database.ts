import 'server-only';
import { Client } from 'pg';
import { requireDatabaseUrl } from './database-config';

export async function withDatabase<Result>(work: (database: Client) => Promise<Result>): Promise<Result> {
  // Cloudflare Workers bind database sockets to the request that opened them.
  const database = new Client({
    connectionString: requireDatabaseUrl(process.env.DATABASE_URL),
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
  });

  try {
    await database.connect();
    return await work(database);
  } finally {
    await database.end();
  }
}

export async function checkDatabase(): Promise<void> {
  await withDatabase(database => database.query('SELECT 1'));
}
