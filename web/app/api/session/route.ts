import { NextResponse, type NextRequest } from 'next/server';
import { withDatabase } from '../../../lib/database';
import { endHistorySession, historyCookie, historySessionSeconds, startHistorySession } from '../../../lib/history-session';

const headers = { 'Cache-Control': 'no-store' };
const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, path: '/api' };
function isSameOrigin(request: NextRequest): boolean {
  const host = request.headers.get('host') ?? request.nextUrl.host;
  return request.headers.get('origin') === request.nextUrl.protocol + '//' + host;
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: 'Asal permintaan tidak valid.' }, { status: 403, headers });
  }
  const input = await request.json().catch(() => null);
  if (typeof input?.id !== 'string' || typeof input?.key !== 'string') {
    return NextResponse.json({ error: 'Isi ID User dan kunci masuk.' }, { status: 400, headers });
  }
  try {
    const token = await withDatabase(database => startHistorySession(database, input.id, input.key));
    if (!token) return NextResponse.json({ error: 'ID User atau kunci masuk tidak valid.' }, { status: 401, headers });
    const response = NextResponse.json({ ok: true }, { headers });
    response.cookies.set(historyCookie, token, {
      ...cookieOptions, secure: request.nextUrl.protocol === 'https:', maxAge: historySessionSeconds,
    });
    return response;
  } catch {
    return NextResponse.json({ error: 'Login sementara tidak tersedia.' }, { status: 503, headers });
  }
}

export async function DELETE(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: 'Asal permintaan tidak valid.' }, { status: 403, headers });
  }
  try {
    await withDatabase(database => endHistorySession(database, request.cookies.get(historyCookie)?.value ?? ''));
    const response = NextResponse.json({ ok: true }, { headers });
    response.cookies.set(historyCookie, '', {
      ...cookieOptions, secure: request.nextUrl.protocol === 'https:', maxAge: 0,
    });
    return response;
  } catch {
    return NextResponse.json({ error: 'Sesi belum dapat diakhiri.' }, { status: 503, headers });
  }
}
