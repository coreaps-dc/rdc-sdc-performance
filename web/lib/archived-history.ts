import type { Client } from 'pg';

type Scope = { dc: string; bu: 'HCI' | 'AHI' };
type HistoryRange = Scope & { from: string; to: string };
type Cell = string | number | null | undefined;

type Activity = {
  department?: string;
  activity?: string;
  demand?: Cell;
  uom?: string;
  need?: Cell;
};

type Summary = {
  date: string;
  dc: string;
  bu: Scope['bu'];
  shift: string;
  totalNeed?: number | null;
  totalResource?: number | null;
  activities: Activity[];
};

type History = Scope & {
  date: string;
  historyFrom: string;
  historyTo: string;
  history: Summary[];
};

const dayMillis = 86_400_000;

function businessDay(value: string): number {
  const time = Date.parse(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== value) {
    throw new Error('Rentang tanggal tidak valid.');
  }
  return time;
}

export async function readArchivedHistory(
  database: Pick<Client, 'query'>,
  approvedBatch: string,
  allowedScopes: readonly Scope[],
  range: HistoryRange,
): Promise<History> {
  const { dc, bu, from, to } = range;
  if (!allowedScopes.some(scope => scope.dc === dc && scope.bu === bu)) {
    throw new Error('Akses Histori Aktivitas ditolak.');
  }

  const days = (businessDay(to) - businessDay(from)) / dayMillis;
  if (days < 0 || days >= 366) throw new Error('Pilih rentang tanggal maksimal 366 hari.');
  if (!/^[0-9a-f]{64}$/.test(approvedBatch)) throw new Error('Arsip Histori belum tersedia.');

  const { rows } = await database.query<{ key: [string, string, Scope['bu'], string] | null; summary: string | null }>(`
    SELECT r.record_key AS key, r.payload->>'summaryJson' AS summary
    FROM daily_activity.historical_imports b
    LEFT JOIN daily_activity.historical_records r ON r.batch_digest = b.digest
      AND r.record_key->>1 = $2
      AND r.record_key->>2 = $3
      AND r.record_key->>0 BETWEEN $4 AND $5
    WHERE b.digest = $1 AND b.kind = 'summary'
    ORDER BY r.record_key->>0, r.record_key->>3
  `, [approvedBatch, dc, bu, from, to]);
  if (!rows.length) throw new Error('Arsip Histori belum tersedia.');

  const history = rows.flatMap(({ key, summary }) => {
    if (!key) return [];
    if (!summary) throw new Error('Ringkasan Histori tidak lengkap.');
    const data: Summary = JSON.parse(summary);
    return [{ ...data, date: key[0], dc, bu, shift: key[3] }];
  });

  return { dc, bu, date: to, historyFrom: from, historyTo: to, history };
}

export function historyCsv(report: History, shift = ''): string {
  const rows: Cell[][] = [
    ['Tanggal', 'DC', 'Shift', 'Departemen', 'Aktivitas', 'Demand', 'Satuan', 'Kebutuhan MPP aktivitas',
      'Kebutuhan MPP shift', 'Resource shift', 'Selisih resource - kebutuhan shift', 'Ketersediaan data'],
  ];
  const byDay = new Map<string, Summary[]>();
  for (const row of report.history) {
    if (shift && row.shift !== shift) continue;
    const day = byDay.get(row.date);
    if (day) day.push(row);
    else byDay.set(row.date, [row]);
  }
  for (let time = businessDay(report.historyFrom); time <= businessDay(report.historyTo); time += dayMillis) {
    const day = new Date(time).toISOString().slice(0, 10);
    const summaries = byDay.get(day);
    if (!summaries) {
      rows.push([day, report.dc, '', '', '', '', '', '', '', '', '', 'Belum ada data']);
      continue;
    }
    for (const summary of summaries) {
      const { totalNeed, totalResource } = summary;
      const complete = totalNeed != null && totalResource != null;
      const activities = summary.activities.length ? summary.activities : [{}];
      activities.forEach((activity, index) => {
        rows.push([day, report.dc, summary.shift, activity.department, activity.activity, activity.demand, activity.uom,
          activity.need, index ? '' : totalNeed, index ? '' : totalResource,
          index === 0 && complete ? totalResource - totalNeed : '', complete ? 'Data tercatat' : 'Belum lengkap']);
      });
    }
  }
  return '\uFEFF' + rows.map(row => row.map(value => {
    const text = value == null ? '' : String(value);
    const safe = typeof value === 'string' && /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(';')).join('\r\n');
}
