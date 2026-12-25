# Kontrak API — `0181_API_TutorApaAja`

Dokumen ini menjadi acuan kontrak data antara backend **`0181_API_TutorApaAja`** dan klien Android **`0181_TutorApaAja`** (Retrofit/OkHttp). Seluruh nama field, tipe data, kode status HTTP, dan otorisasi peran disusun mengikuti implementasi aktif di `src/routes/` dan `src/controllers/`.

---

## 1. Konvensi Umum

| Aspek | Ketentuan |
| --- | --- |
| **Base URL Lokal (PC / Postman)** | `http://localhost:3000` |
| **Base URL Emulator Android** | `http://10.0.2.2:3000` |
| **Format Request JSON** | `Content-Type: application/json` (batas bawaan `JSON_BODY_LIMIT=100kb`) |
| **Format Unggah Berkas** | `multipart/form-data` (ditangani oleh `multer`) |
| **Header Autentikasi** | `Authorization: Bearer <access_token>` |
| **Masa Berlaku Token (bawaan)** | Access Token `15m`, Refresh Token `7d` |
| **Akses Berkas Statis** | `GET /uploads/...` (menggunakan nilai `foto_profil`, `file_path`, atau `bukti_gambar`) |
| **Pagination** | Query `page` (bawaan `1`) dan `limit` (bawaan `20`, maksimum `20`) |
| **Format Tanggal & Jam** | Tanggal `YYYY-MM-DD`, Jam `HH:MM:SS` (input jadwal menerima `HH:MM` atau `HH:MM:SS`) |

> **Catatan klien Retrofit:** Kolom `available_schedules[].tanggal` pada `GET /tutors/:id` dan `tanggal` pada `GET /schedules/tutor/:idTutor` sama-sama memakai `DATE_FORMAT(..., '%Y-%m-%d')` (string murni `YYYY-MM-DD` tanpa konversi zona waktu) serta hanya menampilkan slot mendatang (`tanggal > CURDATE() OR (tanggal = CURDATE() AND jam_mulai > CURTIME())`).

---

## 2. Format Respons Standar

### 2.1 Respons Sukses (Objek Tunggal)

```json
{
  "success": true,
  "message": "Detail tutor berhasil diambil",
  "data": {}
}
```

### 2.2 Respons Sukses (Daftar dengan Pagination)

```json
{
  "success": true,
  "message": "Daftar tutor terverifikasi berhasil diambil",
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total_data": 2,
    "total_pages": 1
  }
}
```

### 2.3 Respons Sukses Khusus Ulasan Tutor (`GET /reviews/tutor/:idTutor`)

Menyertakan objek tambahan `summary`:

```json
{
  "success": true,
  "message": "Daftar ulasan tutor berhasil diambil",
  "summary": {
    "rata_rata_rating": 5,
    "jumlah_ulasan": 1
  },
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total_data": 1,
    "total_pages": 1
  }
}
```

### 2.4 Respons Gagal

```json
{
  "success": false,
  "message": "Pesan kesalahan dalam bahasa Indonesia"
}
```

Beberapa error dari middleware autentikasi dan keamanan menambahkan field `code`:

```json
{
  "success": false,
  "code": "RATE_LIMIT_EXCEEDED",
  "message": "Terlalu banyak permintaan autentikasi, silakan coba lagi beberapa saat lagi"
}
```

---

## 3. Kode Status HTTP & Kode Error

