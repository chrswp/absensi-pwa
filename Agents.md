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
- `server/utils/` — koneksi Neon dan utilitas autentikasi/session server.
- `server/middleware/` — middleware server.
- `database/migrations/` — migrasi PostgreSQL. Jalankan migrasi yang diperlukan pada Neon sebelum deploy versi kode yang menggunakannya.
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
- Admin dapat menyesuaikan opsi/komponen payroll per karyawan dan bulan, lalu menyimpan perhitungannya.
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

### Perlu dilakukan sebelum fitur terbaru aktif di database

- Jalankan migrasi `001_username_password_auth.sql`, `002_attendance_fulfillment.sql`, dan `003_overnight_attendance.sql` pada database Neon sesuai versi aplikasi yang digunakan. Migrasi 003 menambahkan timestamp dan status konfirmasi lembur.
- Pastikan VPS memiliki `DATABASE_URL` yang benar, menjalankan build Nitro terbaru, dan NGINX meneruskan `/api/*` ke proses Node.js.
- Lakukan uji manual alur clock-in, tetap bekerja setelah tengah malam (Ya/Tidak), clock-out, serta reset tampilan setelah tanggal Jakarta berganti.

### Catatan deployment

Aplikasi memerlukan backend Nitro untuk autentikasi, session, dan akses Neon. Deployment GitHub Pages statis saja tidak dapat menangani endpoint tersebut. Gunakan VPS Node.js + NGINX (atau platform lain yang menjalankan Nitro) untuk aplikasi operasional.
