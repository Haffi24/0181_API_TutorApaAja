# 0181_API_TutorApaAja

Backend REST API untuk aplikasi **TutorApaAja** berbasis **Node.js**, **Express.js**, dan **MySQL** dengan autentikasi **JWT** (Access Token & Refresh Token), unggah berkas lokal (`multer`), transaksi atomik pada proses pemesanan dan verifikasi, serta kontrol akses berbasis peran (`murid`, `tutor`, dan `admin`).

## Fitur Utama

- **Autentikasi & Otorisasi Peran:** Registrasi akun (`murid`/`tutor`), login, rotasi `access_token` lewat `refresh_token`, logout pencabutan token, dan proteksi peran pada setiap endpoint.
- **Profil & Berkas:** Pembaruan profil dan unggah foto profil (JPG/PNG maks 2 MB), serta pengelolaan sertifikat/dokumen pendukung tutor (PDF/JPG/PNG maks 5 MB).
- **Katalog & Verifikasi Tutor:** Pencarian tutor terverifikasi berdasarkan kategori keahlian, pengajuan ulang profil tutor yang ditolak, dan persetujuan/penolakan verifikasi oleh Admin.
- **Jadwal Ketersediaan:** CRUD slot jadwal tutor dengan validasi waktu lewat serta pencegahan bentrok jadwal (`409`).
- **Transaksi Booking & Pelepasan Slot:** Pencegahan *double booking* secara atomik (`FOR UPDATE`), alur `menunggu` -> `dikonfirmasi` -> `selesai`, serta pelepasan slot otomatis ke `tersedia` saat booking ditolak atau dibatalkan.
- **Pembayaran Simulasi & Ulasan:** Unggah dan unggah ulang bukti bayar (JPG/PNG maks 2 MB), verifikasi pembayaran oleh Admin, serta ulasan dan rating 1–5 untuk sesi yang telah selesai.
- **Panel Admin:** Ringkasan statistik dashboard beserta antrean tindakan, manajemen status aktif/nonaktif pengguna (mencabut `refresh_tokens` otomatis saat akun dinonaktifkan), dan moderasi kategori.

## Prasyarat

- **Node.js** versi **18 ke atas** (dibutuhkan oleh skrip `smokeTest.js` untuk `fetch`, `FormData`, dan `Blob` bawaan).
- **Laragon** (MySQL / MariaDB) dan **HeidiSQL** (atau klien MySQL lain).
- **Postman** untuk pengujian manual berbasis koleksi.

## Struktur Proyek

```text
0181_API_TutorApaAja/
├── postman/
│   ├── 0181_API_TutorApaAja.postman_collection.json
│   └── TutorApaAja.local.postman_environment.json
├── sql/
│   ├── schema.sql
│   └── seed_categories.sql
├── src/
│   ├── config/
│   │   ├── db.js
│   │   └── env.js
│   ├── controllers/
│   ├── middlewares/
│   │   ├── authMiddleware.js
│   │   ├── errorHandler.js
│   │   ├── securityMiddleware.js
│   │   └── uploadMiddleware.js
│   ├── routes/
│   │   ├── adminRoutes.js
│   │   ├── authRoutes.js
│   │   ├── bookingRoutes.js
│   │   ├── categoryRoutes.js
│   │   ├── paymentRoutes.js
│   │   ├── reviewRoutes.js
│   │   ├── scheduleRoutes.js
│   │   ├── tutorRoutes.js
│   │   └── userRoutes.js
│   ├── scripts/
│   │   ├── checkSyntax.js
│   │   ├── seedAdmin.js
│   │   ├── seedCategories.js
│   │   ├── seedDemo.js
│   │   └── smokeTest.js
│   └── server.js
├── uploads/
├── .env.example
├── package.json
└── README.md
```

## Panduan Instalasi & Setup Lokal

### 1. Pasang Dependensi

Buka PowerShell di folder proyek lalu jalankan:

```powershell
npm install
```

### 2. Siapkan Database MySQL di Laragon