| HTTP Status | `code` (jika disertakan) | Penyebab Umum |
| :---: | --- | --- |
| `200` | — | Permintaan berhasil (`GET`, `PUT`, `PATCH`, `DELETE`, `POST /payments` unggah ulang). |
| `201` | — | Data baru berhasil dibuat (`register`, `categories`, `documents`, `schedules`, `bookings`, `payments` baru, `reviews`). |
| `400` | — | Validasi input gagal (ID tidak valid, format tanggal/jam salah, tarif `<= 0`, rating di luar `1–5`, alasan penolakan kosong, menonaktifkan akun admin sendiri, atau file wajib tidak dikirim). |
| `401` | `TOKEN_MISSING` (dan kode token lain dari `authMiddleware`) | Header `Authorization` tidak dikirim, token tidak valid/kedaluwarsa, atau `refresh_token` sudah dicabut/kedaluwarsa. |
| `403` | `ACCOUNT_INACTIVE` | Akun pengguna sedang dinonaktifkan (`is_active = 0`). |
| `403` | `CORS_NOT_ALLOWED` | Origin permintaan ditolak oleh daftar `CORS_ALLOWED_ORIGINS`. |
| `403` | — | Peran pengguna tidak memiliki hak akses atau mencoba mengakses data milik pengguna lain. |
| `404` | — | Resource tidak ditemukan (termasuk tutor belum `terverifikasi` atau nonaktif pada endpoint publik). |
| `409` | — | Konflik status bisnis (jadwal bentrok, slot sudah dipesan, double booking, kategori masih dipakai tutor, transisi status tidak sah, atau ulasan duplikat). |
| `413` | `PAYLOAD_TOO_LARGE` | Ukuran body JSON/url-encoded melewati batas `JSON_BODY_LIMIT`. |
| `429` | `RATE_LIMIT_EXCEEDED` | Batas permintaan `/auth` terlampaui (cek header `Retry-After` dan `X-RateLimit-*`). |
| `500` | — | Kesalahan internal server. |
| `503` | — | Koneksi database MySQL tidak tersedia pada `GET /health`. |

---

## 4. Aturan Unggah Berkas (`multipart/form-data`)

| Endpoint | Field File | Format Diizinkan | Maks. Ukuran | Field Teks Pendamping |
| --- | --- | --- | :---: | --- |
| `PUT /users/me` | `foto_profil` (opsional) | JPG, PNG | 2 MB | `nama` (maks. 100 karakter) |
| `POST /tutors/me/documents` | `sertifikat` (wajib) | PDF, JPG, PNG | 5 MB | `nama_dokumen` (wajib, maks. 150 karakter) |
| `POST /payments` | `bukti_gambar` (wajib) | JPG, PNG | 2 MB | `id_booking` (wajib), `metode_simulasi` (wajib, maks. 50 karakter) |

> **Catatan keamanan file:** Saat `PUT /users/me` atau `POST /payments` (unggah ulang dari status `ditolak`) berhasil diperbarui, berkas lama otomatis dihapus dari penyimpanan lokal.

---

## 5. Diagram & Matriks Transisi Status

### 5.1 Status Verifikasi Tutor (`tutor_profiles.status_verifikasi`)

```mermaid
stateDiagram-v2
    [*] --> menunggu : Registrasi role tutor
    menunggu --> terverifikasi : PATCH /admin/tutors/:id/approve
    menunggu --> ditolak : PATCH /admin/tutors/:id/reject (alasan wajib)
    ditolak --> menunggu : POST /tutors/me/resubmit atau PUT /tutors/me (ajukan_ulang=true)
```

| Status Awal | Status Tujuan | Aksi & Aktor | Syarat / Efek |
| --- | --- | --- | --- |
| *(baru)* | `menunggu` | `POST /auth/register` (`role: "tutor"`) | Tutor belum tampil di endpoint publik (`404` pada `GET /tutors/:id`). |
| `menunggu` | `terverifikasi` | `PATCH /admin/tutors/:id/approve` (Admin) | Akun aktif, kategori, latar belakang, deskripsi keahlian, dan tarif `> 0` wajib lengkap; `alasan_penolakan` direset ke `null`. |
| `menunggu` | `ditolak` | `PATCH /admin/tutors/:id/reject` (Admin) | `alasan_penolakan` wajib diisi (maks. 255 karakter). |
| `ditolak` | `menunggu` | `POST /tutors/me/resubmit` atau `PUT /tutors/me` (`ajukan_ulang: true`) (Tutor) | Profil wajib lengkap; `alasan_penolakan` direset ke `null`. |

