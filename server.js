console.log('HUMAIRA ISLAMI RISYA ADAM  || F5512510006');
console.log('BAGUS ALDY PUTRA           || F5512510009');
console.log('ANDHIN ANGGRAINI BANTULU   || F5512510010');
console.log('CUT SAFIRA                 || F5512510022');
console.log('MOH AKBAR NUSANTARA        || F5512520037');

const http = require('http');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { buildSchema, graphql } = require('graphql');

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

async function bentukBukuV2(buku) {
  const externalMetadata = await ambilMetadataOpenLibrary(buku.isbn);
  return {
    id: buku.id,
    isbn: buku.isbn,
    title: buku.title,
    author: buku.author,
    category: buku.category,
    inventory: {
      shelf: buku.shelf,
      totalStock: buku.totalStock,
      availableStock: buku.availableStock
    },
    externalMetadata: externalMetadata
  };
}

// ---------- logika bisnis buku ----------
async function siapkanDataBukuBersih(input, bukuLama = null) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw buatError(400, 'Body data buku harus berupa object JSON');
  }

  const objekInventory = input.inventory && typeof input.inventory === 'object' && !Array.isArray(input.inventory)
    ? input.inventory
    : null;

  const isbnMentah = typeof input.isbn === 'string' ? input.isbn.trim() : '';
  const kategoriMentah = typeof input.category === 'string' ? input.category.trim() : '';
  const rakMentah = objekInventory && typeof objekInventory.shelf === 'string'
    ? objekInventory.shelf.trim()
    : (typeof input.shelf === 'string' ? input.shelf.trim() : '');

  const totalStokMentah = objekInventory && objekInventory.totalStock !== undefined
    ? Number(objekInventory.totalStock)
    : Number(input.totalStock);

  const kurang = [];
  if (!isbnMentah) kurang.push('isbn');
  if (!kategoriMentah) kurang.push('category');
  if (!rakMentah) kurang.push('shelf');
  if (kurang.length > 0) {
    throw buatError(400, `Field wajib belum diisi: ${kurang.join(', ')}`);
  }

  const isbnBersih = normalisasiIsbn(isbnMentah);
  if (!/^[0-9]{9}[0-9X]$|^[0-9]{13}$/.test(isbnBersih)) {
    throw buatError(400, 'Format isbn tidak valid (gunakan ISBN-10 atau ISBN-13)');
  }

  if (!Number.isInteger(totalStokMentah) || totalStokMentah < 1) {
    throw buatError(400, 'totalStock harus berupa bilangan bulat positif minimal 1');
  }

  const judulManual = typeof input.title === 'string' ? input.title.trim() : '';
  const penulisManual = typeof input.author === 'string' ? input.author.trim() : '';

  let judulAkhir = judulManual;
  let penulisAkhir = penulisManual;

  if (!judulAkhir || !penulisAkhir) {
    const metadata = await ambilMetadataOpenLibrary(isbnBersih);
    if (!judulAkhir && metadata.found && metadata.title) {
      judulAkhir = metadata.title.trim();
    }
    if (!penulisAkhir && metadata.found && metadata.authors.length > 0) {
      penulisAkhir = metadata.authors.join(', ');
    }
  }

  if (!judulAkhir) {
    throw buatError(400, 'Judul buku (title) tidak ditemukan di Open Library dan wajib diisi secara manual');
  }
  if (!penulisAkhir) {
    penulisAkhir = bukuLama ? bukuLama.author : 'Penulis Tidak Diketahui';
  }

  const adaAvailableInput = (objekInventory && objekInventory.availableStock !== undefined)
    || input.availableStock !== undefined;

  let availableStockAkhir;
  if (adaAvailableInput) {
    availableStockAkhir = objekInventory && objekInventory.availableStock !== undefined
      ? Number(objekInventory.availableStock)
      : Number(input.availableStock);

    if (!Number.isInteger(availableStockAkhir) || availableStockAkhir < 0 || availableStockAkhir > totalStokMentah) {
      throw buatError(400, 'availableStock harus berupa bilangan bulat antara 0 hingga totalStock');
    }
  } else if (bukuLama) {
    const sedangDipinjam = Math.max(0, bukuLama.totalStock - bukuLama.availableStock);
    if (totalStokMentah < sedangDipinjam) {
      throw buatError(400, `totalStock tidak boleh lebih kecil dari jumlah buku yang sedang dipinjam (${sedangDipinjam})`);
    }
    availableStockAkhir = totalStokMentah - sedangDipinjam;
  } else {
    availableStockAkhir = totalStokMentah;
  }

  return {
    isbn: isbnBersih,
    title: judulAkhir,
    author: penulisAkhir,
    category: kategoriMentah,
    shelf: rakMentah,
    totalStock: totalStokMentah,
    availableStock: availableStockAkhir
  };
}

