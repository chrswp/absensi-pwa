# Konteks Proyek HadirUpah / GSI ABZEN

Dokumen ini merangkum kondisi proyek berdasarkan kode dan konfigurasi yang tersedia saat ini. Perbarui bagian status setiap kali fitur penting berubah.

## Tech Stack

- **Bahasa:** TypeScript untuk aplikasi dan server; JavaScript untuk konfigurasi dan service worker; SQL untuk skema/migrasi PostgreSQL.
- **Frontend:** React 19, Vite 8, React Router, TanStack Query.
- **UI dan styling:** Tailwind CSS, shadcn/ui berbasis Radix UI, lucide-react, Sonner/toast.
- **Validasi/form:** Zod dan React Hook Form tersedia di dependensi.
- **Backend:** Nitro berjalan sebagai Node.js server; endpoint API dibuat sebagai route Nitro.
- **Database:** PostgreSQL di Neon melalui `@neondatabase/serverless`. Koneksi server membaca `DATABASE_URL` dari environment.
- **Build dan deployment:** `vite build` menghasilkan aplikasi Nitro di `.output`; `npm start` menjalankan `.output/server/index.mjs`. Untuk API dan autentikasi, target deployment adalah VPS Node.js di belakang NGINX. Build statis GitHub Pages tidak dapat menjalankan endpoint Nitro.
- **Skrip verifikasi:** `npm run typecheck` (aplikasi **dan** server), `npm run migrate` / `migrate:status` (runner migrasi), `npm run verify:payroll` (uji rumus gaji terhadap data Neon live, read-only).
- **PWA:** manifest dan service worker berada di `public/`.
- **PDF:** laporan rekap gaji dan slip gaji dibuat di sisi klien.

## Struktur Folder

- `src/main.tsx`, `src/App.tsx` — entry point React, provider, dan routing.
- `src/pages/Index.tsx` — halaman utama HRIS: ringkasan, absensi, karyawan, pengajuan, payroll, dan laporan.
- `src/pages/auth/` — halaman autentikasi.
- `src/components/` — komponen bersama; `src/components/ui/` berisi komponen UI.
- `src/lib/` — autentikasi klien, perhitungan payroll/fulfillment, generator PDF, dan utilitas.
- `src/hooks/` — React hooks.
- `server/routes/api/` — endpoint Nitro, termasuk autentikasi, bootstrap data, dan mutasi data.
- `server/utils/` — koneksi Neon (`db.ts`), autentikasi/session (`local-auth.ts`), pemeriksaan skema (`schema.ts`), proyeksi kolom (`projections.ts`), pembatas login (`rate-limit.ts`).
- `server/middleware/` — middleware server.
- `database/migrations/` — migrasi PostgreSQL. Jalankan migrasi yang diperlukan pada Neon sebelum deploy versi kode yang menggunakannya.
- `database/run-migrations.mjs` — runner migrasi idempoten (`--status`, `--dry-run` untuk baca-saja).
- `database/dump-baseline.mjs` — pembangkit ulang `000_baseline_schema.sql` dari skema live (read-only).
- `scripts/verify-payroll.mts` — harness verifikasi rumus gaji memakai engine asli + data Neon live.
- `database/USERNAME_AUTH_SETUP.md` — panduan setup autentikasi username dan migrasi.
- `public/` — aset statis, manifest PWA, ikon, service worker, dan dokumen publik.
- `vite.config.ts` — konfigurasi build Nitro untuk server; konfigurasi Pages (jika masih dipakai) terpisah.
- `.env.local` — konfigurasi lokal (jangan commit); `.env.example` berisi contoh nama variabel tanpa kredensial.
- `.output/` — hasil build, bersifat generated dan tidak untuk diedit atau disinkronkan sebagai source.

## Fitur Aplikasi

### Autentikasi dan hak akses

- Pendaftaran dan login memakai **username dan password**, tanpa email sebagai kredensial login.
- Sesi dikelola di server. Pengguna dapat mengganti password; Admin dapat mereset password karyawan dan memberikan password sementara.
- Aplikasi memisahkan tampilan dan aksi Admin dari Karyawan. Endpoint server tetap harus memeriksa sesi dan role.
- Akun karyawan ditautkan ke profil karyawan berdasarkan username.
- **Role antarmuka diambil dari sesi terverifikasi, bukan dari payload `/api/bootstrap`.** Sebelumnya role ikut gagal muat ketika bootstrap error, sehingga Admin turun ke tampilan Karyawan. Kegagalan muat data kini tampil sebagai layar error blocking dengan tombol coba ulang, bukan sebagai "tidak ada data".
- Login dibatasi 8 percobaan per 5 menit per kombinasi IP+username (429 + header `retry-after`), karena password minimal 6 karakter tanpa MFA maupun pemulihan email.

### Absensi karyawan