1. Buka **Laragon**, lalu klik **Start All** (pastikan layanan MySQL aktif pada port `3306`).
2. Buka **HeidiSQL** (Database) dan koneksikan ke instance MySQL lokal (`localhost`, user `root`).
3. Jalankan isi file `sql/schema.sql` pada tab **Query** untuk membuat database `tutorapaaja_db` beserta seluruh tabelnya.

### 3. Konfigurasi File `.env`

Salin `.env.example` menjadi `.env`:

```powershell
Copy-Item .env.example .env
```

Isi variabel sesuai lingkungan lokal kamu:

| Variabel | Wajib | Default / Contoh | Keterangan |
| --- | :---: | --- | --- |
| `PORT` | Tidak | `3000` | Port HTTP server Express (`1`–`65535`). |
| `DB_HOST` | Ya | `localhost` | Host server MySQL. |
| `DB_PORT` | Tidak | `3306` | Port MySQL (`1`–`65535`). |
| `DB_USER` | Ya | `root` | Username MySQL. |
| `DB_PASSWORD` | Tidak | *(kosong)* | Password MySQL (boleh kosong untuk Laragon bawaan). |
| `DB_NAME` | Ya | `tutorapaaja_db` | Nama database. |
| `JWT_ACCESS_SECRET` | Ya | string acak kuat | Kunci penandatanganan Access Token. |
| `JWT_REFRESH_SECRET` | Ya | string acak kuat | Kunci penandatanganan Refresh Token. |
| `JWT_ACCESS_EXPIRES` | Tidak | `15m` | Masa berlaku Access Token. |
| `JWT_REFRESH_EXPIRES` | Tidak | `7d` | Masa berlaku Refresh Token. |
| `ADMIN_NAME` | Seed | `Admin TutorApaAja` | Nama akun admin awal untuk `seed:admin`. |
| `ADMIN_EMAIL` | Seed | email admin | Email akun admin awal untuk `seed:admin` & smoke test. |
| `ADMIN_PASSWORD` | Seed | min 8 karakter | Password akun admin awal untuk `seed:admin` & smoke test. |
| `DEMO_PASSWORD` | Seed | min 8 karakter | Password seluruh akun demo untuk `seed:demo`. |
| `CORS_ALLOWED_ORIGINS` | Tidak | *(kosong = semua)* | Daftar origin yang diizinkan, dipisah koma. |
| `JSON_BODY_LIMIT` | Tidak | `100kb` | Batas payload JSON & url-encoded (`b`/`kb`/`mb`). |
| `AUTH_RATE_LIMIT_WINDOW_MS` | Tidak | `900000` | Jendela waktu rate limiter `/auth` (ms). |
| `AUTH_RATE_LIMIT_MAX` | Tidak | `30` | Maksimum request `/auth` per IP dalam satu jendela. |
| `TRUST_PROXY` | Tidak | `false` | Aktifkan `true` bila server berjalan di belakang reverse proxy. |

### 4. Jalankan Seeding Data Awal

Seluruh skrip seed bersifat idempoten (aman dijalankan ulang tanpa duplikasi data).

```powershell
npm run seed:all
```

Atau jalankan satu per satu sesuai kebutuhan:

1. `npm run seed:admin` — membuat akun Admin awal dari `.env`.
2. `npm run seed:categories` — mengisi 10 kategori keahlian awal (alternatif SQL: jalankan `sql/seed_categories.sql` di HeidiSQL).
3. `npm run seed:demo` — mengisi 2 akun murid, 4 akun tutor (2 `terverifikasi`, 1 `menunggu`, 1 `ditolak`), dan 5 slot jadwal mendatang (H+1 s.d. H+3).

Akun demo yang dibuat oleh `seed:demo` (seluruh password mengikuti `DEMO_PASSWORD` di `.env`):

| Peran | Email | Status Tutor |
| --- | --- | --- |
| Murid | `murid1@tutorapaaja.test` | - |
| Murid | `murid2@tutorapaaja.test` | - |
| Tutor | `tutor.pemrograman@tutorapaaja.test` | `terverifikasi` (3 slot jadwal) |
| Tutor | `tutor.matematika@tutorapaaja.test` | `terverifikasi` (2 slot jadwal) |
| Tutor | `tutor.menunggu@tutorapaaja.test` | `menunggu` |
| Tutor | `tutor.ditolak@tutorapaaja.test` | `ditolak` |

