import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const cookieName = '__Host-rdc-preview';
const sessionSeconds = 6 * 60 * 60;
const digest = value => createHash('sha256').update(value).digest();
const equals = (left, right) => timingSafeEqual(digest(left), digest(right));

function signature(secret, host, expires) {
  return createHmac('sha256', secret).update(`rdc-preview:${host}:${expires}`).digest('hex');
}

export async function withPreviewAccess(request, env, forward) {
  if (env.RDC_DEPLOYMENT_MODE !== 'preview') return forward();

  const password = env.PREVIEW_ACCESS_TOKEN;
  if (password) {
    const now = Math.floor(Date.now() / 1000);
    const host = new URL(request.url).host;
    const cookies = request.headers.get('Cookie') ?? '';
    const session = cookies.split(';').map(cookie => cookie.trim()).find(cookie => cookie.startsWith(cookieName + '='));
    const parts = session?.slice(cookieName.length + 1).match(/^(\d{10})\.([a-f0-9]{64})$/);
    if (parts && Number(parts[1]) > now && equals(parts[2], signature(password, host, parts[1]))) {
      return forward();
    }

    const authorization = request.headers.get('Authorization') ?? '';
    if (equals(authorization, 'Basic ' + Buffer.from('preview:' + password, 'utf8').toString('base64'))) {
      const expires = now + sessionSeconds;
      const cookie = `${cookieName}=${expires}.${signature(password, host, expires)}; Max-Age=${sessionSeconds}; Path=/; Secure; HttpOnly; SameSite=Strict`;
      const response = await forward();
      const headers = new Headers(response.headers);
      headers.append('Set-Cookie', cookie);
      headers.set('Cache-Control', 'private, no-store');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
  }

  return new Response('Preview requires authentication.', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="RDC SDC Performance Preview", charset="UTF-8"',
      'Cache-Control': 'no-store',
    },
  });
}
