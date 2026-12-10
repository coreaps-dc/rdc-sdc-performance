# RDC SDC Performance · Pengembangan lokal

Gunakan Node.js **24.19.0** dan npm **11.17.0**. Jalankan perintah dari folder `web`. Dependensi aplikasi dikunci di `package-lock.json`. Build dan deploy nantinya memakai Node.js 24 juga.

## Jalankan dari salinan proyek baru

1. Jalankan `npm ci`.
2. Di terminal pertama, jalankan `npm run db:local`. Tunggu tulisan `PostgreSQL lokal siap`. Perintah ini menjalankan PostgreSQL khusus pengembangan di `127.0.0.1:55432` dan membuat `.env.local` dengan kata sandi acak pada penggunaan pertama. Biarkan berkas dan folder `.local-postgres/` bersama agar kredensial cocok dengan data lokal.
3. Di terminal kedua, jalankan `npm run dev` dan buka `http://127.0.0.1:3000`. Pilih **Periksa koneksi database**. HTTP `200` dengan `{"status":"ok"}` menandakan koneksi berhasil. Jika database mati atau konfigurasi kurang, endpoint menampilkan HTTP `503` dengan `{"status":"unavailable"}`. Tekan Ctrl+C di masing-masing terminal untuk berhenti.

Jika sudah memiliki PostgreSQL untuk pengembangan, buat database lokal terpisah, salin `.env.example` ke `.env.local` dan isi `DATABASE_URL`. Dalam alur ini, jalankan server PostgreSQL yang dimiliki sendiri dan lanjut langsung ke `npm run dev`. Simpan pengaturan dan data lokal di luar commit Git.

## Pemeriksaan sebelum push

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Build menjalankan lint dan pemeriksaan tipe. Pengembangan dan build menggunakan Webpack agar dapat berjalan di Windows saat pembuatan junction dibatasi. Tes fungsi konfigurasi dapat dijalankan tanpa database. Build tidak bergantung pada ketersediaan PostgreSQL. Saat aplikasi berjalan, pemeriksaan koneksi menggunakan `SELECT 1` tanpa mengubah data atau struktur tabel. PostgreSQL terkelola untuk Preview dan Production akan dikonfigurasi terpisah.

## Latihan impor Data Input

Untuk menerapkan semua migrasi secara terkontrol di database latihan, jalankan `node scripts/migrate-database.mjs --apply` dengan `DATABASE_URL` yang menunjuk ke lingkungan tersebut. Perintah ini berjalan di luar build dan mencatat versi, checksum, serta waktu penerapan.

Gunakan database PostgreSQL uji yang terpisah dan data sintetis. Simpan ekspor dan laporan yang berisi data operasional di penyimpanan terbatas. Satu berkas JSON berisi `sourceRef` (identitas sumber yang stabil), `sourceRevision` (versi ekspor) dan `rows`. Setiap entri `rows` memuat `rowNumber` asli dari spreadsheet dan `values` sesuai kolom A–O. Gunakan tanggal bisnis `YYYY-MM-DD`, waktu ISO 8601 dengan zona waktu dan string untuk angka yang memerlukan presisi lebih tinggi daripada angka JavaScript. Pertahankan urutan serta posisi baris asli pada ekspor ulang.

```powershell
node scripts/import-data-input.mjs --check <path-json>
node scripts/verify-import-local.mjs --benchmark
```

`--check` memeriksa format tanpa tersambung ke database. Untuk latihan penerapan, tetapkan `DATABASE_URL` untuk database uji, jalankan `db/migrations/001-import-journal.sql` dengan klien PostgreSQL, lalu jalankan `node scripts/import-data-input.mjs --apply <path-json>`. Kode keluar 2 menandakan ada baris tertolak. Pada mode `--apply`, baris valid dan catatan penolakan tersimpan dalam satu transaksi. Jalankan ulang berkas yang sama jika transaksi terputus. Posisi yang sudah terimpor dengan isi berbeda dicatat sebagai konflik untuk ditinjau.

Verifikasi lokal menjalankan PostgreSQL sementara, menguji impor ulang dan rollback, serta membandingkan total setelah pemulihan jurnal ke database kedua. Jika port lokal `55439` sedang dipakai, pilih port kosong dengan variabel `IMPORT_TEST_PORT`. Tahap 04 masih mencakup latihan cadangan PostgreSQL, sumber selain Data Input, rekonsiliasi sampel operasional dan pengujian koneksi Preview.

## Latihan impor snapshot Plan

Ekspor tab `Plan_Inbound_JSON` atau `Plan_Outbound_JSON` dalam format JSON yang sama seperti Data Input, dengan `values` berisi empat kolom asli (nomor potongan, teks JSON, waktu generasi UTC, jumlah potongan). Gunakan `sourceRef` stabil untuk spreadsheet sumber.