async function tambahDataBuku(input) {
  const bersih = await siapkanDataBukuBersih(input, null);
  const daftarBuku = await bacaDataBuku();
  const idBaru = daftarBuku.length === 0 ? 1 : Math.max(...daftarBuku.map((b) => b.id)) + 1;
  const bukuBaru = { id: idBaru, ...bersih };

  daftarBuku.push(bukuBaru);
  await simpanDataBuku(daftarBuku);
  return bukuBaru;
}

async function ubahDataBuku(id, input) {
  const daftarBuku = await bacaDataBuku();
  const index = daftarBuku.findIndex((b) => b.id === id);
  if (index === -1) {
    throw buatError(404, `Buku dengan id ${id} tidak ditemukan`);
  }

  const bersih = await siapkanDataBukuBersih(input, daftarBuku[index]);
  daftarBuku[index] = { id: id, ...bersih };
  await simpanDataBuku(daftarBuku);
  return daftarBuku[index];
}

async function hapusDataBuku(id) {
  const daftarBuku = await bacaDataBuku();
  const index = daftarBuku.findIndex((b) => b.id === id);
  if (index === -1) {
    throw buatError(404, `Buku dengan id ${id} tidak ditemukan`);
  }

  const daftarPeminjaman = await bacaDataPeminjaman();
  const masihDipinjam = daftarPeminjaman.some((p) => p.bookId === id && p.status === 'borrowed');
  if (masihDipinjam) {
    throw buatError(400, `Buku dengan id ${id} tidak dapat dihapus karena masih berstatus dipinjam`);
  }

  daftarBuku.splice(index, 1);
  await simpanDataBuku(daftarBuku);
}

// ---------- logika bisnis peminjaman ----------
async function tambahDataPeminjaman(input, pengguna) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw buatError(400, 'Body peminjaman harus berupa object JSON yang memuat bookId');
  }

  const bookId = Number(input.bookId);
  if (!Number.isInteger(bookId) || bookId < 1) {
    throw buatError(400, 'bookId harus berupa bilangan bulat positif');
  }

  const daftarBuku = await bacaDataBuku();
  const indexBuku = daftarBuku.findIndex((b) => b.id === bookId);
  if (indexBuku === -1) {
    throw buatError(404, `Buku dengan id ${bookId} tidak ditemukan`);
  }

  const buku = daftarBuku[indexBuku];
  if (buku.availableStock < 1) {
    throw buatError(400, `Stok buku "${buku.title}" sedang habis (availableStock: 0)`);
  }

  const borrowDate = tanggalHariIniWita();
  const infoJatuhTempo = await hitungJatuhTempoKerja(borrowDate);

  daftarBuku[indexBuku] = {
    ...buku,
    availableStock: buku.availableStock - 1
  };
  await simpanDataBuku(daftarBuku);

  const daftarPeminjaman = await bacaDataPeminjaman();
  const idBaru = daftarPeminjaman.length === 0 ? 1 : Math.max(...daftarPeminjaman.map((p) => p.id)) + 1;

  const peminjamanBaru = {
    id: idBaru,
    bookId: buku.id,
    userId: Number(pengguna.sub),
    borrowerName: pengguna.fullName || pengguna.username,
    borrowDate: borrowDate,
    dueDate: infoJatuhTempo.dueDate,
    holidayAdjusted: infoJatuhTempo.holidayAdjusted,
    holidayNote: infoJatuhTempo.holidayNote,
    status: 'borrowed'
  };

  daftarPeminjaman.push(peminjamanBaru);
  await simpanDataPeminjaman(daftarPeminjaman);
  return peminjamanBaru;
}

