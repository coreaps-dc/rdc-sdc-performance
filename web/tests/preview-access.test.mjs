import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withPreviewAccess } from '../lib/preview-access.mjs';

const env = { RDC_DEPLOYMENT_MODE: 'preview', PREVIEW_ACCESS_TOKEN: 'test-token' };
const url = 'https://example.test';
const forward = () => new Response('App', { headers: { 'Set-Cookie': 'app-session=present' } });

test('Preview rejects unauthenticated requests and Production skips the Preview gate', async () => {
  const wrong = new Request(url, { headers: { Authorization: 'Basic ' + btoa('preview:wrong') } });
  assert.equal((await withPreviewAccess(new Request(url), env, forward)).status, 401);
  assert.equal((await withPreviewAccess(wrong, env, forward)).status, 401);
  assert.equal((await withPreviewAccess(new Request(url), { RDC_DEPLOYMENT_MODE: 'preview' }, forward)).status, 401);
  assert.equal(await (await withPreviewAccess(new Request(url), {}, forward)).text(), 'App');
});

test('Basic login issues a bounded Preview cookie for subsequent API calls without an Authorization header', async t => {
  t.mock.method(Date, 'now', () => 1800000000000);
  const initial = await withPreviewAccess(new Request(url, {
    headers: { Authorization: 'Basic ' + btoa('preview:test-token') },
  }), env, forward);
  const cookies = initial.headers.getSetCookie();
  const session = cookies.find(cookie => cookie.startsWith('__Host-rdc-preview='));
  assert.ok(cookies.includes('app-session=present'));
  assert.match(session, /Max-Age=21600; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  assert.equal(initial.headers.get('Cache-Control'), 'private, no-store');
  const Cookie = session.split(';')[0];
  const request = (host = url, cookie = Cookie) => new Request(host + '/api/history', {
    method: 'POST', headers: { Cookie: cookie },
  });
  assert.equal(await (await withPreviewAccess(request(), env, forward)).text(), 'App');
  assert.equal((await withPreviewAccess(request('https://other.test'), env, forward)).status, 401);
  assert.equal((await withPreviewAccess(request(url, Cookie + '0'), env, forward)).status, 401);
  assert.equal((await withPreviewAccess(request(), { ...env, PREVIEW_ACCESS_TOKEN: 'rotated' }, forward)).status, 401);
  t.mock.method(Date, 'now', () => 1800000000000 + 21600000);
  assert.equal((await withPreviewAccess(request(), env, forward)).status, 401);
});