### 5.2 Status Booking & Slot Jadwal (`bookings.status_booking` & `availability_schedules.status_slot`)

```mermaid
stateDiagram-v2
    [*] --> menunggu : POST /bookings (slot menjadi dipesan)
    menunggu --> dikonfirmasi : PATCH /bookings/:id/confirm (Tutor)
    menunggu --> ditolak : PATCH /bookings/:id/reject (Tutor, slot menjadi tersedia)
    menunggu --> dibatalkan : PATCH /bookings/:id/cancel (Murid, slot menjadi tersedia)
    dikonfirmasi --> selesai : PATCH /bookings/:id/complete (Tutor, bayar harus terkonfirmasi)
```

| Status Awal | Status Tujuan | Aksi & Aktor | Efek pada Slot Jadwal |
| --- | --- | --- | --- |
| *(baru)* | `menunggu` | `POST /bookings` (Murid) | `status_slot`: `tersedia` -> `dipesan` (atomik `FOR UPDATE`). |
| `menunggu` | `dikonfirmasi` | `PATCH /bookings/:id/confirm` (Tutor) | Tetap `dipesan`. |
| `menunggu` | `ditolak` | `PATCH /bookings/:id/reject` (Tutor) | `status_slot`: `dipesan` -> `tersedia` (bisa dipesan ulang). |
| `menunggu` | `dibatalkan` | `PATCH /bookings/:id/cancel` (Murid) | `status_slot`: `dipesan` -> `tersedia` (bisa dipesan ulang). |
| `dikonfirmasi` | `selesai` | `PATCH /bookings/:id/complete` (Tutor) | Tetap `dipesan`; **wajib** `status_bayar = "terkonfirmasi"`. |

### 5.3 Status Pembayaran Simulasi (`payments.status_bayar`)

```mermaid
stateDiagram-v2
    [*] --> belum_dibayar : Booking dikonfirmasi (belum ada baris di payments)
    belum_dibayar --> menunggu : POST /payments (Murid, status 201)
    menunggu --> terkonfirmasi : PATCH /payments/:id/confirm (Admin)
    menunggu --> ditolak : PATCH /payments/:id/reject (Admin)
    ditolak --> menunggu : POST /payments (Murid unggah ulang, status 200)
```

> Nilai `nominal` pada `payments` dan `biaya_sesi` pada `bookings` selalu diambil langsung dari database di sisi server, bukan dari payload klien.

---

## 6. Otorisasi & Contoh Payload per Modul

### 6.1 Health Check

* `GET /` (Publik) — status dasar server.
* `GET /health` (Publik) — cek koneksi MySQL.

```json
{
  "success": true,
  "message": "Server dan koneksi database berjalan normal",
  "data": {
    "status": "ok",
    "database": "connected",
    "uptime_seconds": 42,
    "timestamp": "2026-12-21T03:20:00.000Z"
  }
}
```

### 6.2 Autentikasi (`/auth`)

Seluruh endpoint di bawah `/auth` mengirim header `Cache-Control: no-store`, `Pragma: no-cache`, dan terkena *rate limiter* per IP.

* `POST /auth/register` (Publik)

```json
{
  "nama": "Budi Pratama",
  "email": "budi@tutorapaaja.test",
  "password": "PasswordKuat123!",
  "role": "murid"
}
```

* `POST /auth/login` (Publik)

Request:
```json
{
  "email": "tutor.pemrograman@tutorapaaja.test",
  "password": "PasswordDemo123!"
}
```

Respons (`200`):
```json
{
  "success": true,
  "message": "Login berhasil",
  "data": {
    "access_token": "<jwt_access_token>",
    "refresh_token": "<jwt_refresh_token>",
    "user": {
      "id_user": 3,
      "nama": "Raka Wijaya",
      "email": "tutor.pemrograman@tutorapaaja.test",
      "role": "tutor",
      "foto_profil": null,
      "is_active": 1,
      "tutor_profile": {
        "id_tutor": 1,
        "status_verifikasi": "terverifikasi"
      }
    }
  }
}
```