```powershell
node scripts/import-plan-snapshot.mjs --check inbound <path-json>
node scripts/import-plan-snapshot.mjs --check outbound <path-json>
```

Untuk menyimpan snapshot di database latihan, jalankan `db/migrations/002-plan-snapshots.sql` di luar build, tetapkan `DATABASE_URL` untuk database tersebut, lalu ganti `--check` dengan `--apply`. Potongan lengkap tersimpan bersama JSON gabungan. Pengulangan generasi dengan isi sama tidak menulis ulang. Generasi yang sama dengan isi berbeda ditolak.

Setelah snapshot tersimpan, jalankan `db/migrations/003-plan-shifts.sql` dan periksa pilihan shift dengan `node scripts/import-plan-shifts.mjs --check inbound <path-json>` atau ganti jenis dengan `outbound`. Ekspor pilihan shift memakai `sourceRef` snapshot, `sourceRevision` ekspor shift, `generatedAt` snapshot, serta baris asli A–L (Inbound) atau A–F (Outbound) dengan tanggal bisnis ISO. Mode `--check` membaca snapshot dari database latihan. Mode `--apply` mengarsipkan baris dan laporan secara idempoten. Kode keluar 2 menandakan ada baris yang perlu ditinjau, termasuk pilihan dari pengiriman yang sudah keluar dari snapshot. Penerbitan pilihan ke aplikasi masih terbuka.

## Latihan Master Setting dan arsip historis

Di database latihan, jalankan migrasi `004-master.sql` lalu periksa ekspor Master dengan `node scripts/import-master.mjs --check <path-json>`. Gunakan format A–AI, nomor baris asli dan desimal dalam string jika perlu. Mode `--apply` memasukkan katalog awal, jam kerja dan tarif site dari sumber dalam satu transaksi. Baris Master asli, termasuk bagian pengguna, tetap berada di arsip database terbatas. Identitas login dipetakan pada tahap akses.

Atur `MASTER_SETTINGS_KEY` dengan kunci unik minimal 24 karakter untuk pengujian lokal atau Preview terisolasi. Buka **Master Setting** dari halaman awal. Site baru mendapat satu baris per aktivitas dengan tarif standar master, termasuk Check & Pack 50 CASE ID per MPP per jam. Tarif yang belum diatur dan jam kerja tetap kosong. Perubahan standar berlaku untuk site berikutnya. Tarif aktif site lama mengikuti workflow persetujuan Prod/MPP/Jam saat tahap tersebut dipindahkan.

Jalankan migrasi `005-historical-imports.sql` untuk arsip Summary JSON dan antrean produktivitas. Periksa dengan `node scripts/import-historical.mjs --check summary <path-json>` atau `--check productivity-queue <path-json>`. Mode `--apply` menyimpan arsip historis yang lulus pemeriksaan.

Migrasi `006-demand-rebuild.sql` menyediakan view `daily_activity.rebuilt_activity_demand` untuk mencocokkan demand per aktivitas dengan Summary JSON. Koreksi historis yang disetujui dapat dicatat di `daily_activity.demand_event_resolutions` dengan nomor baris, alasan dan pemberi persetujuan. View memakai koreksi tersebut sambil mempertahankan event sumber di jurnal. Perhitungan MPP dan metadata Plan/Realisasi historis tetap mengikuti tahap Histori dan Input Harian.

Jalankan `node scripts/verify-import-local.mjs --physical-backup --benchmark` untuk menguji rangkaian migrasi dan pemulihan salinan cluster PostgreSQL yang telah dihentikan ke cluster lokal terpisah.

## Build Cloudflare Workers

Workers Builds menggunakan root web dan cabang produksi main. Jalankan npm run build:workers untuk memeriksa bundel Workers. Perintah tersebut menjalankan pemeriksaan Next.js, lint dan tipe sebelum membuat bundel. npm run preview:workers membuat Preview Cloudflare, sedangkan npm run deploy:workers menerbitkan ke Production. Gunakan integrasi GitHub untuk menjalankan keduanya dari cabang yang sesuai.

Simpan DATABASE_URL sebagai secret Cloudflare saat PostgreSQL tersedia. Preview dan Production memakai konfigurasi terpisah. Fondasi dapat dibangun tanpa kredensial dan endpoint kesehatan menampilkan 503 sampai database dikonfigurasi.

Preview dilindungi oleh HTTP Basic Auth di Worker. Isi secret PREVIEW_ACCESS_TOKEN pada konfigurasi Previews Base sebelum membuat Preview baru. Gunakan username preview dan nilai secret untuk masuk. Tanpa secret, Preview menolak akses dengan HTTP 401. Production tidak memakai gerbang Preview.

## Jalur pilot operasional

