console.log('HUMAIRA ISLAMI RISYA ADAM  || F5512510006');
console.log('BAGUS ALDY PUTRA           || F5512510009');
console.log('ANDHIN ANGGRAINI BANTULU   || F5512510010');
console.log('CUT SAFIRA                 || F5512510022');
console.log('MOH AKBAR NUSANTARA        || F5512520037');

const http = require('http');
const fs = require('fs/promises');
const path = require('path');

// ---------- konfigurasi & konstanta ----------
const PORT = Number(process.env.PORT) || 3000;
const FILE_BUKU = path.join(__dirname, 'data', 'buku.json');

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
async function bacaDataBuku() {
  const isi = (await fs.readFile(FILE_BUKU, 'utf8')).trim();
  return isi ? JSON.parse(isi) : [];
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

// ---------- router ----------
async function router(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const segmen = url.pathname.split('/').filter(Boolean);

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
    console.error(err);
    kirimError(res, 500, 'Terjadi kesalahan pada server');
  }
});

server.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
});