*(Field `tutor_profile` hanya hadir untuk akun berperan `tutor`.)*

* `POST /auth/refresh` (Publik): request `{ "refresh_token": "<token>" }` -> mengembalikan `data.access_token` baru.
* `POST /auth/logout` (Publik): request `{ "refresh_token": "<token>" }` -> mencabut token.

### 6.3 Profil Pengguna (`/users`)

* `GET /users/me` (Login: `murid`, `tutor`, `admin`).
* `PUT /users/me` (Login, `multipart/form-data`): `nama`, `foto_profil` (opsional, JPG/PNG maks. 2 MB).

### 6.4 Kategori Keahlian (`/categories`)

* `GET /categories?page=1&limit=20&search=` (Publik)
* `GET /categories/:id` (Publik)
* `POST /categories` (Admin) & `PUT /categories/:id` (Admin)

```json
{
  "nama_kategori": "Pemrograman",
  "deskripsi": "Pembelajaran algoritma, pengembangan web, aplikasi mobile, dan basis data."
}
```

* `DELETE /categories/:id` (Admin) — mengembalikan `409` jika masih digunakan oleh `tutor_profiles`.

### 6.5 Tutor (`/tutors`)

* `GET /tutors?page=1&limit=20&search=&id_category=` (Publik — hanya `terverifikasi` dan `is_active = 1`)

Contoh item di `data[]`:
```json
{
  "id_tutor": 1,
  "nama": "Raka Wijaya",
  "foto_profil": "/uploads/profiles/contoh.png",
  "id_category": 2,
  "nama_kategori": "Pemrograman",
  "deskripsi_keahlian": "Membimbing algoritma dasar, Node.js, Express.js, MySQL, dan Kotlin.",
  "tarif_per_sesi": 75000,
  "status_verifikasi": "terverifikasi",
  "rata_rata_rating": 5,
  "jumlah_ulasan": 1
}
```

* `GET /tutors/:id` (Publik) — menambahkan `latar_belakang`, `documents[]`, `available_schedules[]`, dan `reviews[]`. Tidak mengekspos `email` maupun `alasan_penolakan`.
* `GET /tutors/me` (Tutor) — menampilkan profil lengkap milik tutor sendiri termasuk `email`, `status_verifikasi`, `alasan_penolakan`, dan `documents[]`.
* `PUT /tutors/me` (Tutor)

```json
{
  "id_category": 2,
  "latar_belakang": "Lulusan Teknik Informatika dengan pengalaman 3 tahun.",
  "deskripsi_keahlian": "Node.js, Express.js, MySQL, REST API, dan Android Kotlin.",
  "tarif_per_sesi": 75000,
  "ajukan_ulang": false
}
```

* `POST /tutors/me/resubmit` (Tutor) — khusus `status_verifikasi = "ditolak"`.
* `GET /tutors/me/documents` (Tutor)
* `POST /tutors/me/documents` (Tutor, `multipart/form-data`): `nama_dokumen`, `sertifikat`.
* `DELETE /tutors/me/documents/:idDocument` (Tutor)

### 6.6 Jadwal Ketersediaan (`/schedules`)

* `GET /schedules/tutor/:idTutor` (Publik — hanya tutor `terverifikasi` & aktif; hanya slot `tersedia` mendatang).
* `GET /schedules/me?status_slot=&tanggal=` (Tutor — `status_slot`: `tersedia` | `dipesan`).
* `POST /schedules` (Tutor) & `PUT /schedules/:id` (Tutor — minimal 1 field)

```json
{
  "tanggal": "2026-12-26",
  "jam_mulai": "10:00",
  "jam_selesai": "11:30"
}
```