async function kembalikanDataPeminjaman(id, bodyOpsional) {
  if (bodyOpsional !== null && (typeof bodyOpsional !== 'object' || Array.isArray(bodyOpsional))) {
    throw buatError(400, 'Body pengembalian harus berupa object JSON');
  }

  const daftarPeminjaman = await bacaDataPeminjaman();
  const indexPinjam = daftarPeminjaman.findIndex((p) => p.id === id);
  if (indexPinjam === -1) {
    throw buatError(404, `Transaksi peminjaman dengan id ${id} tidak ditemukan`);
  }

  const pinjam = daftarPeminjaman[indexPinjam];
  if (pinjam.status === 'returned') {
    throw buatError(400, `Transaksi peminjaman dengan id ${id} sudah berstatus returned`);
  }

  const returnDate = bodyOpsional && typeof bodyOpsional.returnDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(bodyOpsional.returnDate)
    ? bodyOpsional.returnDate
    : tanggalHariIniWita();

  const daftarBuku = await bacaDataBuku();
  const indexBuku = daftarBuku.findIndex((b) => b.id === pinjam.bookId);
  if (indexBuku !== -1) {
    const buku = daftarBuku[indexBuku];
    daftarBuku[indexBuku] = {
      ...buku,
      availableStock: Math.min(buku.totalStock, buku.availableStock + 1)
    };
    await simpanDataBuku(daftarBuku);
  }

  daftarPeminjaman[indexPinjam] = {
    ...pinjam,
    returnDate: returnDate,
    status: 'returned'
  };
  await simpanDataPeminjaman(daftarPeminjaman);
  return daftarPeminjaman[indexPinjam];
}

async function hapusDataPeminjaman(id) {
  const daftarPeminjaman = await bacaDataPeminjaman();
  const indexPinjam = daftarPeminjaman.findIndex((p) => p.id === id);
  if (indexPinjam === -1) {
    throw buatError(404, `Transaksi peminjaman dengan id ${id} tidak ditemukan`);
  }

  const pinjam = daftarPeminjaman[indexPinjam];
  if (pinjam.status === 'borrowed') {
    const daftarBuku = await bacaDataBuku();
    const indexBuku = daftarBuku.findIndex((b) => b.id === pinjam.bookId);
    if (indexBuku !== -1) {
      const buku = daftarBuku[indexBuku];
      daftarBuku[indexBuku] = {
        ...buku,
        availableStock: Math.min(buku.totalStock, buku.availableStock + 1)
      };
      await simpanDataBuku(daftarBuku);
    }
  }

  daftarPeminjaman.splice(indexPinjam, 1);
  await simpanDataPeminjaman(daftarPeminjaman);
}

function saringKoleksiBuku(daftarBuku, { title, isbn, category }) {
  let hasil = daftarBuku;
  if (title) {
    const kataKunci = title.trim().toLowerCase();
    hasil = hasil.filter((b) => b.title.toLowerCase().includes(kataKunci));
  }
  if (isbn) {
    const targetIsbn = normalisasiIsbn(isbn);
    hasil = hasil.filter((b) => normalisasiIsbn(b.isbn) === targetIsbn);
  }
  if (category) {
    const targetKategori = category.trim().toLowerCase();
    hasil = hasil.filter((b) => b.category.toLowerCase().includes(targetKategori));
  }
  return hasil;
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

async function tanganiBukuV1(req, res, url, alamat) {
  if (alamat.length === 1) {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint /v1/books (versi lama hanya baca)`);
    }

    const daftarBuku = await bacaDataBuku();
    const tersaring = saringKoleksiBuku(daftarBuku, {
      title: url.searchParams.get('title'),
      isbn: url.searchParams.get('isbn'),
      category: url.searchParams.get('category')
    });
    return kirimJSON(res, 200, tersaring.map(bentukBukuV1));
  }

  const id = Number(alamat[1]);
  if (!Number.isInteger(id) || id < 1) {
    return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint /v1/books/:id`);
  }

  const daftarBuku = await bacaDataBuku();
  const buku = daftarBuku.find((b) => b.id === id);
  if (!buku) {
    return kirimError(res, 404, `Buku dengan id ${id} tidak ditemukan`);
  }

  kirimJSON(res, 200, bentukBukuV1(buku));
}

