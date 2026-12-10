export default function Home() {
  return (
    <main>
      <section aria-labelledby="page-title">
        <h1 id="page-title">RDC SDC Performance</h1>
        <p>Lingkungan pengembangan untuk perencanaan produktivitas DC.</p>
        <a href="/operations/index.html">Buka Operasional Daily Activity</a>
        {' '}
        <a href="/history">Histori Aktivitas</a>
        {' '}
        <a href="/api/health">Periksa koneksi database</a>
        {' '}
        <a href="/master">Master Setting</a>
      </section>
    </main>
  );
}
