# API Layanan Katalog & Peminjaman Buku — Perpusda Sulawesi Tengah

Proyek akhir (**Evaluasi Sub-CPMK 5 / Project Based Learning 2**) mata kuliah **Rekayasa API (F09252013)** Program Studi S1 Teknik Informatika, Universitas Tadulako oleh **Kelompok 4**.

Sistem ini menyediakan layanan **RESTful API (`/v1` & `/v2`)** dan **GraphQL (`/graphql`)** untuk pengelolaan koleksi buku umum serta koleksi deposit daerah pada **Dinas Perpustakaan dan Kearsipan Provinsi Sulawesi Tengah (Perpusda Sulteng)**, Jl. Bantilan, Kota Palu.

---
## 👥 Kelompok 4

| No | Nama Anggota | NIM |
| ----- | ----- | ----- |
| 1 | Moh Akbar Nusantara | F5512520037 |
| 2 | HUMAIRA ISLAMI RISYA ADAM | F5512510006 |
| 3 | BAGUS ALDY PUTRA | F5512510009 |
| 4 | ANDHIN ANGGRAINI BANTULU | F5512510010 |
| 5 | CUT SAFIRA | F5512510022 |

## 1. Spesifikasi Teknologi & Arsitektur

- **Runtime:** Node.js v22+ (minimal v20.6 untuk dukungan `--env-file` dan `--watch`).
- **Tanpa Framework:** Dibangun murni di atas core module `http`, `fs/promises`, `path`, `crypto`, `url`, `readline/promises`, serta global `fetch` dengan `AbortSignal.timeout(4000)`.
- **Dependency Tunggal:** Hanya menggunakan package resmi `graphql@16`.
- **Keamanan Berlapis (From Scratch):**
  1. **Lapis 1 (Identitas Aplikasi):** Validasi header `x-api-key` terhadap `data/kunci-api.json`.
  2. **Lapis 2 (Autentikasi Pengguna):** Password di-hash menggunakan `crypto.randomBytes(16)` (salt) + `crypto.scryptSync`, dibandingkan dengan `crypto.timingSafeEqual`, dan login menghasilkan **JWT `HS256`** (`HMAC-SHA256`) masa berlaku 1 jam (`3600` detik).
  3. **Lapis 3 (Otorisasi Role):** Pembagian hak akses ketat antara `admin` (Pustakawan) dan `member` (Pemustaka).
- **Integrasi 2 Public API dengan Resilience (Timeout & Fallback):**
  1. **Open Library API:** Memperkaya metadata bibliografi (`publisher`, `publishDate`, `numberOfPages`), menampilkan referensi eksternal saat pencarian ISBN belum tersedia di rak lokal (`openLibraryReference`), dan mengisi otomatis `author` serta `title` saat penambahan buku baru.
  2. **Nager.Date Public Holiday API:** Menampilkan status buka/tutup layanan perpustakaan hari ini (`serviceStatus`) dan menggeser otomatis tanggal jatuh tempo (`dueDate`) peminjaman buku apabila jatuh pada hari Minggu atau Libur Nasional Indonesia.

---

## 2. Struktur Direktori

```text
projek-api-kelompok-4/
├── data/
│   ├── buku.json                 # [COMMIT] Data awal koleksi buku Perpusda Sulteng
│   ├── peminjaman.json           # [COMMIT] Data transaksi peminjaman buku
│   ├── pengguna.json             # [IGNORE] Akun pengguna (salt + scrypt hash)
│   └── kunci-api.json            # [IGNORE] Daftar aplikasi client & x-api-key
├── buat-pengguna.js              # [COMMIT] CLI pendaftaran akun pengguna
├── client-konsol.js              # [COMMIT] Aplikasi client terminal interaktif
├── openapi.yaml                  # [COMMIT] Dokumentasi kontrak OpenAPI 3.0.3
├── postman_collection.json       # [COMMIT] Koleksi & Test Script Postman Runner
├── server.js                     # [COMMIT] Server utama REST v1/v2 + GraphQL
├── .env                          # [IGNORE] Konfigurasi PORT dan RAHASIA_TOKEN
├── .gitignore                    # [COMMIT] Pengabaian file rahasia & node_modules
├── package.json                  # [COMMIT] Konfigurasi proyek (hanya graphql@16)
└── README.md                     # [COMMIT] Panduan instalasi & penggunaan proyek
```

---

## 3. Persiapan File Lokal (Setelah `git clone`)

Demi keamanan, file `.env`, `data/kunci-api.json`, dan `data/pengguna.json` **tidak disertakan ke dalam repository Git**. Ikuti langkah berikut sebelum menyalakan server:

### Langkah 1 — Pasang Dependency
```bash
npm install
```

