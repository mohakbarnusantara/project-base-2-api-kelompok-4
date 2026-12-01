console.log('HUMAIRA ISLAMI RISYA ADAM  || F5512510006');
console.log('BAGUS ALDY PUTRA           || F5512510009');
console.log('ANDHIN ANGGRAINI BANTULU   || F5512510010');
console.log('CUT SAFIRA                 || F5512510022');
console.log('MOH AKBAR NUSANTARA        || F5512520037');

const http = require('http');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

// ---------- konfigurasi & konstanta ----------
const PORT = 3000;
const RAHASIA_TOKEN = process.env.RAHASIA_TOKEN;
const MASA_TOKEN = 3600;
const TANGGAL_V1_BERAKHIR = '2027-06-30T00:00:00Z';
const NAMA_INSTITUSI = 'Dinas Perpustakaan dan Kearsipan Provinsi Sulawesi Tengah';

if (!RAHASIA_TOKEN) {
  console.error('RAHASIA_TOKEN belum diatur. Jalankan: node --watch --env-file=.env server.js');
  process.exit(1);
}

const FILE_BUKU = path.join(__dirname, 'data', 'buku.json');
const FILE_PEMINJAMAN = path.join(__dirname, 'data', 'peminjaman.json');
const FILE_PENGGUNA = path.join(__dirname, 'data', 'pengguna.json');
const FILE_KUNCI_API = path.join(__dirname, 'data', 'kunci-api.json');

console.log('==============================================================');
console.log('API Layanan Katalog & Peminjaman Buku — Perpusda Sulteng');
console.log('Kelompok 4 — Mata Kuliah Rekayasa API (F09252013)');
console.log('==============================================================');

// ---------- helper respons ----------
function kirimJSON(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function kirimError(res, statusCode, pesan) {
  kirimJSON(res, statusCode, { error: pesan });
}

// ---------- helper data ----------
async function bacaJsonArrayAman(lokasiFile, namaFileLog) {
  try {
    const isi = (await fs.readFile(lokasiFile, 'utf8')).trim();
    if (isi === '') {
      return [];
    }
    const data = JSON.parse(isi);
    return Array.isArray(data) ? data : [];
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.warn(`  [peringatan] File ${namaFileLog} belum tersedia di folder data/`);
      return [];
    }
    throw err;
  }
}

async function bacaDataBuku() {
  return bacaJsonArrayAman(FILE_BUKU, 'buku.json');
}

async function simpanDataBuku(data) {
  await fs.writeFile(FILE_BUKU, JSON.stringify(data, null, 2));
}

async function bacaDataPeminjaman() {
  return bacaJsonArrayAman(FILE_PEMINJAMAN, 'peminjaman.json');
}

async function simpanDataPeminjaman(data) {
  await fs.writeFile(FILE_PEMINJAMAN, JSON.stringify(data, null, 2));
}

async function bacaDataPengguna() {
  return bacaJsonArrayAman(FILE_PENGGUNA, 'pengguna.json');
}

async function bacaDataKunciApi() {
  return bacaJsonArrayAman(FILE_KUNCI_API, 'kunci-api.json');
}

// ---------- helper request & waktu ----------
function buatError(statusCode, pesan) {
  const err = new Error(pesan);
  err.statusCode = statusCode;
  return err;
}

function bacaBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      if (body.trim() === '') return resolve(null);
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(buatError(400, 'Body request bukan JSON yang valid'));
      }
    });
    req.on('error', reject);
  });
}

// ---------- helper request & waktu ----------
function normalisasiIsbn(isbn) {
  return String(isbn || '').replace(/[-\s]/g, '').trim().toUpperCase();
}

function tanggalHariIniWita() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function formatTanggalUtc(objekTanggal) {
  const tahun = objekTanggal.getUTCFullYear();
  const bulan = String(objekTanggal.getUTCMonth() + 1).padStart(2, '0');
  const hari = String(objekTanggal.getUTCDate()).padStart(2, '0');
  return `${tahun}-${bulan}-${hari}`;
}

// ---------- keamanan (Lapis 1: API Key, Lapis 2: JWT, Lapis 3: Role) ----------
async function periksaKunciApi(req) {
  const kunci = req.headers['x-api-key'];
  if (!kunci) {
    throw buatError(401, 'API key tidak disertakan. Kirim melalui header x-api-key');
  }

  const daftarKunci = await bacaDataKunciApi();
  const pemilik = daftarKunci.find((k) => (k.kunci || k.key) === kunci);
  if (!pemilik) {
    throw buatError(401, 'API key tidak dikenal');
  }
  return pemilik;
}