- Mengambil selfie dari kamera perangkat dan meminta lokasi GPS sebelum clock-in.
- Mengambil koordinat dan alamat lokasi; bila tersedia, pengguna dapat memilih kandidat alamat untuk keterangan absensi.
- Menyimpan jam serta timestamp clock-in/clock-out, foto, alamat, dan koordinat ke Neon.
- Setelah clock-in, status menjadi **Sedang Bekerja**, jam masuk dipertahankan, Clock In dinonaktifkan, dan Clock Out tersedia. Setelah clock-out, status menjadi **Selesai Kerja** sampai pergantian tanggal Jakarta.
- Pada tanggal baru tampilan harian kembali ke **Belum melakukan absensi** dengan jam `--:--`.
- Jika shift masih terbuka pada tanggal berikutnya, aplikasi meminta konfirmasi apakah karyawan masih lembur. Jawaban Ya meneruskan hitungan sampai clock-out; jawaban Tidak menandai lembur hari tersebut sebagai tidak dilanjutkan, sementara absensi tetap menunggu clock-out.
- Shift lintas tengah malam tetap melekat pada tanggal clock-in asal. Waktu dihitung dari timestamp, dan ringkasan admin menampilkan shift terbuka lintas hari.
- Karyawan dapat membuat dan membagikan bukti absensi bergambar yang mencantumkan identitas, waktu, lokasi, koordinat, serta waktu masuk/pulang.
- Karyawan dapat melihat ringkasan kehadiran dan akumulasi upah dari absensi yang sudah selesai.

### Jadwal kerja dan fulfillment

- Profil karyawan menyimpan hari kerja, jam mulai/selesai, dan durasi istirahat terjadwal.
- Setelah clock-out, aplikasi membandingkan durasi aktual dengan jam kerja terjadwal setelah istirahat.
- Jika fulfillment kurang, Admin dapat menyetujui pulang lebih awal dengan mencatat alasan/kebijakan perusahaan. Persetujuan dan identitas Admin disimpan bersama absensi.
- Karyawan dapat melihat status fulfillment, selisih durasi, serta catatan persetujuan.
- Karyawan dapat melihat nominal estimasi upah yang didapatkan setiap hari, update sampai tanggal terakhir hari pada bulan berjalan

### Administrasi karyawan (Admin)

- Menambah profil dengan username, nama, jabatan, kontak, informasi bank, gaji bulanan, insentif hari libur, jadwal, jam kerja, dan istirahat.
- Menonaktifkan karyawan yang tidak lagi bekerja. Akun login dicabut, sedangkan riwayat absensi dan payroll dipertahankan.
- Mereset password karyawan.
- Mencari/mengelola daftar karyawan dan meninjau status kehadiran serta fulfillment tim.
- Melihat ringkasan jumlah karyawan, kehadiran, shift berlangsung, pengajuan, dan total gaji pokok.
- Membuat report rekapitulasi gaji karyawan keseluruhan untuk diserahkan ke manajemen dalam format MD.
- Bisa melakukan adjustment jumlah nominal upah (menambah atau mengurangi nominal gaji), misalkan karena ada bonus, potongan pinjaman / kasbon / kas advance, dll. 

### Pengajuan

- Karyawan dapat mengirim pengajuan izin/cuti dengan tanggal dan catatan.
- Admin dapat meninjau lalu menyetujui atau menolak pengajuan.

### Penggajian dan laporan

- Payroll bulanan merangkum hari kerja tercatat, upah harian, lembur, insentif kerja Minggu/hari libur nasional, bonus, adjustment manual positif atau negatif, dan total.
- Upah harian dan lembur per jam baru dihitung untuk catatan yang sudah memiliki clock-in dan clock-out.
- **Rumus resmi:** gaji pokok adalah dasar. Upah harian = gaji pokok ÷ 26; upah lembur per jam = gaji pokok ÷ 173. Total = akumulasi upah harian berdasarkan hari kerja aktual + lembur berdasarkan jam + insentif hadir pada Minggu/hari libur nasional + bonus.
- **Kebijakan pembulatan (diputuskan 2026-11-30):** tarif dibulatkan untuk **ditampilkan**, sedangkan total dihitung dari tarif **tidak dibulatkan**; selisihnya muncul sebagai satu baris **"Pembulatan tarif"** di slip sehingga kolom slip tetap berjumlah persis ke total, namun 26 hari penuh tetap membayar persis gaji pokok. Selisih ini terukur ≤ Rp 12 untuk semua gaji pokok yang ada. Baris pembulatan bersifat penjelas — nilainya sudah termasuk dalam upah harian dan lembur, jadi **tidak** dijumlahkan lagi ke total.
- Komponen yang di-override tangan oleh Admin tidak menyumbang baris pembulatan.
- Layar karyawan ("Gaji Saya", breakdown per tanggal), tabel Admin, pratinjau slip, dan PDF memakai **satu engine yang sama** di `src/lib/payroll.ts`; tidak ada lagi rumus `/26` atau `/173` yang ditulis ulang di komponen.
- Admin dapat menyesuaikan opsi/komponen payroll per karyawan dan bulan, lalu menyimpan perhitungannya. Nilai divisor dan nominal divalidasi di server (Zod), bukan hanya di UI.
- Admin dapat memilih periode payroll, membuka rincian payroll karyawan, dan melihat rekap komponen serta total sebelum membuat laporan.
- Laporan rekap payroll bulanan dapat dibuat sebagai PDF untuk dibagikan kepada manajemen.
- Slip gaji per karyawan dapat dibuat sebagai PDF untuk dibagikan kepada karyawan.

