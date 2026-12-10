import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import EmbeddedPostgres from 'embedded-postgres';
import { Client } from 'pg';

const [output = '../../../.release/operations-nextjs'] = process.argv.slice(2);
const artifacts = resolve(output);
await mkdir(artifacts, { recursive: true });
const run = await mkdtemp(join(artifacts, 'qa-'));
const databasePort = 55482;
const appPort = 3218;
const chromePort = 9328;
const origin = 'http://127.0.0.1:' + appPort;
const appUrl = origin + '/operations/index.html';
const hash = value => createHash('sha256').update(value).digest('hex');
const admin = randomBytes(32).toString('hex');
const approver = randomBytes(32).toString('hex');
const password = randomBytes(24).toString('hex');
const url = 'postgresql://daily_activity:' + password + '@127.0.0.1:' + databasePort + '/postgres';
const postgres = new EmbeddedPostgres({
  databaseDir: join(run, 'postgres'), port: databasePort, user: 'daily_activity', password,
  persistent: true, initdbFlags: ['--encoding=UTF8', '--locale=C'], postgresFlags: ['-h', '127.0.0.1'],
  onLog() {}, onError: message => process.stderr.write(String(message)),
});

async function wait(label, check, milliseconds = 15000) {
  const until = Date.now() + milliseconds;
  while (Date.now() < until) {
    const result = await check();
    if (result) return result;
    await delay(150);
  }
  throw new Error('Waktu habis: ' + label);
}

async function available(url) {
  try { return await fetch(url, { signal: AbortSignal.timeout(1200) }); } catch { return null; }
}