### 5. Jalankan Server

```powershell
npm start
```

Untuk mode pengembangan dengan restart otomatis saat file berubah:

```powershell
npm run dev
```

Verifikasi server aktif di `http://localhost:3000/health` (status HTTP `200` dengan `database: "connected"`).

## Skrip NPM

| Perintah | Fungsi |
| --- | --- |
| `npm start` | Menjalankan server (`node src/server.js`). |
| `npm run dev` | Menjalankan server dalam mode pengembangan. |
| `npm run seed:admin` | Menjalankan seed akun admin awal. |
| `npm run seed:categories` | Menjalankan seed 10 kategori keahlian awal. |
| `npm run seed:demo` | Menjalankan seed akun demo dan slot jadwal. |
| `npm run seed:all` | Menjalankan ketiga skrip seed secara berurutan. |
| `npm run test:smoke` | Menjalankan smoke test otomatis end-to-end API. |
| `npm run check` | Memeriksa sintaks seluruh file `.js` di folder `src/`. |

## Daftar Endpoint API (51 Endpoint Unik)

Base URL lokal: `http://localhost:3000`. Endpoint non-publik mewajibkan header `Authorization: Bearer <access_token>`. File yang diunggah dapat diakses melalui jalur statis `/uploads/...`.

### 1. Health Check
| Method | Endpoint | Akses | Deskripsi |
| --- | --- | --- | --- |
| `GET` | `/` | Publik | Cek status dasar API. |
| `GET` | `/health` | Publik | Cek status server dan koneksi MySQL (`SELECT 1`). |

### 2. Autentikasi (`/auth`)
| Method | Endpoint | Akses | Deskripsi |
| --- | --- | --- | --- |
| `POST` | `/auth/register` | Publik | Registrasi akun `murid` atau `tutor`. |
| `POST` | `/auth/login` | Publik | Login dan menerima `access_token` & `refresh_token`. |
| `POST` | `/auth/refresh` | Publik | Memperbarui `access_token` memakai `refresh_token`. |
| `POST` | `/auth/logout` | Publik | Mencabut `refresh_token`. |

### 3. Profil Pengguna (`/users`)
| Method | Endpoint | Akses | Deskripsi |
| --- | --- | --- | --- |
| `GET` | `/users/me` | Login | Melihat profil pengguna yang sedang login. |
| `PUT` | `/users/me` | Login | Ubah `nama` & unggah `foto_profil` (`form-data`, JPG/PNG maks 2 MB). |

### 4. Kategori Keahlian (`/categories`)
| Method | Endpoint | Akses | Deskripsi |
| --- | --- | --- | --- |
| `GET` | `/categories` | Publik | Daftar kategori (mendukung `page`, `limit`, `search`). |
| `GET` | `/categories/:id` | Publik | Detail satu kategori. |
| `POST` | `/categories` | Admin | Tambah kategori baru. |
| `PUT` | `/categories/:id` | Admin | Perbarui kategori. |
| `DELETE` | `/categories/:id` | Admin | Hapus kategori (ditolak `409` jika masih dipakai tutor). |

### 5. Tutor (`/tutors`)
| Method | Endpoint | Akses | Deskripsi |
| --- | --- | --- | --- |
| `GET` | `/tutors` | Publik | Daftar & cari tutor terverifikasi (`page`, `limit`, `search`, `id_category`). |
| `GET` | `/tutors/:id` | Publik | Detail publik tutor terverifikasi & aktif. |
| `GET` | `/tutors/me` | Tutor | Melihat profil keahlian tutor sendiri. |
| `PUT` | `/tutors/me` | Tutor | Ubah profil keahlian (mendukung `ajukan_ulang: true` bila `ditolak`). |
| `POST` | `/tutors/me/resubmit` | Tutor | Ajukan ulang verifikasi setelah status `ditolak`. |
| `GET` | `/tutors/me/documents` | Tutor | Daftar sertifikat/dokumen milik tutor. |
| `POST` | `/tutors/me/documents` | Tutor | Unggah sertifikat (`form-data`: `nama_dokumen`, `sertifikat` PDF/JPG/PNG maks 5 MB). |
| `DELETE` | `/tutors/me/documents/:id` | Tutor | Hapus sertifikat milik tutor. |