1. Di database latihan terkelola, terapkan migrasi satu kali, impor salinan yang disetujui dan catat selisih. Gunakan akun database baca-saja untuk rekonsiliasi:
   ```powershell
   node scripts/reconcile-demand.mjs <digest-summary> <sourceRef-data-input>
   ```
   Pilih digest batch Summary yang dituju dan sourceRef jurnal dari hasil impor. Laporan menghitung aktivitas arsip dan aktivitas tambahan jurnal dalam lingkup yang diarsipkan. Nilai kosong dibedakan dari nol. Kode keluar 2 menandakan selisih atau sumber tidak ditemukan. Simpan rincian keputusan data di lokasi berizin.
2. Aktifkan identitas perusahaan dan izin DC/BU. Buka pilot Histori dan CSV baca-saja setelah satu sesi penerimaan bersama pengguna membuktikan angka, izin dan ekspor.
3. Pindahkan penulisan per lingkup setelah rencana, input, persetujuan dan audit lulus satu siklus kerja. Dalam jendela cutover yang disetujui, ambil cadangan yang sudah terbukti bisa dipulihkan, tutup penulisan lama, impor perubahan terakhir dan verifikasi transaksi pertama.

Untuk PR, GitHub menjalankan satu pemeriksaan per perubahan. Push ke main tetap divalidasi. Jalankan pemeriksaan lokal sesuai bagian yang berubah, lalu gunakan bukti CI untuk paket rilis. Ulangi skenario yang terdampak ketika kode, konfigurasi atau data berubah.

Fondasi Histori menggunakan satu digest arsip Summary yang dipilih operator dan lingkup DC/BU dari sesi terverifikasi. Backend menyediakan data periode maksimal 366 hari dan CSV per shift dari arsip tersebut. Rekonsiliasi demand jurnal dijadwalkan belakangan. Hubungkan login perusahaan dan konfigurasi digest di sisi server sebelum membuka halaman Histori.

### Akses pilot Histori

Gunakan ID User yang ada di arsip Master dan satu kunci acak 32 byte per peserta. Siapkan kunci melalui pengelola rahasia, masukkan dalam format 64 karakter hex ke variabel proses sementara HISTORY_ACCESS_KEY, lalu jalankan node scripts/manage-history-access.mjs grant <ID>. Hapus variabel dari proses setelahnya. Berikan kunci ke peserta melalui saluran perusahaan yang disetujui. Untuk mencabut akses dan mengakhiri sesi, jalankan node scripts/manage-history-access.mjs revoke <ID>. Grant ulang mengganti kunci dan menutup sesi lama.

Setel HISTORY_SUMMARY_DIGEST di server ke digest arsip pilot yang disetujui. POST /api/session menerima JSON id dan key dari origin yang sama, lalu menerbitkan cookie sesi enam jam. DELETE /api/session mengakhiri sesi. GET /api/history menampilkan pilihan DC/BU sesi. Tambahkan parameter dc, bu, from dan to untuk membaca Histori. Tambahkan format=csv dan, bila perlu, shift untuk ekspor. Master Setting memiliki kontrol akses tersendiri.

## Operasional PostgreSQL

Buka `/operations/index.html` melalui Next.js. API operasional memakai `DATABASE_URL` untuk menyimpan demand, ringkasan, penugasan Plan, persetujuan, dan akses akun. Ringkasan Dashboard dan Analytics berasal dari transaksi operasional baru. Histori mandiri dan impor lama mengikuti tahap terpisah.

Jalankan `node scripts/provision-operations.mjs <konfigurasi.json>` dengan `DATABASE_URL` tujuan. Konfigurasi berisi `users` (masing-masing memiliki `id`, `name`, `dc`, `role`, `department` dan `keyHash` SHA-256 dari kode akses acak 32 byte dalam hex). Satu akun harus memiliki peran Super User. Opsional `hours` memetakan DC ke jam kerja, dan `inbound` serta `outbound` berisi matriks sumber Plan saat ini dengan header di baris pertama. Penyediaan menerbitkan snapshot; tombol Sinkronkan membaca ulang sumber di PostgreSQL. Simpan kode akses di pengelola rahasia dan berikan hanya ke pemilik akun.

Satu skenario integrasi dijalankan dengan `node scripts/verify-operations.mjs` pada Windows dengan Chrome. Skenario membuat PostgreSQL lokal terisolasi, menguji klik dan simpan, lalu memuat ulang browser serta membaca catatan PostgreSQL. Setel `OPERATIONS_KEEP_PREVIEW=1` untuk mempertahankan preview loopback dengan data dan akun sintetis. Skrip mencetak URL dan membuat halaman akses preview di folder hasil uji.

Sinkronkan ulang sumber UI dengan `node scripts/sync-operations-ui.mjs <path-ke-Index.html>` dan aturan dengan `node scripts/sync-operations-workflow.mjs <folder-sumber>`. Next.js mengeksekusi aturan yang dibundel secara lokal. Penyimpanan kompatibilitas membaca dataset operasional dalam satu transaksi dan mengunci perubahan lintas modul, sehingga kapasitas volume operasional perlu diukur sebelum rilis.