async function daftarBukuV2(req, res, url) {
  const queryTitle = url.searchParams.get('title');
  const queryIsbn = url.searchParams.get('isbn');
  const queryCategory = url.searchParams.get('category');

  const [daftarBuku, serviceStatus] = await Promise.all([
    bacaDataBuku(),
    statusLayananHariIni()
  ]);

  const tersaring = saringKoleksiBuku(daftarBuku, {
    title: queryTitle,
    isbn: queryIsbn,
    category: queryCategory
  });

  const dataV2 = await Promise.all(tersaring.map((buku) => bentukBukuV2(buku)));

  const respons = {
    institution: NAMA_INSTITUSI,
    serviceStatus: serviceStatus,
    total: dataV2.length,
    data: dataV2
  };

  if (queryIsbn && dataV2.length === 0) {
    const referensi = await ambilMetadataOpenLibrary(queryIsbn);
    respons.openLibraryReference = {
      ...referensi,
      note: referensi.found
        ? 'Buku belum tersedia di rak lokal Perpusda Sulteng, menampilkan referensi dari Open Library'
        : referensi.note
    };
  }

  kirimJSON(res, 200, respons);
}

async function detailBukuV2(req, res, id) {
  const daftarBuku = await bacaDataBuku();
  const buku = daftarBuku.find((b) => b.id === id);
  if (!buku) {
    return kirimError(res, 404, `Buku dengan id ${id} tidak ditemukan`);
  }
  kirimJSON(res, 200, await bentukBukuV2(buku));
}

async function tambahBukuV2(req, res) {
  const input = await bacaBody(req);
  const bukuBaru = await tambahDataBuku(input);
  res.setHeader('Location', `/v2/books/${bukuBaru.id}`);
  kirimJSON(res, 201, await bentukBukuV2(bukuBaru));
}

async function ubahBukuV2(req, res, id) {
  const input = await bacaBody(req);
  const bukuDiperbarui = await ubahDataBuku(id, input);
  kirimJSON(res, 200, await bentukBukuV2(bukuDiperbarui));
}

async function hapusBukuV2(req, res, id) {
  await hapusDataBuku(id);
  res.writeHead(204);
  res.end();
}

async function daftarPeminjamanV2(req, res, url, pengguna) {
  let daftar = await bacaDataPeminjaman();

  if (pengguna.role !== 'admin') {
    daftar = daftar.filter((p) => p.userId === Number(pengguna.sub));
  }

  const filterStatus = url.searchParams.get('status');
  if (filterStatus) {
    daftar = daftar.filter((p) => p.status === filterStatus);
  }

  kirimJSON(res, 200, daftar);
}

async function detailPeminjamanV2(req, res, id, pengguna) {
  const daftar = await bacaDataPeminjaman();
  const pinjam = daftar.find((p) => p.id === id);
  if (!pinjam) {
    return kirimError(res, 404, `Transaksi peminjaman dengan id ${id} tidak ditemukan`);
  }

  if (pengguna.role !== 'admin' && pinjam.userId !== Number(pengguna.sub)) {
    return kirimError(res, 403, 'Anda tidak berhak mengakses data peminjaman milik anggota lain');
  }

  kirimJSON(res, 200, pinjam);
}

async function tambahPeminjamanV2(req, res, pengguna) {
  const input = await bacaBody(req);
  const pinjamBaru = await tambahDataPeminjaman(input, pengguna);
  res.setHeader('Location', `/v2/loans/${pinjamBaru.id}`);
  kirimJSON(res, 201, pinjamBaru);
}

async function kembalikanPeminjamanV2(req, res, id) {
  const bodyOpsional = await bacaBody(req);
  const pinjamDiperbarui = await kembalikanDataPeminjaman(id, bodyOpsional);
  kirimJSON(res, 200, pinjamDiperbarui);
}

async function hapusPeminjamanV2(req, res, id) {
  await hapusDataPeminjaman(id);
  res.writeHead(204);
  res.end();
}