### 6. Jadwal Ketersediaan (`/schedules`)
| Method | Endpoint | Akses | Deskripsi |
| --- | --- | --- | --- |
| `GET` | `/schedules/tutor/:id` | Publik | Daftar slot jadwal tersedia milik tutor. |
| `GET` | `/schedules/me` | Tutor | Daftar slot jadwal tutor sendiri (filter `status_slot`, `tanggal`). |
| `POST` | `/schedules` | Tutor | Tambah slot jadwal baru (validasi waktu lewat & bentrok `409`). |
| `PUT` | `/schedules/:id` | Tutor | Ubah slot jadwal. |
| `DELETE` | `/schedules/:id` | Tutor | Hapus slot jadwal (ditolak `409` bila memiliki booking). |

### 7. Booking (`/bookings`)
| Method | Endpoint | Akses | Deskripsi |
| --- | --- | --- | --- |
| `POST` | `/bookings` | Murid | Buat booking baru (mengunci slot & cegah *double booking*). |
| `GET` | `/bookings` | Murid / Tutor | Daftar booking (filter `status_booking`, `page`, `limit`). |
| `GET` | `/bookings/:id` | Pihak terkait | Detail satu booking. |
| `PATCH` | `/bookings/:id/confirm` | Tutor | Konfirmasi booking `menunggu`. |
| `PATCH` | `/bookings/:id/reject` | Tutor | Tolak booking `menunggu` (slot kembali `tersedia`). |
| `PATCH` | `/bookings/:id/cancel` | Murid | Batalkan booking `menunggu` (slot kembali `tersedia`). |
| `PATCH` | `/bookings/:id/complete` | Tutor | Tandai sesi `selesai` setelah pembayaran `terkonfirmasi`. |

### 8. Pembayaran Simulasi (`/payments`)
| Method | Endpoint | Akses | Deskripsi |
| --- | --- | --- | --- |
| `POST` | `/payments` | Murid | Kirim/unggah ulang bukti bayar (`form-data`: `id_booking`, `metode_simulasi`, `bukti_gambar` JPG/PNG maks 2 MB). |
| `GET` | `/payments` | Admin | Daftar pembayaran (filter `status_bayar`, `id_booking`, `id_tutor`, `id_murid`, `page`, `limit`). |
| `GET` | `/payments/booking/:id` | Pihak terkait | Detail pembayaran berdasarkan `id_booking`. |
| `GET` | `/payments/:id` | Admin / terkait | Detail satu pembayaran berdasarkan `id_payment`. |
| `PATCH` | `/payments/:id/confirm` | Admin | Konfirmasi pembayaran `menunggu`. |
| `PATCH` | `/payments/:id/reject` | Admin | Tolak pembayaran `menunggu` (murid dapat kirim ulang). |

### 9. Ulasan & Rating (`/reviews`)
| Method | Endpoint | Akses | Deskripsi |
| --- | --- | --- | --- |
| `POST` | `/reviews` | Murid | Kirim ulasan & rating (`1`–`5`) untuk booking `selesai`. |
| `GET` | `/reviews/tutor/:id` | Publik | Daftar ulasan & ringkasan rating rata-rata tutor. |
| `GET` | `/reviews/me` | Murid | Riwayat ulasan yang pernah dikirim murid. |
| `GET` | `/reviews/booking/:id` | Pihak terkait | Melihat ulasan berdasarkan `id_booking`. |

### 10. Admin (`/admin`)
Seluruh endpoint di bawah prefix `/admin` hanya dapat diakses oleh peran `admin`.