### PWA dan antarmuka

- Aplikasi memiliki manifest, ikon, dan service worker untuk dukungan instalasi sebagai PWA.
- Antarmuka responsif untuk layar ponsel dan desktop, dengan navigasi berbeda sesuai role.

## Aturan Koding

1. Gunakan TypeScript untuk kode baru di `src/` dan `server/`; pertahankan tipe untuk payload API, model karyawan, absensi, dan hasil perhitungan.
2. Ikuti pola alias `@/` untuk import dari `src/`. Gunakan komponen UI yang sudah tersedia sebelum membuat pola UI baru.
3. Letakkan logika perhitungan payroll, fulfillment, dan waktu di `src/lib/` agar dapat digunakan ulang oleh halaman dan dokumen PDF. Jangan menggandakan rumus di komponen.
4. Akses database hanya dari endpoint/utilitas server. Jangan menaruh `DATABASE_URL`, kredensial, atau operasi SQL di bundle browser.
5. Semua tanggal absensi dan pergantian hari bisnis harus memakai zona waktu `Asia/Jakarta`. Simpan timestamp clock-in/clock-out absolut dan tanggal kerja asal agar shift lintas tengah malam tidak berpindah tanggal.
6. Endpoint server wajib memeriksa sesi dan role sesuai aksi, memvalidasi input, serta mengembalikan error HTTP yang sesuai. Jangan mengandalkan pembatasan UI sebagai kontrol akses.
7. Pertahankan pola autentikasi username/password lokal pada Nitro. Jangan mengaktifkan alur sign-in/sign-up berbasis email tanpa keputusan perubahan produk dan implementasi server/database yang sesuai.
8. Perubahan skema harus ditambahkan sebagai migrasi baru bernomor di `database/migrations/` dan dokumentasikan langkah penerapannya. Jangan mengubah database produksi secara implisit dari kode aplikasi.
9. Jangan mengedit `.output/` secara manual. Hasil tersebut dibuat ulang oleh build.
10. Jika mengubah routing/build, jaga konfigurasi root-domain untuk VPS/Nitro. GitHub Pages hanya dapat menyajikan frontend statis dan tidak menyediakan API Nitro.
11. **Cast di batas server, bukan menambal di klien.** Kolom `int8` (bigint) dikembalikan driver Neon sebagai *string*, dan kolom `date` dikembalikan sebagai `Date` tengah malam menurut zona waktu proses — keduanya diam-diam merusak uang (`+` menjadi konkatenasi; tanggal bergeser sehari bila server berjalan di barat UTC). Selalu sertakan `::float8` / `::text` pada proyeksi di `server/utils/projections.ts`.
12. **Jangan pernah menyimpulkan role dari payload data.** Role datang dari sesi (`session.data.user.role`). Kesalahan muat data tidak boleh mengubah siapa yang melihat tampilan Admin.
13. **Jam dan tanggal bisnis dibuat di PostgreSQL** (`NOW() AT TIME ZONE 'Asia/Jakarta'`), bukan dari clock perangkat. Klien hanya mengirim bukti (selfie, koordinat, alamat). Validasi input endpoint dengan Zod sebelum eksekusi SQL.
14. **Ubah skema lalu jalankan `npm run migrate`; jangan biarkan kode mendahului database.** `server/utils/schema.ts` memeriksa kolom yang dibutuhkan dan mengembalikan 507 yang menyebut migrasi tertunda — pertahankan perilaku itu agar kegagalan terbaca jelas.

## Status Terkini

### Selesai / sudah ada di source

- Autentikasi username dan password, session server, ganti password, dan alur reset admin.
- Integrasi Neon untuk profil, kehadiran, pengajuan, dan data payroll.
- Pengelolaan karyawan dan role admin/karyawan.
- Absensi dengan selfie dan lokasi GPS, clock-in dan clock-out, serta tampilan status kerja.
- Perhitungan upah harian setelah clock-out, lembur, insentif hari libur, bonus, dan adjustment.
- Persetujuan admin untuk fulfillment kurang/pulang lebih awal.
- Laporan payroll bulanan dan slip karyawan dalam PDF.
- Penanganan shift yang masih terbuka melewati tengah malam: konfirmasi lembur, penyimpanan tanggal shift asal, dan penghitungan durasi berdasarkan timestamp.
- Konfigurasi build lokal dan server Nitro untuk dijalankan di VPS.

