import type { NextRequest } from 'next/server';
import { historyCsv, readArchivedHistory } from '../../../lib/archived-history';
import { withDatabase } from '../../../lib/database';
import { historyCookie, historySessionScopes } from '../../../lib/history-session';

const headers = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  const token = request.cookies.get(historyCookie)?.value;
  if (!token) return Response.json({ error: 'Silakan login.' }, { status: 401, headers });

  try {
    return await withDatabase(async database => {
      const scopes = await historySessionScopes(database, token);
      if (!scopes) return Response.json({ error: 'Sesi berakhir. Silakan login kembali.' }, { status: 401, headers });
      const params = request.nextUrl.searchParams;
      if (params.size === 0) return Response.json({ scopes }, { headers });

      const dc = params.get('dc') ?? '';
      const bu = params.get('bu') ?? 'HCI';
      const scope = scopes.find(value => value.dc === dc && value.bu === bu);
      if (!scope) return Response.json({ error: 'DC/BU di luar akses Anda.' }, { status: 403, headers });

      const data = await readArchivedHistory(database, process.env.HISTORY_SUMMARY_DIGEST ?? '', scopes, {
        ...scope, from: params.get('from') ?? '', to: params.get('to') ?? '',
      });
      if (params.get('format') !== 'csv') return Response.json(data, { headers });
      return new Response(historyCsv(data, params.get('shift') ?? ''), {
        headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="Histori-Aktivitas.csv"' },
      });
    });
  } catch (error) {
    if (error instanceof Error && /^(Rentang tanggal|Pilih rentang tanggal)/.test(error.message)) {
      return Response.json({ error: error.message }, { status: 400, headers });
    }
    return Response.json({ error: 'Histori sementara tidak tersedia.' }, { status: 503, headers });
  }
}
