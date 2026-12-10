import { pathToFileURL } from 'node:url';
import { Client } from 'pg';

export async function reconcileDemand(client, summaryDigest, journalSource) {
  const { rows: [report] } = await client.query(`
    WITH archived AS (
      SELECT r.record_key AS scope, a->>'activity' AS activity,
        a->'demand' AS demand, a->>'demand' AS amount
      FROM daily_activity.historical_records r
      JOIN daily_activity.historical_imports b ON b.digest = r.batch_digest
      CROSS JOIN LATERAL jsonb_array_elements((r.payload->>'summaryJson')::jsonb->'activities') a
      WHERE b.kind = 'summary' AND b.digest = $1
    ), archive_scopes AS (
      SELECT DISTINCT scope FROM archived
    ), rebuilt AS (
      SELECT jsonb_build_array(d.business_date, d.dc, d.bu, d.shift) AS scope,
        d.activity, d.demand, d.demand_entered
      FROM daily_activity.rebuilt_activity_demand d
      JOIN archive_scopes s ON s.scope = jsonb_build_array(d.business_date, d.dc, d.bu, d.shift)
      WHERE d.source_ref = $2
    ), compared AS (
      SELECT CASE
        WHEN a.scope IS NULL THEN 'journalOnly'
        WHEN count(*) OVER (PARTITION BY coalesce(a.scope, d.scope), coalesce(a.activity, d.activity)) > 1
          THEN 'duplicate'
        WHEN nullif(trim(a.amount), '') IS NULL THEN
          CASE WHEN coalesce(d.demand_entered, false) THEN 'presenceMismatch' ELSE 'matched' END
        WHEN jsonb_typeof(a.demand) <> 'number' THEN 'invalidArchive'
        WHEN d.scope IS NULL THEN 'missingJournal'
        WHEN NOT d.demand_entered THEN 'presenceMismatch'
        WHEN abs(a.amount::numeric - d.demand) <= 0.000001 THEN 'matched'
        ELSE 'different'
      END AS status
      FROM archived a FULL JOIN rebuilt d ON a.scope = d.scope AND a.activity = d.activity
    )
    SELECT count(*)::int AS compared,
      count(*) FILTER (WHERE status = 'matched')::int AS matched,
      count(*) FILTER (WHERE status = 'different')::int AS different,
      count(*) FILTER (WHERE status = 'presenceMismatch')::int AS "presenceMismatch",
      count(*) FILTER (WHERE status = 'duplicate')::int AS duplicate,
      count(*) FILTER (WHERE status = 'invalidArchive')::int AS "invalidArchive",
      count(*) FILTER (WHERE status = 'missingJournal')::int AS "missingJournal",
      count(*) FILTER (WHERE status = 'journalOnly')::int AS "journalOnly",
      EXISTS (SELECT 1 FROM daily_activity.demand_events WHERE source_ref = $2) AS "journalFound"
    FROM compared
  `, [summaryDigest, journalSource]);

  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [digest, source, ...extra] = process.argv.slice(2);
  if (!process.env.DATABASE_URL || !/^[0-9a-f]{64}$/.test(digest ?? '') || !source?.trim() || extra.length) {
    console.error('Isi DATABASE_URL dan berikan digest arsip Summary serta sourceRef Data Input.');
    process.exitCode = 1;
  } else {
    const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
    try {
      await client.connect();
      const report = await reconcileDemand(client, digest, source);
      console.log(JSON.stringify(report));
      if (!report.journalFound || !report.compared || report.compared !== report.matched) process.exitCode = 2;
    } catch (error) {
      console.error(`Rekonsiliasi gagal (${error.code ?? 'database'}).`);
      process.exitCode = 1;
    } finally {
      await client.end();
    }
  }
}