function bandingkanAman(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function passwordCocok(password, pengguna) {
  const hash = crypto.scryptSync(password, pengguna.salt, 32).toString('hex');
  return bandingkanAman(hash, pengguna.passwordHash);
}

function keBase64Url(data) {
  return Buffer.from(JSON.stringify(data)).toString('base64url');
}

function tandaTangan(teks) {
  return crypto.createHmac('sha256', RAHASIA_TOKEN).update(teks).digest('base64url');
}

function buatToken(pengguna) {
  const header = keBase64Url({ alg: 'HS256', typ: 'JWT' });
  const payload = keBase64Url({
    sub: String(pengguna.id),
    username: pengguna.username,
    fullName: pengguna.fullName || pengguna.username,
    role: pengguna.role,
    exp: Math.floor(Date.now() / 1000) + MASA_TOKEN
  });
  const ttd = tandaTangan(`${header}.${payload}`);
  return `${header}.${payload}.${ttd}`;
}

function bacaToken(token) {
  const bagian = token.split('.');
  if (bagian.length !== 3 || bagian.some((b) => b === '')) {
    throw buatError(401, 'Format token tidak valid');
  }

  const [header, payload, ttd] = bagian;
  if (!bandingkanAman(ttd, tandaTangan(`${header}.${payload}`))) {
    throw buatError(401, 'Tanda tangan token tidak cocok');
  }

  let isi;
  try {
    isi = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch (err) {
    throw buatError(401, 'Format payload token tidak valid');
  }

  if (typeof isi.exp !== 'number' || isi.exp < Math.floor(Date.now() / 1000)) {
    throw buatError(401, 'Token sudah kedaluwarsa, silakan login kembali');
  }
  return isi;
}

function bacaPengguna(req) {
  const nilai = req.headers['authorization'];
  if (!nilai) {
    return null;
  }
  if (!nilai.startsWith('Bearer ')) {
    throw buatError(401, 'Format header Authorization harus berupa Bearer <token>');
  }
  const token = nilai.slice(7).trim();
  if (!token) {
    throw buatError(401, 'Token Bearer tidak boleh kosong');
  }
  return bacaToken(token);
}

function wajibLogin(pengguna) {
  if (!pengguna) {
    throw buatError(401, 'Anda belum login. Kirim token melalui header Authorization');
  }
  return pengguna;
}

function wajibPeran(pengguna, daftarPeranDiizinkan) {
  wajibLogin(pengguna);
  if (!daftarPeranDiizinkan.includes(pengguna.role)) {
    throw buatError(403, `Role ${pengguna.role} tidak berhak melakukan tindakan ini`);
  }
  return pengguna;
}

// ---------- integrasi 2 public API dengan resilience ----------
async function ambilMetadataOpenLibrary(isbn) {
  const isbnBersih = normalisasiIsbn(isbn);
  const url = `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(isbnBersih)}&format=json&jscmd=data`;

  console.log(`  memanggil Open Library untuk ISBN: ${isbnBersih}`);

  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  } catch (err) {
    console.warn(`  [fallback Open Library] Network/timeout error: ${err.message}`);
    return {
      source: 'Open Library (Fallback)',
      found: false,
      isbn: isbnBersih,
      title: null,
      authors: [],
      publisher: null,
      publishDate: null,
      numberOfPages: null,
      infoUrl: null,
      note: `Fallback aktif: Open Library tidak dapat dihubungi (${err.message}). Menampilkan data katalog lokal Perpusda Sulteng`
    };
  }

  if (!res.ok) {
    console.warn(`  [fallback Open Library] HTTP error status ${res.status}`);
    return {
      source: 'Open Library (Fallback)',
      found: false,
      isbn: isbnBersih,
      title: null,
      authors: [],
      publisher: null,
      publishDate: null,
      numberOfPages: null,
      infoUrl: null,
      note: `Fallback aktif: Open Library menjawab dengan status ${res.status}. Menampilkan data katalog lokal Perpusda Sulteng`
    };
  }

  let data;
  try {
    data = await res.json();
  } catch (err) {
    return {
      source: 'Open Library (Fallback)',
      found: false,
      isbn: isbnBersih,
      title: null,
      authors: [],
      publisher: null,
      publishDate: null,
      numberOfPages: null,
      infoUrl: null,
      note: 'Fallback aktif: respons Open Library bukan JSON yang valid'
    };
  }

  const kunci = `ISBN:${isbnBersih}`;
  const info = data && data[kunci] ? data[kunci] : null;
  if (!info) {
    return {
      source: 'Open Library',
      found: false,
      isbn: isbnBersih,
      title: null,
      authors: [],
      publisher: null,
      publishDate: null,
      numberOfPages: null,
      infoUrl: null,
      note: 'ISBN belum terdaftar pada katalog publik Open Library (menggunakan metadata lokal Perpusda Sulteng)'
    };
  }

  const daftarPenulis = Array.isArray(info.authors)
    ? info.authors.map((a) => a.name).filter(Boolean)
    : [];
  const penerbit = Array.isArray(info.publishers) && info.publishers.length > 0
    ? info.publishers.map((p) => p.name).filter(Boolean).join(', ')
    : null;

  return {
    source: 'Open Library',
    found: true,
    isbn: isbnBersih,
    title: info.title || null,
    authors: daftarPenulis,
    publisher: penerbit,
    publishDate: info.publish_date || null,
    numberOfPages: typeof info.number_of_pages === 'number' ? info.number_of_pages : null,
    infoUrl: info.url || null,
    note: 'Metadata bibliografi berhasil diperkaya dari Open Library'
  };
}

async function cekHariLiburNager(tahun) {
  const url = `https://date.nager.at/api/v3/PublicHolidays/${tahun}/ID`;
  console.log(`  memanggil Nager.Date untuk kalender libur tahun: ${tahun}`);

  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  } catch (err) {
    console.warn(`  [fallback Nager.Date] Network/timeout error: ${err.message}`);
    return {
      berhasil: false,
      daftarLibur: [],
      catatanError: `Nager.Date tidak dapat dihubungi (${err.message})`
    };
  }

  if (!res.ok) {
    console.warn(`  [fallback Nager.Date] HTTP error status ${res.status}`);
    return {
      berhasil: false,
      daftarLibur: [],
      catatanError: `Nager.Date menjawab dengan status ${res.status}`
    };
  }

  try {
    const daftarLibur = await res.json();
    return {
      berhasil: true,
      daftarLibur: Array.isArray(daftarLibur) ? daftarLibur : [],
      catatanError: null
    };
  } catch (err) {
    return {
      berhasil: false,
      daftarLibur: [],
      catatanError: 'Respons Nager.Date bukan JSON yang valid'
    };
  }
}