### Perbaikan 2026-11-30 (halaman Admin + kebenaran angka gaji)

- **Akar masalah halaman Admin tampak seperti halaman Karyawan:** `bootstrap.get.ts` memilih kolom migrasi 003 (`clock_in_at`, `clock_out_at`, `overtime_status`, `overtime_confirmed_date`) yang **belum ada di database**, sehingga `/api/bootstrap` mengembalikan 500; `Index.tsx` melempar error sebelum `setRole(...)`, dan role tetap memakai default `"Karyawan"`. Markup Admin tidak rusak — markup itu tidak pernah sempat dirender.
- Role kini diambil dari sesi terverifikasi; kegagalan muat data menjadi layar error blocking berisi pesan server + tombol coba ulang.
- `server/utils/schema.ts` mendeteksi kolom hilang dan mengembalikan 507 yang menyebut migrasi tertunda (teruji menghasilkan tepat keempat kolom 003).
- **Bug konkatenasi uang** (`Rp 65.000.006.200.000.349…`): kolom `int8` dikirim driver sebagai *string* sehingga `+` menyusun angka. Diperbaiki di batas server lewat `::float8`. Terbukti: total gaji pokok = **Rp 18.799.996** (3 aktif) / **Rp 31.499.996** (semua).
- **Bug geser satu hari `work_date`**: tanggal bergeser mundur sehari bila proses berjalan barat dari UTC, sehingga localhost (WIB) dan VPS (UTC) tidak pernah cocok; insentif Minggu hilang dan absensi Desember masuk slip November. Diperbaiki lewat `::text`. Terbukti identik pada `TZ=UTC` dan `TZ=Asia/Jakarta`.
- Kebijakan pembulatan tarif diterapkan di `src/lib/payroll.ts` dan diprint pada slip PDF serta pratinjau.
- Rumus `/26` dan `/173` yang ditulis ulang di `Index.tsx` dihapus; semua layar memakai engine yang sama.
- "Gaji Saya" ter-scope ke bulan Jakarta berjalan (sebelumnya menjumlahkan seluruh bulan lalu menambah bonus bulan ini di atasnya).
- Queue persetujuan pulang awal memakai `work_date` shift asal, bukan `today`, sehingga shift lembur lintas tengah malam kini muncul dan dapat disetujui.
- Pengajuan izin/cuti disaring dengan `employeeId`, bukan nama (dua karyawan bernama sama sebelumnya saling melihat pengajuannya).
- Jam dan tanggal absensi dicap di PostgreSQL (`NOW() AT TIME ZONE 'Asia/Jakarta'`); klien hanya mengirim selfie/koordinat/alamat. Clock-out tidak bisa lagi menghapus `clock_in`/`photo`/`location`/`coords`.
- Guard shift terbuka: clock-in ditolak selama ada shift belum ditutup, mencegah catatan yatim yang tidak dapat ditutup lewat UI.
- Seluruh payload `/api/data` divalidasi Zod; divisor dijepit di server; `approve-request` kini 404 untuk id yang tidak ada (sebelumnya `{ok:true}`).
- Service worker berhenti meng-cache `/api/*` (sebelumnya menyimpan seluruh gaji + selfie base64 ke CacheStorage offline).
- `supabase_psswd.txt` dilepas dari pelacakan git; token setup Admin asli pada `.env.example` diganti placeholder; workflow GitHub Pages dan `vercel.json` dihapus karena menerbitkan build tanpa Nitro.
- Ditambahkan: `000_baseline_schema.sql` (business tables yang sebelumnya tidak didefinisikan di repo mana pun), `database/run-migrations.mjs`, `tsconfig.server.json` (server sebelumnya **nol** cakupan typecheck), `npm run verify:payroll`, rate-limit login, dan pembersihan sesi kedaluwarsa.

### Migrasi: sudah diterapkan (2026-11-30), blocker lama teratasi

