import assert from 'node:assert/strict';
import test from 'node:test';
import type { Client } from 'pg';
import { historyCsv, readArchivedHistory } from '../lib/archived-history.ts';

const digest = 'a'.repeat(64);
const scope = { dc: 'SITE CONTOH', bu: 'HCI' as const };
const range = { ...scope, from: '2024-02-29', to: '2024-03-01' };

test('rejects an unauthorized scope and invalid date bounds before querying', async () => {
  const database = { query: () => assert.fail('Unexpected query') } as Pick<Client, 'query'>;
  await assert.rejects(readArchivedHistory(database, digest, [scope], { ...range, bu: 'AHI' }), /ditolak/);
  await assert.rejects(readArchivedHistory(database, digest, [scope], { ...range, from: '2023-02-29' }), /tidak valid/);
  await assert.rejects(readArchivedHistory(database, digest, [scope], { ...range, from: '2023-01-01' }), /366/);
});

test('exports saved values, missing dates, and escaped formula labels', async () => {
  const database = {
    query: (_sql: string, params: string[]) => {
      assert.deepEqual(params, [digest, scope.dc, scope.bu, range.from, range.to]);
      return { rows: [{
        key: [range.from, scope.dc, scope.bu, '2'],
        summary: JSON.stringify({ totalNeed: 1, totalResource: 0, activities: [
          { activity: '=contoh', demand: 0 }, { activity: 'Kosong', demand: null },
        ] }),
      }] };
    },
  } as unknown as Pick<Client, 'query'>;
  const report = await readArchivedHistory(database, digest, [scope], range);
  const csv = historyCsv(report, '2');
  assert.match(csv, /"'=contoh";"0";/);
  assert.match(csv, /"Kosong";"";/);
  assert.match(csv, /"1";"0";"-1";"Data tercatat"/);
  assert.match(csv, /"2024-03-01".*"Belum ada data"/);
  assert.doesNotMatch(historyCsv(report, '1'), /=contoh/);
});