async function statusLayananHariIni() {
  const tanggal = tanggalHariIniWita();
  const [tahun, bulan, hari] = tanggal.split('-').map(Number);
  const objekTanggal = new Date(Date.UTC(tahun, bulan - 1, hari));
  const hariMinggu = objekTanggal.getUTCDay() === 0;

  const hasilNager = await cekHariLiburNager(tahun);
  const liburHariIni = hasilNager.daftarLibur.find((h) => h.date === tanggal) || null;
  const hariLiburNasional = Boolean(liburHariIni);
  const buka = !hariMinggu && !hariLiburNasional;

  let catatan;
  if (!hasilNager.berhasil) {
    catatan = hariMinggu
      ? `Tutup layanan rutin hari Minggu (Fallback lokal aktif: ${hasilNager.catatanError})`
      : `Buka layanan berdasarkan jadwal lokal Senin-Sabtu (Fallback aktif: ${hasilNager.catatanError})`;
  } else if (hariLiburNasional) {
    catatan = `Tutup layanan karena Libur Nasional: ${liburHariIni.localName} (${liburHariIni.name})`;
  } else if (hariMinggu) {
    catatan = 'Tutup layanan rutin hari Minggu';
  } else {
    catatan = 'Buka layanan normal Perpusda Sulteng (08.00 - 16.00 WITA)';
  }

  return {
    date: tanggal,
    timezone: 'Asia/Makassar (WITA)',
    isOpen: buka,
    isSunday: hariMinggu,
    isNationalHoliday: hariLiburNasional,
    holidayName: liburHariIni ? liburHariIni.localName : null,
    source: hasilNager.berhasil ? 'Nager.Date Public Holiday API' : 'Fallback Kalender Lokal',
    note: catatan
  };
}