- **`003_overnight_attendance.sql` sudah diterapkan pada database Neon.** Empat kolom (`clock_in_at`, `clock_out_at`, `overtime_status`, `overtime_confirmed_date`) kini ada; jumlah kolom `attendance_records` berubah 11 → 15 dan total kolom terproyeksi 39 → 43. Data tetap utuh (3 baris absensi, 5 karyawan). `000`–`002` dicatat lewat `--adopt` (buku catatan saja, tanpa mengeksekusi ulang SQL-nya) karena database memang sudah memenuhinya.
- Teruji: keempat query `/api/bootstrap` mengembalikan baris sungguhan, guard skema melaporkan **nol** kolom hilang, dan handler Admin dipanggil in-process menghasilkan payload benar (role Admin, 5 karyawan, total gaji pokok Rp 18.799.996 / Rp 31.499.996, tanggal absensi tidak bergeser, karyawan hanya melihat barisnya sendiri).
- `npm run migrate:status` kini menyatakan *"Nothing to apply. Schema is up to date."*
- **Perbaikan pada runner:** `transaction()` driver HTTP menuntut tiap elemen berupa *query promise* hasil `sql`/`sql.query`, bukan objek `{ statement, params }` (itu bentuk driver websocket). Versi pertama runner salah pakai bentuk dan gagal sebelum mengirim SQL — tidak ada perubahan parsial yang terjadi. Selain itu `--status`/`--dry-run` pada versi pertama sempat membuat tabel `schema_migrations`; kini kedua mode itu benar-benar tanpa tulis.
- **Catatan operasi:** hasil pemeriksaan guard skema di-cache 60 detik per proses. Jika sebuah kolom ditambahkan setelah server berjalan, tunggu ≤60 detik atau restart server sebelum menyimpulkan migrasi gagal.
- Tetap diperlukan saat deploy VPS: pastikan `DATABASE_URL` benar (nilai boleh bersign kutip — `server/utils/db.ts` menormalisasinya), jalankan build Nitro terbaru, dan NGINX meneruskan `/api/*` ke proses Node.js.
- Uji manual yang belum dikerjakan: clock-in, tetap bekerja setelah tengah malam (Ya/Tidak), clock-out, serta reset tampilan setelah tanggal Jakarta berganti.

### Catatan keamanan (tindak lanjut manual)

- **Rotasi kredensial Neon.** Password `neondb_owner` ada di `supabase_psswd.txt` yang pernah ter-commit, dan sempat terpapar ke output alat saat audit lewat pesan error driver. Rotasi pada console Neon, lalu perbarui `DATABASE_URL` di VPS dan `.env.local`.
- **Riwayat git masih menyimpan file kredensial.** `supabase_psswd.txt` baru dilepas dari pelacakan; kontennya tetap ada di histori. Bersihkan dengan `git filter-repo --path supabase_psswd.txt --invert-paths` lalu paksa-push — destruktif bagi `origin/main`, jadi jangan dijalankan tanpa kesepakatan tim.
- Jangan mengaktifkan `NITRO_ADMIN_USERNAME` / `NITRO_ADMIN_SETUP_TOKEN` setelah Admin pertama terbentuk.

### Catatan deployment

Aplikasi memerlukan backend Nitro untuk autentikasi, session, dan akses Neon. Deployment GitHub Pages statis saja tidak dapat menangani endpoint tersebut. Gunakan VPS Node.js + NGINX (atau platform lain yang menjalankan Nitro) untuk aplikasi operasional. Workflow GitHub Pages dan `vercel.json` sudah dihapus dari repo karena keduanya menerbitkan/menyajikan aplikasi tanpa API Nitro.

## Done List 30-11-2026

Rekap lengkap pekerjaan sesi ini. Setiap butir di bawah **sudah diverifikasi**, bukan diasumsikan; bukti verifikasi ada di bagian "Gerbang verifikasi".

### Akar masalah yang terpecahkan

**Halaman Admin tampak seperti halaman Karyawan.** Markup Admin tidak pernah rusak — markup itu tidak sempat dirender. Rantai kegagalannya:

1. `bootstrap.get.ts` (versi lokal) memilih kolom migrasi 003 yang **belum ada di database**.
2. `/api/bootstrap` mengembalikan 500.
3. `Index.tsx:108` melempar error **sebelum** `setRole(...)` di baris 111.
4. `role` tetap default `"Karyawan"` dari baris 24 — satu-satunya sumber role selain bootstrap.
5. Nav Admin (`:295`) dan blok `:338`, `:346`–`:349` hilang; kartu absensi karyawan (`:339`) justru tampil untuk Admin.

**Kesalahan desain yang mendasarinya:** role disimpulkan dari *payload data*, padahal sesi sudah membawanya (`local-auth.ts` memilih `u.role`). Akibatnya setiap kegagalan muat data menurunkan Admin jadi karyawan, dan `setDataLoaded(true)` di `.catch` menyembunyikannya di balik toast yang hilang dalam 3,4 detik.

**Angka gaji salah (`Rp 65.000.006.200.000.349…`).** Kolom `int8` (`monthly_salary`, `holiday_incentive`, `id`, `employee_id`) dikirim driver Neon sebagai *string* untuk menjaga presisi, sehingga `+` menyusun angka alih-alih menjumlah. Terpisah dari itu, kolom `date` (`work_date`, `request_date`, `overtime_confirmed_date`) dimaterialisasi sebagai `Date` tengah malam **menurut zona waktu proses** — bila server berjalan barat dari UTC, tanggal bergeser mundur sehari: insentif Minggu hilang dan absensi Desember masuk slip November. Bug kedua ini diam-diam membuat localhost (WIB) dan VPS (UTC) tidak pernah cocok.

### Berhasil dikerjakan

**Fase 1 — memulihkan halaman Admin**

