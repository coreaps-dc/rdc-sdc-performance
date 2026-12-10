import { createHmac } from 'node:crypto';
import type { NextRequest } from 'next/server';

const headers = { 'Cache-Control': 'no-store' };
const operations = new Set([
  'loginUser', 'logoutUser', 'getBootstrap', 'getDashboardData', 'getHistoryData',
  'getDailyInputState', 'submitDailyInput', 'addDailyDemand', 'reviseDailyDemand', 'updateDailyResource',
  'getPlanInbound', 'refreshPlanInbound', 'savePlanInboundShift', 'savePlanInboundConfirmation', 'savePlanInboundCbm',
  'getPlanOutbound', 'refreshPlanOutbound', 'savePlanOutboundShift', 'savePlanOutboundConversion',
  'getOutboundBulkSelection', 'saveOutboundBulkSelection', 'getOutboundRealization', 'confirmOutboundRealization',
  'getProductivityData', 'getProductivityQueue', 'saveProductivity', 'decideProductivityRequest',
  'saveDcHours', 'saveUser', 'addMaster',
]);

export async function POST(request: NextRequest) {
  const endpoint = process.env.OPERATIONS_APPS_SCRIPT_URL ?? '';
  const key = process.env.OPERATIONS_BRIDGE_KEY ?? '';
  if (process.env.RDC_DEPLOYMENT_MODE !== 'preview' ||
      !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint) ||
      !/^[a-f0-9]{64}$/.test(key)) {
    return Response.json({ error: 'Koneksi operasional Preview belum dikonfigurasi.' }, { status: 503, headers });
  }

  const host = request.headers.get('host') ?? request.nextUrl.host;
  if (request.headers.get('origin') !== request.nextUrl.protocol + '//' + host) {
    return Response.json({ error: 'Asal permintaan tidak valid.' }, { status: 403, headers });
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 128_000) {
    return Response.json({ error: 'Permintaan terlalu besar.' }, { status: 413, headers });
  }
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return Response.json({ error: 'Permintaan tidak valid.' }, { status: 400, headers });
  }
  if (!operations.has(input?.fn) || !Array.isArray(input?.args) || input.args.length > 5) {
    return Response.json({ error: 'Aksi tidak tersedia.' }, { status: 400, headers });
  }

  const payload = JSON.stringify({ at: Date.now(), fn: input.fn, args: input.args });
  const signature = createHmac('sha256', key).update(payload).digest('hex');
  try {
    const upstream = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload, signature }), cache: 'no-store',
      signal: AbortSignal.timeout(50000),
    });
    const result = upstream.ok ? await upstream.json() : null;
    if (result?.ok === true || typeof result?.error === 'string') return Response.json(result, { headers });
  } catch {
    // A write might already have been committed upstream.
  }
  return Response.json({ error: 'Hasil belum terkonfirmasi. Muat ulang data sebelum mencoba lagi.' }, { status: 502, headers });
}
