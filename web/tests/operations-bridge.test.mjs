import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { POST } from '../app/api/operations/route.ts';

const source = await readFile(new URL('../compat/OperationsBridge.gs', import.meta.url), 'utf8');
const key = '1'.repeat(64);
const url = 'https://preview.example.test/api/operations';
const origin = new URL(url).origin;
const handlers = Object.fromEntries([...source.matchAll(/\b(?:login|logout|get|submit|add|revise|update|refresh|save|confirm|decide)[A-Z]\w*/g)]
  .filter(([name]) => !['getProperty','getScriptProperties'].includes(name))
  .map(([name]) => [name, (...args) => ({ name, args })]));

function request(fn, args, from = origin) {
  const incoming = new Request(url, { method:'POST', headers:{ Origin:from }, body:JSON.stringify({fn,args}) });
  return Object.assign(incoming, { nextUrl:new URL(url) });
}

test('the Preview proxy signs allowed operations, preserving arguments and legacy guard errors', async t => {
  const context = vm.createContext({
    ...handlers,
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => key }) },
    ContentService: { createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }), MimeType: { JSON:'json' } },
    Utilities: { computeHmacSha256Signature: (body, secret) => [...createHmac('sha256',secret).update(body).digest()] },
    savePlanInboundShift: () => { throw Error('DC di luar akses Anda.'); },
  });
  vm.runInContext(source, context);
  const original = { ...process.env };
  t.after(() => {
    for (const name of ['RDC_DEPLOYMENT_MODE','OPERATIONS_BRIDGE_KEY','OPERATIONS_APPS_SCRIPT_URL']) {
      if (original[name] === undefined) delete process.env[name];
      else process.env[name] = original[name];
    }
  });
  process.env.OPERATIONS_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/staging-deployment/exec';
  process.env.OPERATIONS_BRIDGE_KEY = key;
  process.env.RDC_DEPLOYMENT_MODE = 'production';
  const args = ['session', 'request', true];
  assert.equal((await POST(request('decideProductivityRequest', args))).status,503);
  process.env.RDC_DEPLOYMENT_MODE = 'preview';
  let calls = 0;
  t.mock.method(globalThis,'fetch',(_url,init) => {
    calls++;
    return Response.json(context.doPost({postData:{contents:init.body}}));
  });
  assert.equal((await POST(request('getBootstrap', [], 'https://elsewhere.test'))).status,403);
  assert.equal((await POST(request('setupApp', []))).status,400);
  assert.equal(calls,0);
  assert.deepEqual(await (await POST(request('decideProductivityRequest',args))).json(),{
    ok:true,value:{name:'decideProductivityRequest',args},
  });
  assert.deepEqual(await (await POST(request('savePlanInboundShift',['session',{}]))).json(),{
    ok:false,error:'DC di luar akses Anda.',
  });
  assert.equal(calls,2);
  const tampered = JSON.stringify({payload:'{}',signature:'0'.repeat(64)});
  assert.equal(context.doPost({postData:{contents:tampered}}).error,'Akses ditolak.');
});