- Role diambil dari sesi terverifikasi (`session.data.user.role`), bukan payload bootstrap.
- Kegagalan muat data menjadi **layar error blocking** berisi pesan server + tombol coba ulang, bukan tampilan "tidak ada data".
- `server/utils/schema.ts` mendeteksi kolom hilang dan mengembalikan **507** yang menyebut migrasi tertunda secara eksplisit (sebelumnya 500 tanpa penjelasan).

**Fase 2 — kebenaran uang, diperbaiki di batas server**

- Cast `::float8` dan `::text` pada `server/utils/projections.ts` (dipakai bersama oleh bootstrap dan data). Satu perubahan ini mematikan **kedua** bug uang sekaligus, dan tambalan `Number()` di klien tidak lagi menjadi satu-satunya pertahanan.
- Kebijakan pembulatan yang diputuskan hari ini diterapkan di `src/lib/payroll.ts`: tarif dibulatkan untuk **ditampilkan**, total dihitung dari tarif **tidak dibulatkan**, selisihnya menjadi satu baris **"Pembulatan tarif"** pada slip PDF dan kedua pratinjau. 26 hari penuh tetap membayar persis gaji pokok.
- Rumus `/26` dan `/173` yang ditulis ulang di `Index.tsx` dihapus. Layar karyawan, tabel Admin, pratinjau slip, dan PDF kini memanggil **satu engine yang sama** (AGENTS.md aturan 3).

**Fase 3 — lubang kebenaran lain**

- "Gaji Saya" ter-scope ke bulan Jakarta berjalan (sebelumnya menjumlahkan seluruh bulan, lalu menambah bonus bulan ini di atasnya).
- Queue dan dialog persetujuan pulang awal memakai `work_date` shift asal, bukan `today` — shift lembur lintas tengah malam kini muncul dan bisa disetujui (sebelumnya 404).
- Pengajuan izin/cuti disaring dengan `employeeId`, bukan nama.
- Jam dan tanggal absensi dicap PostgreSQL (`NOW() AT TIME ZONE 'Asia/Jakarta'`); klien hanya mengirim selfie/koordinat/alamat.
- Clock-out tidak bisa lagi menghapus `clock_in`/`photo`/`location`/`coords`.
- Guard shift terbuka: clock-in ditolak selama ada shift belum ditutup.
- Seluruh payload `/api/data` divalidasi Zod; divisor dijepit server-side; `approve-request` kini 404 untuk id yang tidak ada.
- Parser jam menerima bentuk lama berpemisah titik ("21.20", "4.33") yang dulu menghasilkan menit salah.

**Fase 4 — penahanan & reproduktibilitas**

- Service worker berhenti meng-cache `/api/*` — sebelumnya menyimpan seluruh gaji + selfie base64 ke CacheStorage offline.
- `supabase_psswd.txt` dilepas dari pelacakan git; token setup Admin asli di `.env.example` diganti placeholder.
- Workflow GitHub Pages dan `vercel.json` dihapus: keduanya menerbitkan/menyajikan aplikasi **tanpa** API Nitro, bertentangan dengan aturan 10.
- `000_baseline_schema.sql` dibangkitkan dari skema live — empat business tables sebelumnya tidak didefinisikan di repo mana pun, sehingga tidak ada checkout yang bisa mereproduksi produksi.
- `database/run-migrations.mjs` (idempoten, per-migrasi dalam satu transaksi, `--status`/`--dry-run`/`--adopt`).
- `tsconfig.server.json` + `npm run typecheck` — server sebelumnya **nol** cakupan typecheck.
- Rate-limit login (8 percobaan / 5 menit per IP+username), pembersihan sesi kedaluwarsa, `no-unused-vars` diaktifkan kembali, E2E yang menguji UI sudah dihapus diperbaiki.

**Migrasi database (dieksekusi hari ini, dengan izin eksplisit)**

- `000`–`002` dicatat lewat `--adopt` (buku catatan saja, tanpa mengeksekusi ulang SQL).
- `003_overnight_attendance.sql` **diterapkan**: `attendance_records` 11 → 15 kolom; total kolom terproyeksi 39 → 43. Data utuh (5 karyawan, 3 baris absensi).
- `npm run migrate:status` kini menyatakan *"Nothing to apply. Schema is up to date."*

### Gerbang verifikasi (semuanya dijalankan, bukan diasumsikan)

| Gerbang | Hasil |
|---|---|
| `npm run typecheck` (app **dan** server) | exit 0 |
| `npx eslint src/pages src/lib server database` | exit 0, **0 error** (1 warning deps effect yang disengaja) |
| `npx vite build` | exit 0 |
| `npm run verify:payroll` | exit 0 — **ALL CHECKS PASSED** (16 pemeriksaan, 0 gagal) |
| `node database/run-migrations.mjs --status` | *"Nothing to apply"* |
| Keempat query bootstrap vs Neon live | 5 / 3 / 0 / 0 baris, tanpa error |
| Guard skema | **nol** kolom hilang |
| Handler Admin dipanggil in-process | **13/13 PASS** |
| Server hasil build di `:8099` | `/` 200, `/api/bootstrap` **401 (bukan 507)** |