function connectedChrome(address) {
  const socket = new WebSocket(address);
  let next = 0;
  const pending = new Map();
  const ready = new Promise((done, reject) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    const task = pending.get(message.id);
    if (!task) return;
    pending.delete(message.id);
    if (message.error) task.reject(new Error(message.error.message));
    else task.done(message.result);
  });
  return {
    close: () => socket.close(),
    async send(method, params = {}) {
      await ready;
      const id = ++next;
      return new Promise((done, reject) => {
        pending.set(id, { done, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}

let database;
let chrome;
let app;
let browser;
let started = false;
let nextLog = '';
try {
  await postgres.initialise();
  await postgres.start();
  started = true;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', dateStyle: 'short' }).format(new Date());
  const header = Array(34).fill('');
  const shipment = Array(34).fill('');
  header.splice(0, 6, 'DC', 'TRANSNO', 'JENISARMADA', 'NOPOL', 'TYPE', 'CBM');
  shipment.splice(0, 6, 'MAKASSAR', 'QA-LC-001', 'TRUCK', 'QA 001', 'INTERNAL', 20);
  header[33] = 'TANGGALMUAT';
  shipment[33] = day;
  const fixture = join(run, 'sample.json');
  await writeFile(fixture, JSON.stringify({
    demo: true,
    users: [
      { id: 'qa-approver', name: 'Penyetuju Data Contoh', dc: 'SEMUA DC', role: 'Super User', department: 'SEMUA', keyHash: hash(approver) },
      { id: 'qa-admin', name: 'Admin Data Contoh', dc: 'MAKASSAR', role: 'Admin', department: 'SEMUA', keyHash: hash(admin) },
    ],
    hours: { MAKASSAR: 8 },
    inbound: [
      ['BU NAME', 'NO CONTAINER', 'TANGGAL BONGKAR', 'CBM STOCK', 'CBM TRANSIT', 'SI'],
      ['HCI MAKASSAR', 'QA-CONTAINER-001', day, 18, 7, 'QA-SI'],
    ],
    outbound: [header, shipment],
  }));
  execFileSync(process.execPath, ['scripts/provision-operations.mjs', fixture], {
    env: { ...process.env, DATABASE_URL: url }, stdio: 'inherit',
  });

  app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(appPort)], {
    env: { ...process.env, DATABASE_URL: url, NEXT_TELEMETRY_DISABLED: '1' }, windowsHide: true,
  });
  app.stdout.on('data', chunk => { nextLog += chunk; });
  app.stderr.on('data', chunk => { nextLog += chunk; });
  await wait('Next.js', async () => (await available(appUrl))?.ok, 35000);
  const executable = process.env.OPERATIONS_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  chrome = spawn(executable, ['--headless', '--no-first-run', '--disable-gpu',
    '--remote-debugging-port=' + chromePort, '--user-data-dir=' + join(run, 'chrome'), 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  const target = await wait('Chrome', async () => {
    const response = await available('http://127.0.0.1:' + chromePort + '/json/list');
    return (await response?.json())?.find(tab => tab.type === 'page');
  });
  browser = connectedChrome(target.webSocketDebuggerUrl);
  const send = (method, params) => browser.send(method, params);
  const evalPage = async expression => {
    const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description ?? out.exceptionDetails.text);
    return out.result.value;
  };
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const click = selector => evalPage(query(selector) + '.click()');
  const fill = (selector, input) => evalPage('(()=>{ const e=' + query(selector) + '; e.value=' + JSON.stringify(input) + '; e.dispatchEvent(new Event("input",{bubbles:true})); })()');
  const until = (label, expression) => wait(label, () => evalPage(expression));
  const desktop = page => '.sidebar [data-page="' + page + '"]';
  const mobile = page => '#mobileBar [data-page="' + page + '"]';
  const screen = (width, height, isMobile) => send('Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile: isMobile });
  async function capture(name) {
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(artifacts, name + '.png'), Buffer.from(screenshot.data, 'base64'));
  }
  const visible = selector => '(' + query(selector) + '?.getClientRects().length > 0)';
  async function login(key) {
    await until('formulir login', visible('#login'));
    await fill('#loginId', key);
    await click('#login button[type=submit]');
    await until('Dashboard setelah login', visible('#app') + ' && ' + query('#dashboard') + '.textContent.length > 20');
  }
  async function reload() {
    await send('Page.reload');
    await until('aplikasi terbuka kembali', visible('#app') + ' && document.title.includes("Data contoh")');
  }

  await screen(1920, 1200, false);
  await send('Page.navigate', { url: appUrl });
  await login(admin);
  await click(desktop('planInbound'));
  await until('container Plan Inbound', 'Boolean(' + query('[data-plan-confirm]') + ')');
  await click('[data-plan-confirm]');
  await until('konfirmasi unloading selesai', query('[data-plan-shift="1"]') + '?.disabled === false');
  await click('[data-plan-shift="1"]');
  await until('Shift inbound tersimpan', 'S.planRows.some(row => row.container === "QA-CONTAINER-001" && row.shift === "1" && row.confirmed)');
  await click(desktop('planOutbound'));
  await until('LC Plan Outbound', 'Boolean(' + query('[data-out-shift="1"]:not(:disabled)') + ')');
  await click('[data-out-shift="1"]');
  await until('Shift outbound tersimpan', 'S.outRows.some(row => row.transno === "QA-LC-001" && row.shift === "1")');

  const inventory = '#inputRows .input-group[data-department="INVENTORY"]';
  const demand = inventory + ' [data-activity="Cycle Count WTW"] input';
  await click(desktop('input'));
  await until('Input Harian', 'Boolean(' + query(demand + ':not(:disabled)') + ') && ' + query('#inputResource') + '.disabled === false');
  await fill('#inputResource', '7');
  await fill(demand, '36');
  await click(inventory + ' .input-save');
  await until('demand dan resource terkunci setelah simpan', query(demand) + '?.disabled && ' + query('#resourceState') + '.textContent.includes("Tersimpan")');
  await click(desktop('dashboard'));
  await until('Dashboard membaca MPP 7', 'S.boot.dashboard.combined.totalResource === 7');

  await click(desktop('productivity'));
  await click('#productivity [data-activity="Cycle Count WTW"]');
  await fill('#pProd', '9');
  await click('#pSubmit');
  await until('pengajuan muncul dalam antrean', query('#productivityQueue') + '.textContent.includes("Menunggu persetujuan")');
  await click('.actions .header-logout');
  await login(approver);
  await click(desktop('productivity'));
  await until('tombol Setujui', 'Boolean(' + query('#productivityQueue button[data-request]') + ')');
  await click('#productivityQueue button[data-request]');
  await until('persetujuan menyelesaikan antrean', query('#productivityQueue') + '.textContent.includes("Belum ada pengajuan")');
  await click('.actions .header-logout');
  await login(admin);
  await reload();
  await until('Dashboard menghitung ulang 0,50 MPP', 'S.boot.dashboard.combined.totalNeed === 0.5 && S.boot.dashboard.combined.totalResource === 7');
  await capture('dashboard-1920');

  await screen(390, 844, true);
  await reload();
  assert.equal(await evalPage('innerWidth'), 390);
  await click(mobile('input'));
  await until('baca ulang Input Harian', query(demand) + '?.value === "36" && ' + query('#inputResource') + '?.value === "7"');
  await capture('input-390');
  await click(mobile('planInbound'));
  await until('baca ulang Plan Inbound', query('[data-plan-confirm]') + '?.checked === true && ' + query('[data-plan-shift="1"]') + '?.checked === true');
  await click(mobile('planOutbound'));
  await until('baca ulang Plan Outbound', query('[data-out-shift="1"]') + '?.checked === true');
  await click(mobile('productivity'));
  await until('baca ulang Productivity 9', 'S.boot.productivity.some(row => row.activity === "Cycle Count WTW" && row.productivity === 9)');

  database = new Client({ connectionString: url });
  await database.connect();
  const stored = (await database.query(`
    SELECT dataset, cells FROM daily_activity.operation_records
    WHERE dataset IN ('Data Input', 'Plan_Inbound_Shift', 'Plan_Outbound_Shift', 'Productivity_Queue')
    AND position > 1
  `)).rows;
  assert(stored.some(row => row.dataset === 'Data Input' && row.cells[4] === 'Cycle Count WTW' && row.cells[5] === 36));
  assert(stored.some(row => row.dataset === 'Plan_Inbound_Shift' && row.cells[3] === '1' && row.cells[6] === true));
  assert(stored.some(row => row.dataset === 'Plan_Outbound_Shift' && row.cells[3] === '1'));
  assert(stored.some(row => row.dataset === 'Productivity_Queue' && row.cells[8] === 'APPROVED'));
  console.log('PASS: Dashboard MPP 0,50/7; Input Harian demand 36; Inbound terkonfirmasi shift 1; Outbound shift 1; persetujuan aktif 9. Browser 1920 × 1200 dan 390 × 844; data dibaca ulang dari PostgreSQL.');
  if (process.env.OPERATIONS_KEEP_PREVIEW === '1') {
    const start = await readFile(new URL('../public/operations/index.html', import.meta.url), 'utf8');
    await writeFile(join(artifacts, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Data contoh Daily Activity</title><h1>Data contoh Daily Activity</h1><p><a href="${appUrl}">Buka preview interaktif</a></p><p>Kode Admin <code>${admin}</code></p><p>Kode Penyetuju <code>${approver}</code></p>`);
    assert(start.includes('Data contoh'));
    console.log('Preview tersedia: ' + appUrl);
    await new Promise(done => { process.once('SIGINT', done); process.once('SIGTERM', done); });
  }
} catch (error) {
  if (browser) {
    try {
      const result = await browser.send('Runtime.evaluate', {
        expression: '[document.querySelector("#startupStatus")?.textContent,document.querySelector("#loginError")?.textContent,document.querySelector("#toast")?.textContent].join(" | ")',
        returnByValue: true,
      });
      console.error('Status UI:', result.result.value);
    } catch {}
  }
  console.error(nextLog.slice(-2500));
  throw error;
} finally {
  await database?.end();
  browser?.close();
  chrome?.kill();
  app?.kill();
  if (started) await postgres.stop();
}