### Langkah 2 — Buat File `.env`
Buat file `.env` sejajar dengan `server.js`:
```env
RAHASIA_TOKEN=kunci-rahasia-perpusda-sulawesi-tengah-2026-aman
```

### Langkah 3 — Buat File `data/kunci-api.json`
Buat file `data/kunci-api.json`:
```json
[
  { "aplikasi": "Katalog Web Perpusda Sulteng", "kunci": "perpusda-sulteng-web-2026" },
  { "aplikasi": "Client Konsol Pemustaka", "kunci": "perpusda-konsol-7712" }
]
```

### Langkah 4 — Daftarkan Akun Pengguna lewat CLI (`data/pengguna.json`)
Jalankan perintah berikut pada terminal untuk membuat akun `admin` dan `member`:
```bash
node buat-pengguna.js pustakawan1 sulteng2026 admin "Pustakawan Utama Perpusda"
node buat-pengguna.js F5512520037 kaili2026 member "Moh Akbar Nusantara"
```

---

## 4. Menjalankan Server & Client Konsol

### Menjalankan Server Utama (Auto-Reload + `.env` Bawaan Node.js)
```bash
node --watch --env-file=.env server.js
```
Atau melalui npm script:
```bash
npm run dev
```

### Menjalankan Aplikasi Client Konsol
Buka terminal kedua dan jalankan:
```bash
node client-konsol.js
```

---

## 5. Daftar Versi API & Aturan Akses

### Kebijakan Versioning (`/v1` vs `/v2`)
- **Versi `/v1` (`Deprecated`):** Melayani `GET /v1/books` dan `GET /v1/books/:id` dengan struktur JSON *flat* (`stock` tunggal). Setiap response menyertakan header `Sunset: Wed, 30 Jun 2027 00:00:00 GMT` sebagai pemberitahuan bahwa `/v1` akan dihentikan pada **30 Juni 2027**.
- **Versi `/v2` (`Aktif`):** Membungkus daftar buku dengan `{ institution, serviceStatus, total, data }`, mengubah stok menjadi objek bersarang `inventory: { shelf, totalStock, availableStock }`, menyertakan `externalMetadata`, serta melayani transaksi peminjaman `/v2/loans`.
- **Root Endpoint Tanpa Versi:** `POST /login` dan `POST /graphql`.

### Matriks Keamanan Endpoint

| Endpoint / Operasi | `x-api-key` | Bearer Token | Role Diizinkan | Status Gagal |
| :--- | :---: | :---: | :--- | :--- |
| `POST /login` | Wajib | Tidak | Semua | `400`, `401`, `405` |
| `GET /v1/books`, `GET /v1/books/:id` | Wajib | Tidak | Semua | `400`, `401`, `404`, `405` |
| `GET /v2/books`, `GET /v2/books/:id` | Wajib | Tidak | Semua | `400`, `401`, `404`, `405` |
| `POST /v2/books`, `PUT /v2/books/:id`, `DELETE /v2/books/:id` | Wajib | Wajib | `admin` | `400`, `401`, `403`, `404`, `405` |
| `GET /v2/loans`, `POST /v2/loans`, `GET /v2/loans/:id` | Wajib | Wajib | `admin` & `member` (milik sendiri) | `400`, `401`, `403`, `404`, `405` |
| `PUT /v2/loans/:id`, `DELETE /v2/loans/:id` | Wajib | Wajib | `admin` | `400`, `401`, `403`, `404`, `405` |
| `POST /graphql` (Query `books`, `book`) | Wajib | Tidak | Semua | `401` (API Key), `errors` |
| `POST /graphql` (Query `loans`, `Book.loans`) | Wajib | Wajib | `admin` & `member` (milik sendiri) | Field `errors` (`401`) |
| `POST /graphql` (Mutation `createLoan`) | Wajib | Wajib | `admin` & `member` | Field `errors` (`401`) |
| `POST /graphql` (Mutation `addBook`) | Wajib | Wajib | `admin` | Field `errors` (`401`/`403`) |

---

## 6. Dokumentasi OpenAPI & Pengujian Otomatis Postman

1. **Validasi Swagger Editor:** Buka `https://editor.swagger.io`, salin seluruh isi `openapi.yaml` ke panel kiri, dan pastikan spesifikasi tampil bersih tanpa error.
2. **Postman Collection Runner:**
   - Buka Postman $\rightarrow$ klik **Import** $\rightarrow$ pilih file `postman_collection.json`.
   - Pastikan server telah berjalan di `http://localhost:3000` dengan data awal.
   - Buka folder **Pengujian Otomatis (Collection Runner)** $\rightarrow$ klik **Run**.
   - Seluruh skenario `TC1` hingga `TC10` berjalan berurutan dan bersifat *idempotent* (membersihkan kembali data uji pada akhir eksekusi sehingga dapat dijalankan berulang kali dengan hasil 100% lulus).