Harness `scripts/verify-payroll.mts` mengimpor **engine asli** dari `src/lib/payroll.ts` dan **proyeksi asli** dari `server/utils/projections.ts`, lalu dijalankan pada **dua zona waktu** (`TZ=UTC` dan `TZ=Asia/Jakarta`) dengan hasil byte-identical — bukti langsung bahwa bug geser-tanggal tidak bisa kembali tanpa terdeteksi.

Angka terverifikasi: total gaji pokok **Rp 18.799.996** (3 aktif) / **Rp 31.499.996** (semua); Joni → harian **250.000**, lembur **37.572**/jam, 1 hari + 1 jam = **287.572**; 26 hari penuh = persis gaji pokok untuk kelima gaji; `|Pembulatan tarif| ≤ Rp 12` pada semua kombinasi hari×jam.

### Koreksi atas kesalahan saya sendiri dalam sesi ini

Dicatat di sini agar tidak diulang dan tidak disalahartikan sebagai kondisi proyek:

1. **`--status` awalnya tidak benar-benar baca-saja.** Runner mengeksekusi `CREATE TABLE IF NOT EXISTS schema_migrations` **sebelum** memeriksa flag, sehingga pemeriksaan "baca-saja" saya membuat tabel kosong di database live. Diperbaiki: `--status` dan `--dry-run` kini tidak menulis apa pun, termasuk tidak membuat tabel buku catatan.
2. **Salah pakai API `transaction()`.** Saya mengirim objek `{ statement, params }` — itu bentuk driver **websocket**, sedangkan driver HTTP menuntut *query promise* hasil `sql`/`sql.query` (divalidasi dengan `instanceof`). Versi pertama gagal sebelum mengirim SQL. Saya membaca sumber driver yang ter-minify untuk memastikan, bukan menebak. **Tidak ada perubahan parsial** yang terjadi — snapshot skema membuktikan masih 39 kolom dan tidak ada versi palsu tercatat.
3. **Klaim angka yang tidak dieksekusi.** Di awal sesi saya merekonstruksi angka konkatenasi dari screenshot dengan aritmetika 35-digit **di atas kertas**, dan salah menuliskan digit setelah `…349` (seharusnya `…349.999.673.000.008.000.000`). Mekanisme bug-nya tetap terbukti lewat eksekusi; semua klaim angka setelah itu dijalankan, tidak direkonstruksi.
4. **`MIGRATE_EXIT=0` pada run yang gagal** adalah exit code `tail`, bukan npm. Kode sebenarnya ditangkap dengan benar setelahnya.
5. **Klaim `"4.33"` → 243** saya sajikan sebagai bug aktif pada data live; ternyata ketiga baris live zero-padded (`"04.33"`) sehingga parser lama kebetulan membacanya benar (273). Bahayanya **latent**, bukan sedang terjadi. Harness kini menguncinya sebagai regression guard.
6. **Paparan kredensial.** Saat audit, pesan error driver Neon menampilkan `DATABASE_URL` lengkap termasuk password. Tidak bisa ditarik kembali; rotasi password tercatat sebagai tindak lanjut manual.




### Keputusan produk yang tercatat hari ini

- **Rumus resmi**: gaji pokok sebagai dasar. Upah harian = gaji pokok ÷ 26; lembur per jam = gaji pokok ÷ 173. Total = akumulasi upah harian berdasar hari kerja aktual + lembur berdasar jam + insentif hadir Minggu/hari libur nasional + bonus.
- **Pembulatan**: tarif dibulatkan untuk ditampilkan, total dihitung dari tarif tidak dibulatkan, selisihnya dijelaskan lewat satu baris "Pembulatan tarif". Baris itu **penjelas** — nilainya sudah termasuk dalam upah harian dan lembur, jadi **tidak** dijumlahkan lagi ke total. Komponen yang di-override tangan Admin tidak menyumbang baris ini.
- **Aturan koding 11–14** ditambahkan hari ini: cast di batas server (bukan tambal di klien); role hanya dari sesi; jam/tanggal bisnis dibuat PostgreSQL; migrasi mendahului kode.

### Kondisi akhir

Halaman Admin sudah benar dan angka gaji sudah bisa diaudit. Blocker migrasi yang menyebabkan gejala awal selesai hari ini. Yang tersisa adalah tindak lanjut kredensial (manual), uji manual alur absensi, keputusan ruang lingkup Petty Cash, dan pekerjaan performa/UX yang belum mendesak.





### Masih outstanding

**Tindak lanjut manusia (sengaja tidak saya kerjakan):**

