'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { readArchivedHistory } from '../../lib/archived-history';

type History = Awaited<ReturnType<typeof readArchivedHistory>>;
type Scope = Pick<History, 'dc' | 'bu'>;
type RequestApi = (url: string, init?: RequestInit) => Promise<Response>;
const request: RequestApi = (url, init) => fetch(url, init);
const dayMillis = 86_400_000;
const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const dayLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });
const display = (value: number | string | null | undefined) =>
  value == null || value === '' ? '—' : typeof value === 'number' ? number.format(value) : value;

function defaultDates() {
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  return { to: date, from: new Date(Date.parse(date) - 13 * dayMillis).toISOString().slice(0, 10) };
}

export default function HistoryScreen({ api = request, demo = false }: { api?: RequestApi; demo?: boolean }) {
  const [scopes, setScopes] = useState<Scope[] | null>(null);
  const [report, setReport] = useState<History | null>(null);
  const [scope, setScope] = useState(0);
  const [dates, setDates] = useState(() => demo ? { from: '2026-11-18', to: '2026-12-01' } : defaultDates());
  const [shift, setShift] = useState('');
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    void api('/api/history', { signal: abort.signal }).then(async response => {
      if (abort.signal.aborted) return;
      if (response.status === 401) setScopes([]);
      else if (response.ok) setScopes((await response.json()).scopes);
      else throw new Error();
    }).catch(() => {
      if (!abort.signal.aborted) {
        setScopes([]);
        setError('Layanan sementara tidak tersedia.');
      }
    }).finally(() => {
      if (!abort.signal.aborted) setPending(false);
    });
    return () => abort.abort();
  }, [api]);

  async function getReport(selected: Scope) {
    const params = new URLSearchParams({ ...selected, ...dates });
    const response = await api('/api/history?' + params);
    if (response.status === 401) {
      setScopes([]);
      setReport(null);
    }
    if (!response.ok) throw new Error((await response.json()).error);
    setReport(await response.json());
    setShift('');
  }

  async function run(work: () => Promise<void>) {
    setPending(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Permintaan gagal.');
    } finally {
      setPending(false);
    }
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      const response = await api('/api/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      const access = await api('/api/history');
      if (!access.ok) throw new Error('Izin akses belum dapat dimuat.');
      const { scopes: authorized }: { scopes: Scope[] } = await access.json();
      setScopes(authorized);
      setScope(0);
      if (authorized[0]) await getReport(authorized[0]);
    });
  }

  function exportCsv() {
    if (!report) return;
    const params = new URLSearchParams({
      dc: report.dc, bu: report.bu, from: report.historyFrom, to: report.historyTo, format: 'csv', shift,
    });
    void run(async () => {
      const response = await api('/api/history?' + params);
      if (response.status === 401) {
        setScopes([]);
        setReport(null);
      }
      if (!response.ok) throw new Error((await response.json()).error);
      const file = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = file;
      anchor.download = 'Histori-Aktivitas.csv';
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(file), 1000);
    });
  }

  const records = report?.history.filter(row => !shift || row.shift === shift) ?? [];
  const shifts = [...new Set(report?.history.map(row => row.shift))];
  return (
    <main className="history-shell">
      <header className="history-header">
        <div>
          <a className="history-brand" href={demo ? '#' : '/'}>Daily Activity</a>
          <h1>Histori Aktivitas</h1>
        </div>
        {demo && <span className="history-demo">Data contoh</span>}
        {!!scopes?.length && <button type="button" className="history-secondary" disabled={pending} onClick={() => void run(async () => {
          const response = await api('/api/session', { method: 'DELETE' });
          if (!response.ok) throw new Error('Sesi belum dapat diakhiri.');
          setScopes([]);
          setReport(null);
        })}>Keluar</button>}
      </header>
      {error && <p className="history-error" role="alert">{error}</p>}
      {!scopes && <p role="status">Memeriksa sesi…</p>}
      {!!scopes && !scopes.length && <section className="history-panel history-login" aria-labelledby="login-heading">
        <h2 id="login-heading">Masuk</h2>
        {demo && <p>ID User <b>contoh</b> · Kunci masuk <b>contoh</b></p>}
        <form onSubmit={login}>
          <label>ID User<input name="id" autoComplete="username" required maxLength={128} /></label>
          <label>Kunci masuk<input name="key" type="password" autoComplete="current-password" required maxLength={64} /></label>
          <button disabled={pending}>{pending ? 'Memeriksa…' : 'Masuk'}</button>
        </form>
      </section>}
      {!!scopes?.length && <>
        <form className="history-panel history-filters" onSubmit={event => {
          event.preventDefault();
          void run(() => getReport(scopes[scope]));
        }}>
          <label>DC / BU<select value={scope} onChange={event => setScope(Number(event.target.value))}>
            {scopes.map(({ dc, bu }, index) => <option key={dc + bu} value={index}>{dc} · {bu}</option>)}
          </select></label>
          <label>Dari<input type="date" required value={dates.from} max={dates.to}
            onChange={event => setDates({ ...dates, from: event.target.value })} /></label>
          <label>Sampai<input type="date" required value={dates.to} min={dates.from}
            onChange={event => setDates({ ...dates, to: event.target.value })} /></label>
          <label>Shift<select value={shift} disabled={!report} onChange={event => setShift(event.target.value)}>
            <option value="">Semua shift</option>
            {shifts.map(item => <option key={item} value={item}>Shift {item}</option>)}
          </select></label>
          <button disabled={pending}>{pending ? 'Memuat…' : 'Tampilkan'}</button>
          <button type="button" className="history-secondary" disabled={!report || pending} onClick={exportCsv}>Unduh CSV</button>
        </form>
        <section className="history-panel history-results" aria-labelledby="history-results-heading" aria-busy={pending}>
          <div className="history-results-header">
            <h2 id="history-results-heading">Rincian per shift</h2>
            {report && <span>{report.dc} · {report.bu} · {dayLabel.formatRange(new Date(report.historyFrom), new Date(report.historyTo))}</span>}
          </div>
          <div className="history-table-scroll" role="region" aria-label="Tabel rincian per shift" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Tanggal</th><th scope="col">Shift</th><th scope="col">Kebutuhan MPP</th>
                <th scope="col">Resource</th><th scope="col">Selisih</th><th scope="col">Status</th></tr></thead>
              {records.length === 0 && <tbody><tr><td colSpan={6} className="history-empty">
                {pending ? 'Memuat histori…' : report ? 'Belum ada data untuk pilihan ini.' : 'Pilih DC, BU, dan tanggal.'}
              </td></tr></tbody>}
              {records.map(row => {
                const gap = row.totalResource == null || row.totalNeed == null ? null : row.totalResource - row.totalNeed;
                return <tbody key={row.date + ':' + row.shift}>
                  <tr>
                    <th scope="row">{dayLabel.format(new Date(row.date))}</th><td>{row.shift}</td>
                    <td className="history-num">{display(row.totalNeed)}</td><td className="history-num">{display(row.totalResource)}</td>
                    <td className="history-num">{gap != null && gap > 0 ? '+' : ''}{display(gap)}</td>
                    <td><span className={'history-status ' + (gap == null ? 'incomplete' : gap < 0 ? 'shortage' : 'recorded')}>
                      {gap == null ? 'Belum lengkap' : gap < 0 ? 'Kekurangan' : 'Data tercatat'}
                    </span></td>
                  </tr>
                  <tr className="history-detail"><td colSpan={6}>
                    <details>
                      <summary>Aktivitas · {row.activities.length}</summary>
                      {row.activities.length > 0 && <table aria-label="Rincian aktivitas">
                        <thead><tr><th>Departemen</th><th>Aktivitas</th><th>Demand</th><th>Satuan</th><th>Kebutuhan MPP</th></tr></thead>
                        <tbody>{row.activities.map((item, index) => <tr key={index}>
                          <td>{item.department}</td><td>{item.activity}</td><td className="history-num">{display(item.demand)}</td>
                          <td>{item.uom}</td><td className="history-num">{display(item.need)}</td>
                        </tr>)}</tbody>
                      </table>}
                    </details>
                  </td></tr>
                </tbody>;
              })}
            </table>
          </div>
        </section>
      </>}
    </main>
  );
}