// ---------- graphql: schema ----------
const schema = buildSchema(`
  type Inventory {
    shelf: String!
    totalStock: Int!
    availableStock: Int!
  }

  type ExternalMetadata {
    source: String
    found: Boolean
    isbn: String
    title: String
    authors: [String]
    publisher: String
    publishDate: String
    numberOfPages: Int
    infoUrl: String
    note: String
  }

  type Book {
    id: ID!
    isbn: String!
    title: String!
    author: String!
    category: String!
    shelf: String!
    totalStock: Int!
    availableStock: Int!
    inventory: Inventory!
    loans: [Loan]
    externalMetadata: ExternalMetadata
  }

  type Loan {
    id: ID!
    bookId: Int!
    userId: Int!
    borrowerName: String!
    borrowDate: String!
    dueDate: String!
    returnDate: String
    holidayAdjusted: Boolean!
    holidayNote: String
    status: String!
    book: Book
  }

  type Query {
    books(title: String, isbn: String, category: String): [Book]
    book(id: ID!): Book
    loans: [Loan]
  }

  type Mutation {
    createLoan(bookId: ID!): Loan
    addBook(
      isbn: String!
      title: String
      author: String
      category: String!
      shelf: String!
      totalStock: Int!
    ): Book
  }
`);

// ---------- graphql: fungsi pelengkap (related data) ----------
function saringPeminjamanUntukPengguna(daftarPeminjaman, pengguna) {
  if (pengguna.role === 'admin') {
    return daftarPeminjaman;
  }
  return daftarPeminjaman.filter((p) => p.userId === Number(pengguna.sub));
}

function lengkapiPeminjaman(pinjam) {
  return {
    ...pinjam,
    book: async () => {
      console.log(`  resolver Loan.book dijalankan untuk bookId: ${pinjam.bookId}`);
      const daftarBuku = await bacaDataBuku();
      const buku = daftarBuku.find((b) => b.id === pinjam.bookId);
      return buku ? lengkapiBuku(buku) : null;
    }
  };
}

function lengkapiBuku(buku) {
  return {
    ...buku,
    inventory: {
      shelf: buku.shelf,
      totalStock: buku.totalStock,
      availableStock: buku.availableStock
    },
    loans: async (_args, context) => {
      const pengguna = wajibPeran(context.pengguna, ['admin', 'member']);
      console.log(`  resolver Book.loans dijalankan untuk buku: ${buku.title}`);
      const daftarPeminjaman = await bacaDataPeminjaman();
      const milikBuku = daftarPeminjaman.filter((p) => p.bookId === buku.id);
      return saringPeminjamanUntukPengguna(milikBuku, pengguna).map(lengkapiPeminjaman);
    },
    externalMetadata: async () => {
      console.log(`  resolver Book.externalMetadata dijalankan untuk ISBN: ${buku.isbn}`);
      return ambilMetadataOpenLibrary(buku.isbn);
    }
  };
}

// ---------- graphql: resolver ----------
const resolver = {};

resolver.books = async (args) => {
  const daftarBuku = await bacaDataBuku();
  const tersaring = saringKoleksiBuku(daftarBuku, {
    title: args.title,
    isbn: args.isbn,
    category: args.category
  });
  return tersaring.map(lengkapiBuku);
};

resolver.book = async (args) => {
  const daftarBuku = await bacaDataBuku();
  const buku = daftarBuku.find((b) => b.id === Number(args.id));
  if (!buku) {
    throw new Error(`Buku dengan id ${args.id} tidak ditemukan`);
  }
  return lengkapiBuku(buku);
};

resolver.loans = async (_args, context) => {
  const pengguna = wajibPeran(context.pengguna, ['admin', 'member']);
  const daftarPeminjaman = await bacaDataPeminjaman();
  return saringPeminjamanUntukPengguna(daftarPeminjaman, pengguna).map(lengkapiPeminjaman);
};

resolver.createLoan = async (args, context) => {
  const pengguna = wajibPeran(context.pengguna, ['admin', 'member']);
  const pinjamBaru = await tambahDataPeminjaman({ bookId: Number(args.bookId) }, pengguna);
  return lengkapiPeminjaman(pinjamBaru);
};

resolver.addBook = async (args, context) => {
  wajibPeran(context.pengguna, ['admin']);
  const bukuBaru = await tambahDataBuku(args);
  return lengkapiBuku(bukuBaru);
};