Contoh item respons:
```json
{
  "id_schedule": 6,
  "id_tutor": 1,
  "tanggal": "2026-12-26",
  "jam_mulai": "10:00:00",
  "jam_selesai": "11:30:00",
  "status_slot": "tersedia"
}
```

* `DELETE /schedules/:id` (Tutor) — mengembalikan `409` jika slot berstatus `dipesan` atau memiliki riwayat di `bookings`.

### 6.7 Booking (`/bookings`)

* `POST /bookings` (Murid)

```json
{
  "id_schedule": 6,
  "id_tutor": 1
}
```

*(Field `id_tutor` bersifat opsional; bila dikirim, server memverifikasi kecocokannya dengan pemilik slot.)*

* `GET /bookings?page=1&limit=20&status_booking=&id_tutor=&id_murid=` (Login: `murid` hanya miliknya, `tutor` hanya pesanan ke profilnya, `admin` seluruh data dan dapat memakai filter `id_tutor`/`id_murid`).
* `GET /bookings/:id` (Login: `murid` pemilik, `tutor` pemilik, atau `admin`).

Contoh objek `data` detail booking:
```json
{
  "id_booking": 10,
  "id_murid": 1,
  "nama_murid": "Budi Pratama",
  "foto_murid": null,
  "id_tutor": 1,
  "nama_tutor": "Raka Wijaya",
  "foto_tutor": null,
  "id_category": 2,
  "nama_kategori": "Pemrograman",
  "id_schedule": 6,
  "tanggal": "2026-12-26",
  "jam_mulai": "10:00:00",
  "jam_selesai": "11:30:00",
  "status_slot": "dipesan",
  "biaya_sesi": 75000,
  "status_booking": "dikonfirmasi",
  "created_at": "2026-12-21T03:20:00.000Z",
  "id_payment": 4,
  "nominal_bayar": 75000,
  "metode_simulasi": "Transfer Bank Simulasi",
  "bukti_gambar": "/uploads/payments/contoh.png",
  "status_bayar": "terkonfirmasi",
  "id_review": null,
  "rating": null,
  "komentar": null
}
```

* `PATCH /bookings/:id/confirm` (Tutor)
* `PATCH /bookings/:id/reject` (Tutor)
* `PATCH /bookings/:id/cancel` (Murid)
* `PATCH /bookings/:id/complete` (Tutor)

### 6.8 Pembayaran Simulasi (`/payments`)

* `POST /payments` (Murid, `multipart/form-data`): `id_booking`, `metode_simulasi`, `bukti_gambar`.
  * Mengembalikan `201` saat pengiriman pertama kali.
  * Mengembalikan `200` saat unggah ulang dari status `ditolak`.
  * Mengembalikan `409` bila status pembayaran sudah `menunggu` atau `terkonfirmasi`, atau bila booking belum `dikonfirmasi`.
* `GET /payments?page=1&limit=20&status_bayar=&id_booking=&id_tutor=&id_murid=` (Login: `murid` miliknya, `tutor` miliknya, `admin` seluruh data dengan filter ID opsional).
* `GET /payments/booking/:idBooking` (Login: `murid` pemilik, `tutor` pemilik, `admin`).
* `GET /payments/:id` (Login: `murid` pemilik, `tutor` pemilik, `admin`).

Contoh objek `data` pembayaran:
```json
{
  "id_payment": 4,
  "id_booking": 10,
  "nominal": 75000,
  "metode_simulasi": "Transfer Bank Simulasi",
  "bukti_gambar": "/uploads/payments/contoh.png",
  "status_bayar": "menunggu",
  "id_murid": 1,
  "nama_murid": "Budi Pratama",
  "id_tutor": 1,
  "nama_tutor": "Raka Wijaya",
  "nama_kategori": "Pemrograman",
  "tanggal": "2026-12-26",
  "jam_mulai": "10:00:00",
  "jam_selesai": "11:30:00",
  "biaya_sesi": 75000,
  "status_booking": "dikonfirmasi"
}
```