async function hitungJatuhTempoKerja(tanggalPinjam) {
  const [tahunAwal, bulanAwal, hariAwal] = tanggalPinjam.split('-').map(Number);
  const kandidat = new Date(Date.UTC(tahunAwal, bulanAwal - 1, hariAwal));
  kandidat.setUTCDate(kandidat.getUTCDate() + 7);

  const petaLiburTahun = new Map();
  let adaFallbackNager = false;
  let alasanFallback = '';

  async function ambilLiburTahun(thn) {
    if (!petaLiburTahun.has(thn)) {
      const hasil = await cekHariLiburNager(thn);
      if (!hasil.berhasil) {
        adaFallbackNager = true;
        alasanFallback = hasil.catatanError;
      }
      petaLiburTahun.set(thn, hasil.daftarLibur);
    }
    return petaLiburTahun.get(thn);
  }

  const alasanGeser = [];
  let batasIterasi = 30;

  while (batasIterasi > 0) {
    batasIterasi--;
    const tglStr = formatTanggalUtc(kandidat);
    const daftarLibur = await ambilLiburTahun(kandidat.getUTCFullYear());
    const libur = daftarLibur.find((h) => h.date === tglStr);
    const adalahMinggu = kandidat.getUTCDay() === 0;

    if (libur) {
      alasanGeser.push(`${tglStr} (${libur.localName})`);
      kandidat.setUTCDate(kandidat.getUTCDate() + 1);
      continue;
    }

    if (adalahMinggu) {
      alasanGeser.push(`${tglStr} (Hari Minggu)`);
      kandidat.setUTCDate(kandidat.getUTCDate() + 1);
      continue;
    }

    break;
  }

  const dueDate = formatTanggalUtc(kandidat);
  const holidayAdjusted = alasanGeser.length > 0;

  let holidayNote;
  if (holidayAdjusted && adaFallbackNager) {
    holidayNote = `Jatuh tempo digeser melewati ${alasanGeser.join(', ')} (Fallback lokal aktif: ${alasanFallback})`;
  } else if (holidayAdjusted) {
    holidayNote = `Jatuh tempo digeser otomatis karena melewati: ${alasanGeser.join(', ')}`;
  } else if (adaFallbackNager) {
    holidayNote = `Jatuh tempo dihitung dengan kalender lokal tanpa hari Minggu (Fallback aktif: ${alasanFallback})`;
  } else {
    holidayNote = 'Jatuh tempo jatuh pada hari layanan Perpusda Sulteng';
  }

  return {
    dueDate,
    holidayAdjusted,
    holidayNote
  };
}



// ---------- penerjemah bentuk versi (/v1 vs /v2) ----------
function bentukBukuV1(buku) {
  return {
    id: buku.id,
    isbn: buku.isbn,
    title: buku.title,
    author: buku.author,
    category: buku.category,
    stock: buku.availableStock
  };
}

// ---------- handler REST ----------
async function tanganiLogin(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return kirimError(res, 405, 'Endpoint /login hanya menerima method POST');
  }

  const input = await bacaBody(req);
  const lengkap = input !== null
    && typeof input === 'object'
    && !Array.isArray(input)
    && typeof input.username === 'string'
    && input.username.trim() !== ''
    && typeof input.password === 'string'
    && input.password !== '';

  if (!lengkap) {
    return kirimError(res, 400, 'Body harus memuat username dan password');
  }

  const daftarPengguna = await bacaDataPengguna();
  const pengguna = daftarPengguna.find((u) => u.username === input.username.trim());
  if (!pengguna || !passwordCocok(input.password, pengguna)) {
    return kirimError(res, 401, 'Username atau password salah');
  }

  kirimJSON(res, 200, {
    token: buatToken(pengguna),
    tokenType: 'Bearer',
    expiresIn: MASA_TOKEN
  });
}

// ---------- router ----------
async function router(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const segmen = url.pathname.split('/').filter(Boolean);

  const aplikasi = await periksaKunciApi(req);
  console.log(`  aplikasi: ${aplikasi.aplikasi || aplikasi.client}`);

  if (segmen[0] === 'login' && segmen.length === 1) {
    return tanganiLogin(req, res);
  }

  if (segmen[0] !== 'books' || segmen.length > 2) {
    return kirimError(res, 404, 'Endpoint tidak ditemukan');
  }

  const daftarBuku = await bacaDataBuku();

  if (segmen.length === 1) {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint /books`);
    }
    return kirimJSON(res, 200, daftarBuku.map(bentukBukuV1));
  }

  const id = Number(segmen[1]);
  if (!Number.isInteger(id) || id < 1) {
    return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint /books/:id`);
  }

  const buku = daftarBuku.find((b) => b.id === id);
  if (!buku) {
    return kirimError(res, 404, `Buku dengan id ${id} tidak ditemukan`);
  }

  return kirimJSON(res, 200, bentukBukuV1(buku));
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.url}`);
  try {
    await router(req, res);
  } catch (err) {
    if (err.statusCode) {
      return kirimError(res, err.statusCode, err.message);
    }
    console.error(err);
    kirimError(res, 500, 'Terjadi kesalahan pada server');
  }
});

server.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
});