// ---------- graphql: handler ----------
async function tanganiGraphQL(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return kirimError(res, 405, 'Endpoint /graphql hanya menerima method POST');
  }

  const pengguna = bacaPengguna(req);
  const body = await bacaBody(req);
  if (body === null || typeof body !== 'object' || typeof body.query !== 'string') {
    return kirimError(res, 400, 'Body harus berupa JSON yang memiliki field query');
  }

  const hasil = await graphql({
    schema: schema,
    source: body.query,
    rootValue: resolver,
    contextValue: { pengguna: pengguna },
    variableValues: body.variables,
    operationName: body.operationName
  });

  kirimJSON(res, 200, hasil);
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

  if (segmen[0] === 'graphql' && segmen.length === 1) {
    return tanganiGraphQL(req, res);
  }

  // Seluruh endpoint REST wajib diawali versi /v1 atau /v2
  const versi = segmen[0];
  if (versi !== 'v1' && versi !== 'v2') {
    return kirimError(res, 404, 'Alamat REST harus diawali /v1 atau /v2');
  }

  const alamat = segmen.slice(1);

  if (versi === 'v1') {
    res.setHeader('Sunset', new Date(TANGGAL_V1_BERAKHIR).toUTCString());
    if (alamat[0] === 'books' && alamat.length >= 1 && alamat.length <= 2) {
      return tanganiBukuV1(req, res, url, alamat);
    }
    return kirimError(res, 404, 'Endpoint tidak ditemukan pada versi v1. Gunakan /v2/books atau /v2/loans');
  }

  // Routing /v2/books
  if (alamat[0] === 'books' && alamat.length >= 1 && alamat.length <= 2) {
    if (alamat.length === 1) {
      if (req.method === 'GET') return daftarBukuV2(req, res, url);
      if (req.method === 'POST') {
        wajibPeran(bacaPengguna(req), ['admin']);
        return tambahBukuV2(req, res);
      }
      res.setHeader('Allow', 'GET, POST');
      return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
    }

    const idBuku = Number(alamat[1]);
    if (!Number.isInteger(idBuku) || idBuku < 1) {
      return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
    }

    if (req.method === 'GET') return detailBukuV2(req, res, idBuku);
    if (req.method === 'PUT') {
      wajibPeran(bacaPengguna(req), ['admin']);
      return ubahBukuV2(req, res, idBuku);
    }
    if (req.method === 'DELETE') {
      wajibPeran(bacaPengguna(req), ['admin']);
      return hapusBukuV2(req, res, idBuku);
    }
    res.setHeader('Allow', 'GET, PUT, DELETE');
    return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
  }

  // Routing /v2/loans
  if (alamat[0] === 'loans' && alamat.length >= 1 && alamat.length <= 2) {
    if (alamat.length === 1) {
      if (req.method === 'GET') {
        const pengguna = wajibPeran(bacaPengguna(req), ['admin', 'member']);
        return daftarPeminjamanV2(req, res, url, pengguna);
      }
      if (req.method === 'POST') {
        const pengguna = wajibPeran(bacaPengguna(req), ['admin', 'member']);
        return tambahPeminjamanV2(req, res, pengguna);
      }
      res.setHeader('Allow', 'GET, POST');
      return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
    }

    const idPinjam = Number(alamat[1]);
    if (!Number.isInteger(idPinjam) || idPinjam < 1) {
      return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
    }

    if (req.method === 'GET') {
      const pengguna = wajibPeran(bacaPengguna(req), ['admin', 'member']);
      return detailPeminjamanV2(req, res, idPinjam, pengguna);
    }
    if (req.method === 'PUT') {
      wajibPeran(bacaPengguna(req), ['admin']);
      return kembalikanPeminjamanV2(req, res, idPinjam);
    }
    if (req.method === 'DELETE') {
      wajibPeran(bacaPengguna(req), ['admin']);
      return hapusPeminjamanV2(req, res, idPinjam);
    }
    res.setHeader('Allow', 'GET, PUT, DELETE');
    return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
  }

  return kirimError(res, 404, 'Endpoint tidak ditemukan');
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