* `PATCH /payments/:id/confirm` (Admin)
* `PATCH /payments/:id/reject` (Admin)

### 6.9 Ulasan & Rating (`/reviews`)

* `POST /reviews` (Murid)

```json
{
  "id_booking": 10,
  "rating": 5,
  "komentar": "Penjelasan sangat jelas dan mudah diikuti."
}
```

*(Komentar bersifat opsional, maksimal 500 karakter; satu booking hanya dapat diulas satu kali.)*

* `GET /reviews/tutor/:idTutor?page=1&limit=20` (Publik — menyertakan `summary`).
* `GET /reviews/me?page=1&limit=20` (Login: `murid` melihat ulasan yang dikirim; `tutor` melihat ulasan yang diterima).
* `GET /reviews/booking/:idBooking` (Login: `murid` pemilik, `tutor` pemilik, `admin`).

### 6.10 Admin (`/admin`)

Seluruh endpoint di bawah `/admin` hanya mengizinkan peran `admin`.

* `GET /admin/dashboard`

```json
{
  "success": true,
  "message": "Ringkasan dashboard admin berhasil diambil",
  "data": {
    "users": { "total": 7, "murid": 2, "tutor": 4, "admin": 1, "aktif": 7, "nonaktif": 0 },
    "tutors": { "total": 4, "menunggu": 1, "terverifikasi": 2, "ditolak": 1 },
    "categories": { "total": 10 },
    "bookings": { "total": 0, "menunggu": 0, "dikonfirmasi": 0, "ditolak": 0, "dibatalkan": 0, "selesai": 0 },
    "payments": { "total": 0, "belum_dibayar": 0, "menunggu": 0, "terkonfirmasi": 0, "ditolak": 0, "total_nominal_terkonfirmasi": 0 },
    "reviews": { "total_ulasan": 0, "rata_rata_rating": 0 },
    "antrean_tindakan": { "verifikasi_tutor_menunggu": 1, "verifikasi_pembayaran_menunggu": 0 }
  }
}
```

* `GET /admin/tutors?status_verifikasi=&search=&page=1&limit=20` — antrean `menunggu` otomatis diurutkan paling atas.
* `GET /admin/tutors/:id` — detail profil tutor beserta array `documents[]`.
* `PATCH /admin/tutors/:id/approve`
* `PATCH /admin/tutors/:id/reject`

```json
{
  "alasan_penolakan": "Mohon lengkapi sertifikat atau portofolio keahlian Anda."
}
```

* `GET /admin/users?role=&is_active=&search=&page=1&limit=20`
* `GET /admin/users/:id` — tanpa `password_hash`; memuat `tutor_profile` (jika `role = "tutor"`) dan `aktif_refresh_tokens`.
* `PATCH /admin/users/:id/status`

```json
{
  "is_active": 0
}
```

Respons menyertakan `revoked_tokens` (jumlah refresh token aktif yang dicabut ketika `is_active` diubah ke `0`).

---

## 7. Catatan Integrasi Klien Android (Retrofit)

- **Base URL Emulator:** Gunakan `http://10.0.2.2:3000/` pada Retrofit (jangan `localhost`).
- **Base URL HP Fisik:** Gunakan IP lokal laptop satu jaringan Wi-Fi, contoh: `http://192.168.1.10:3000/`.
- **Cleartext HTTP:** Aktifkan `android:usesCleartextTraffic="true"` pada `AndroidManifest.xml` selama masih di lingkungan lokal HTTP.
- **Header Autentikasi:** Sisipkan `Authorization: Bearer <access_token>` melalui OkHttp `Interceptor` untuk endpoint terproteksi. Saat menerima `401`, lakukan *refresh* lewat `POST /auth/refresh` sebelum mengarahkan pengguna ke layar login.
- **Aset Gambar (`/uploads/...`):** Nilai `foto_profil`, `file_path`, dan `bukti_gambar` berupa *relative path*. Gabungkan dengan Base URL saat memuat gambar di Coil/Glide.