- **Rotasi password `neondb_owner`** pada console Neon, lalu perbarui `DATABASE_URL` di VPS dan `.env.local`.
- **Pembersihan riwayat git.** `supabase_psswd.txt` baru dilepas dari pelacakan; kontennya tetap ada di histori. `git filter-repo --path supabase_psswd.txt --invert-paths` + paksa-push — destruktif bagi `origin/main`, perlu kesepakatan tim.
- **Uji manual alur absensi**: clock-in, tetap bekerja setelah tengah malam (Ya/Tidak), clock-out, reset tampilan saat tanggal Jakarta berganti.
- **Deploy VPS**: build Nitro terbaru + pastikan NGINX meneruskan `/api/*` ke proses Node.js.

**Ditemukan tapi belum diperbaiki (butuh keputusan produk):**

- **Shift yatim jane (employee 2) pada 2026-11-28.** Ia punya dua shift terbuka serentak; hanya yang terbaru terjangkau UI, jadi yang lama tidak bisa ditutup dan tidak pernah dibayar. Guard baru mencegah kasus serupa tetapi tidak menyembuhkan yang sudah ada. Yang bersangkutan `Nonaktif`, jadi dampaknya kecil. Perbaikan permanen: layar Admin daftar-shift-terbuka per karyawan.
- **Ketiga baris absensi ber-`clock_out` kosong**, sehingga semua slip saat ini menghitung 0 hari / Rp 0. Benar menurut aturan (upah dihitung setelah clock-out), tapi perlu dikonfirmasi apakah ini diinginkan untuk shift terbuka lintas malam.
- **Modul Petty Cash / Kasbon** sesuai dokumen referensi (No · Tanggal · Jenis Pengeluaran · Keterangan · Cash In/Out · Saldo awal · Total · Balance · Reported by · Periode) **belum ada sama sekali**. AGENTS.md baru menyebut kasbon sebagai angka `adjustment` payroll. Ruang lingkupnya belum diputuskan.
- **Performa bootstrap**: masih mengirim `photo` base64 setiap 15 detik. Untuk Admin dengan ~20 karyawan × 22 hari × 100–300 KB, itu puluhan MB per menit pada egress Neon. Arah perbaikan: buang `photo` dari bootstrap, batasi rentang absensi, ganti polling dengan TanStack Query + ETag.
- **Ukuran bundle**: 449 KB client dalam satu chunk; tab sebaiknya di-lazy-load.
- **A11y/UX**: enam modal buatan sendiri melewati shadcn `Dialog`/`AlertDialog` (tanpa focus trap, ESC, `aria-modal`); `window.alert`/`window.confirm` untuk reset password dan nonaktifkan karyawan; tombol Bell dan chip role tidak berfungsi; tiga mekanisme toast bersaing (`use-toast`, `sonner`, state `message`) dengan dua Toaster dipasang bersamaan di `App.tsx`.
- **`employees.auth_user_id` (UNIQUE)** sisa era Neon Auth: tidak dipakai kode mana pun dan tidak ada di migrasi sebelum `000`. Kandidat untuk di-drop setelah konfirmasi.
- **`app_users`** ada di database tetapi tidak direferensikan kode mana pun.
- **Strict mode TypeScript `server/`** masih `false`; menaikkannya adalah pekerjaan terpisah.
- **Perhitungan Lembur** Perhitungan lembur harus diperiksa dan direvisi, lembur hanya dihitung jika fulfillment sudah terpenuhi. Jika saat absen pulang (clock out) dan belum memenuhi fulfillment jumlah jam kerja maka meskipun karyawan pulang di atas selesai jam kerja normal maka tidak otomatis dihitung lembur. Contohnya jika karyawan absen pulang jam 21:00 tetapi fulfillment belum terpenuhi (misalkan durasi kerja hanya 5 jam), maka karyawan ini tidak dihitung lembur. Jadi lembur baru dihitung jika fulfillment jam kerja terpenuhi dan ada kelebihan jam kerja saat absen pulang (clock out).
- **Fitur Edit Karyawan** Pada halaman role admin di menu Karyawan perlu disediakan tombol Edit (sekarang baru ada tombol reset sandi dan hapus). Edit karyawan ini akan membawa admin ke halaman form modal yang sama dengan form Tambah Karyawan. Berfungsi untuk setting ulang data karyawan. 
- **Fitur Reset Sandi** Memastikan kembali bahwa menu ini berfungsi, yaitu melakukan reset ke password default "123456".
- **Fitur Cetak Lembar Absensi Karyawan** Setiap karyawan bisa mencetak laporan absensi selama satu bulan penuh. Ini diperlukan jika karyawan ingin menyimpan sebagai dokumentasi lembar absensi setiap bulan. Lembar laporan dalam format PDF, berisi data tanggal, absen masuk, absen keluar, fulfillment / durasi jam kerja, jumlah jam lembur, status hari normal / libur.

**Catatan operasional:** hasil pemeriksaan guard skema di-cache 60 detik per proses. Setelah menambah kolom, tunggu ≤60 detik atau restart server sebelum menyimpulkan migrasi gagal.