| Method | Endpoint | Deskripsi |
| --- | --- | --- |
| `GET` | `/admin/dashboard` | Statistik pengguna, tutor, kategori, booking, pembayaran, ulasan, dan `antrean_tindakan`. |
| `GET` | `/admin/tutors` | Daftar pengajuan verifikasi tutor (`status_verifikasi`, `search`, `page`, `limit` maks 20). |
| `GET` | `/admin/tutors/:id` | Detail pengajuan tutor beserta daftar dokumennya. |
| `PATCH` | `/admin/tutors/:id/approve` | Setujui pengajuan verifikasi tutor. |
| `PATCH` | `/admin/tutors/:id/reject` | Tolak pengajuan tutor beserta `alasan_penolakan` (maks 255 karakter). |
| `GET` | `/admin/users` | Daftar pengguna (`role`, `is_active`, `search`, `page`, `limit` maks 20). |
| `GET` | `/admin/users/:id` | Detail pengguna tanpa `password_hash`, disertai `tutor_profile` (bila tutor) & `aktif_refresh_tokens`. |
| `PATCH` | `/admin/users/:id/status` | Aktifkan/nonaktifkan akun (`is_active`). Menonaktifkan akun otomatis mencabut seluruh `refresh_tokens`. |

## Pengujian

### A. Smoke Test Otomatis End-to-End

1. Pastikan MySQL Laragon menyala, `sql/schema.sql` telah diimpor, serta `ADMIN_EMAIL` dan `ADMIN_PASSWORD` di `.env` sudah dibuat lewat `npm run seed:admin`.
2. Jalankan server di terminal pertama:
   ```powershell
   npm start
   ```
3. Jalankan smoke test di terminal kedua:
   ```powershell
   npm run test:smoke
   ```

Skrip memvalidasi alur inti dari `/health` sampai penonaktifan akun dan logout, lalu otomatis menghapus seluruh data uji dan file unggahan sementara setelah selesai.

### B. Pengujian Manual dengan Postman

1. Buka Postman -> **Import**, lalu pilih kedua file di folder `postman/`:
   - `0181_API_TutorApaAja.postman_collection.json` (55 request dalam 10 folder)
   - `TutorApaAja.local.postman_environment.json`
2. Aktifkan environment **TutorApaAja - Lokal**.
3. Isi variabel `admin_email`, `admin_password`, dan `demo_password` sesuai file `.env`.
4. Jalankan request login pada folder `02 - Autentikasi` agar token otomatis tersimpan di variabel environment.
5. Untuk request unggah berkas (`foto_profil`, `sertifikat`, `bukti_gambar`), pilih file lokal pada tab **Body -> form-data**.
6. Jalankan request sesuai skenario secara manual (hindari menekan **Run Collection** sekaligus karena koleksi memuat cabang alternatif seperti tolak, batal, dan hapus).

## Ringkasan Keamanan

- **Validasi Lingkungan & Penutupan Rapi:** Server memvalidasi variabel `.env` wajib saat *startup* dan menutup HTTP server serta koneksi pool MySQL secara teratur saat menerima `SIGINT`/`SIGTERM`.
- **Header Keamanan HTTP:** Menonaktifkan `X-Powered-By`, menerapkan `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `X-XSS-Protection: 0`, `Permissions-Policy`, `Cross-Origin-Resource-Policy: cross-origin` (agar aset `/uploads` tetap dapat dimuat lintas origin), serta `Strict-Transport-Security` pada koneksi HTTPS.
- **Proteksi Autentikasi:** Header `Cache-Control: no-store` dan `Pragma: no-cache` pada seluruh rute `/auth`, disertai *rate limiter* per IP (default 30 request per 15 menit) dengan respons `429 RATE_LIMIT_EXCEEDED`.
- **CORS & Batas Payload:** Pembatasan origin melalui `CORS_ALLOWED_ORIGINS` (permintaan tanpa header `Origin` seperti aplikasi Android, Postman, dan skrip tetap diizinkan), serta batas ukuran body JSON/url-encoded (`JSON_BODY_LIMIT`, default `100kb`) dengan respons `413 PAYLOAD_TOO_LARGE`.
- **Proteksi Data & Transaksi:** `password_hash` tidak pernah dikembalikan pada respons API, kueri SQL memakai parameterisasi (`?`), transaksi atomik `FOR UPDATE` mencegah *race condition*, dan kredensial sensitif dipisahkan di `.env`.

## Integrasi Aplikasi Android

Panduan lengkap format respons standar, kode error, diagram transisi status, serta catatan integrasi Retrofit (Base URL emulator `http://10.0.2.2:3000/`, header JWT, dan URL aset `/uploads/...`) tersedia di [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).