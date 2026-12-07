const readline = require('readline/promises');
const { stdin: input, stdout: output } = require('process');

const ALAMAT_SERVER_DEFAULT = process.env.API_URL || 'http://localhost:3000';
const KUNCI_API_DEFAULT = 'perpusda-konsol-7712';

let alamatServer = ALAMAT_SERVER_DEFAULT;
let kunciApiAktif = KUNCI_API_DEFAULT;
let tokenAktif = null;
let payloadPengguna = null;

function uraiPayloadJwt(token) {
  const bagian = token.split('.');
  if (bagian.length !== 3) {
    throw new Error('Format JWT tidak valid');
  }
  const teksJson = Buffer.from(bagian[1], 'base64url').toString('utf8');
  return JSON.parse(teksJson);
}

function sesiMasihBerlaku() {
  if (!tokenAktif || !payloadPengguna) {
    return false;
  }
  const sekarangDetik = Math.floor(Date.now() / 1000);
  if (typeof payloadPengguna.exp === 'number' && payloadPengguna.exp < sekarangDetik) {
    console.log('\n[Info] Masa berlaku token Anda telah habis. Silakan login kembali.');
    tokenAktif = null;
    payloadPengguna = null;
    return false;
  }
  return true;
}

async function kirimPermintaan(method, jalur, bodyObj = null, pakaiToken = false) {
  const headers = {
    'x-api-key': kunciApiAktif
  };

  if (pakaiToken && tokenAktif) {
    headers['Authorization'] = `Bearer ${tokenAktif}`;
  }

  const opsi = {
    method: method,
    headers: headers,
    signal: AbortSignal.timeout(8000)
  };

  if (bodyObj !== null) {
    headers['Content-Type'] = 'application/json';
    opsi.body = JSON.stringify(bodyObj);
  }

  let res;
  try {
    res = await fetch(`${alamatServer}${jalur}`, opsi);
  } catch (err) {
    return {
      gagalJaringan: true,
      pesanError: `Gagal menghubungi server (${err.message}). Pastikan server.js sedang berjalan.`
    };
  }

  if (res.status === 204) {
    return { gagalJaringan: false, status: 204, ok: true, data: null, headers: res.headers };
  }

  let data = null;
  try {
    data = await res.json();
  } catch (err) {
    data = { error: 'Respons server bukan JSON yang valid' };
  }

  return {
    gagalJaringan: false,
    status: res.status,
    ok: res.ok,
    data: data,
    headers: res.headers
  };
}

function cetakBukuRingkas(buku) {
  const rak = buku.inventory ? buku.inventory.shelf : buku.shelf;
  const tersedia = buku.inventory ? buku.inventory.availableStock : buku.availableStock;
  const total = buku.inventory ? buku.inventory.totalStock : buku.totalStock;

  console.log(`  [${buku.id}] ${buku.title}`);
  console.log(`      Penulis   : ${buku.author}`);
  console.log(`      ISBN      : ${buku.isbn} | Kategori: ${buku.category}`);
  console.log(`      Inventori : ${rak} (Tersedia: ${tersedia}/${total})`);
  if (buku.externalMetadata) {
    const meta = buku.externalMetadata;
    if (meta.found) {
      console.log(`      OpenLib   : Penerbit ${meta.publisher || '-'}, Terbit ${meta.publishDate || '-'}, Halaman ${meta.numberOfPages || '-'}`);
    } else {
      console.log(`      OpenLib   : ${meta.note}`);
    }
  }
}

async function menuLogin(rl) {
  console.log('\n--- [Menu 1] Login Pengguna ---');
  const username = (await rl.question('Username : ')).trim();
  const password = await rl.question('Password : ');

  const hasil = await kirimPermintaan('POST', '/login', { username, password }, false);
  if (hasil.gagalJaringan) {
    console.log(`[Network Error] ${hasil.pesanError}`);
    return;
  }

  if (!hasil.ok) {
    console.log(`[${hasil.status}] Login gagal: ${hasil.data.error}`);
    return;
  }

  tokenAktif = hasil.data.token;
  payloadPengguna = uraiPayloadJwt(tokenAktif);
  const kedaluwarsa = new Date(payloadPengguna.exp * 1000).toLocaleString('id-ID');

  console.log('\n[200 OK] Login berhasil!');
  console.log(`  Nama Pengguna : ${payloadPengguna.fullName || payloadPengguna.username} (${payloadPengguna.username})`);
  console.log(`  Role Aktif    : ${payloadPengguna.role}`);
  console.log(`  Berlaku s/d   : ${kedaluwarsa}`);
}

async function menuCariKatalog(rl) {
  console.log('\n--- [Menu 2] Katalog Buku Perpusda Sulteng ---');
  console.log('1. Lihat seluruh koleksi buku');
  console.log('2. Cari berdasarkan judul buku (?title=)');
  console.log('3. Cari berdasarkan nomor ISBN (?isbn=)');
  console.log('4. Filter berdasarkan kategori (?category=)');
  const subPilihan = (await rl.question('Pilih mode pencarian (1-4): ')).trim();

  let jalur = '/v2/books';
  if (subPilihan === '2') {
    const kata = (await rl.question('Masukkan kata kunci judul: ')).trim();
    const params = new URLSearchParams({ title: kata });
    jalur = `/v2/books?${params}`;
  } else if (subPilihan === '3') {
    const isbn = (await rl.question('Masukkan nomor ISBN: ')).trim();
    const params = new URLSearchParams({ isbn: isbn });
    jalur = `/v2/books?${params}`;
  } else if (subPilihan === '4') {
    const kategori = (await rl.question('Masukkan kategori: ')).trim();
    const params = new URLSearchParams({ category: kategori });
    jalur = `/v2/books?${params}`;
  } else if (subPilihan !== '1') {
    console.log('Pilihan pencarian tidak dikenal.');
    return;
  }

  const hasil = await kirimPermintaan('GET', jalur, null, false);
  if (hasil.gagalJaringan) {
    console.log(`[Network Error] ${hasil.pesanError}`);
    return;
  }
  if (!hasil.ok) {
    console.log(`[${hasil.status}] Gagal memuat katalog: ${hasil.data.error}`);
    return;
  }

  const body = hasil.data;
  console.log(`\nInstitusi      : ${body.institution}`);
  if (body.serviceStatus) {
    const st = body.serviceStatus;
    console.log(`Status Layanan : ${st.isOpen ? 'BUKA' : 'TUTUP'} (${st.date}) — ${st.note}`);
  }
  console.log(`Total Ditemukan: ${body.total} buku\n`);

  if (Array.isArray(body.data) && body.data.length > 0) {
    for (const buku of body.data) {
      cetakBukuRingkas(buku);
      console.log('');
    }
  } else {
    console.log('  Tidak ada buku yang cocok di rak lokal Perpusda Sulteng.');
    if (body.openLibraryReference) {
      const ref = body.openLibraryReference;
      console.log('\n  [Referensi Eksternal Open Library]');
      if (ref.found) {
        console.log(`    Judul    : ${ref.title}`);
        console.log(`    Penulis  : ${(ref.authors || []).join(', ') || '-'}`);
        console.log(`    Penerbit : ${ref.publisher || '-'} (${ref.publishDate || '-'})`);
        console.log(`    Catatan  : ${ref.note}`);
      } else {
        console.log(`    Catatan  : ${ref.note}`);
      }
    }
  }
}

async function menuPinjamBuku(rl) {
  console.log('\n--- [Menu 3] Pengajuan Peminjaman Buku ---');
  if (!sesiMasihBerlaku()) {
    console.log('[401 Unauthorized] Anda belum login. Silakan pilih Menu 1 (Login) terlebih dahulu.');
    return;
  }

  const idTeks = (await rl.question('Masukkan ID Buku yang ingin dipinjam: ')).trim();
  const bookId = Number(idTeks);

  const hasil = await kirimPermintaan('POST', '/v2/loans', { bookId }, true);
  if (hasil.gagalJaringan) {
    console.log(`[Network Error] ${hasil.pesanError}`);
    return;
  }
  if (!hasil.ok) {
    console.log(`[${hasil.status}] Peminjaman gagal: ${hasil.data.error}`);
    return;
  }

  const p = hasil.data;
  console.log('\n[201 Created] Peminjaman berhasil dicatat!');
  console.log(`  ID Transaksi  : ${p.id}`);
  console.log(`  Peminjam      : ${p.borrowerName} (ID Buku: ${p.bookId})`);
  console.log(`  Tgl Pinjam    : ${p.borrowDate}`);
  console.log(`  Jatuh Tempo   : ${p.dueDate}${p.holidayAdjusted ? ' [Digeser Hari Libur/Minggu]' : ''}`);
  console.log(`  Catatan       : ${p.holidayNote}`);
}

async function menuRiwayatPeminjaman() {
  console.log('\n--- [Menu 4] Riwayat Transaksi Peminjaman ---');
  if (!sesiMasihBerlaku()) {
    console.log('[401 Unauthorized] Anda belum login. Silakan pilih Menu 1 (Login) terlebih dahulu.');
    return;
  }

  const hasil = await kirimPermintaan('GET', '/v2/loans', null, true);
  if (hasil.gagalJaringan) {
    console.log(`[Network Error] ${hasil.pesanError}`);
    return;
  }
  if (!hasil.ok) {
    console.log(`[${hasil.status}] Gagal membaca peminjaman: ${hasil.data.error}`);
    return;
  }

  const daftar = hasil.data;
  if (!Array.isArray(daftar) || daftar.length === 0) {
    console.log('  Belum ada transaksi peminjaman.');
    return;
  }

  console.log(`Menampilkan ${daftar.length} transaksi peminjaman:\n`);
  for (const p of daftar) {
    console.log(`  [Loan #${p.id}] Buku ID: ${p.bookId} | Peminjam: ${p.borrowerName}`);
    console.log(`    Pinjam: ${p.borrowDate} -> Jatuh Tempo: ${p.dueDate} | Status: ${p.status.toUpperCase()}${p.returnDate ? ` (Kembali: ${p.returnDate})` : ''}`);
    console.log(`    Info  : ${p.holidayNote}`);
  }
}

async function menuTambahBuku(rl) {
  console.log('\n--- [Menu 5] Tambah Koleksi Buku Baru (Khusus Admin) ---');

  // Aturan UX wajib: tolak langsung di awal tanpa meminta input field buku apabila belum login / bukan admin
  if (!sesiMasihBerlaku()) {
    console.log('[401 Unauthorized] Akses ditolak: Anda belum login. Silakan login terlebih dahulu pada Menu 1.');
    return;
  }

  if (payloadPengguna.role !== 'admin') {
    console.log(`[403 Forbidden] Akses ditolak: Role "${payloadPengguna.role}" tidak berhak menambah buku (khusus admin/Pustakawan).`);
    return;
  }

  // Admin tidak diminta input Penulis (author); penulis & judul otomatis ditarik dari Open Library via ISBN
  const isbn = (await rl.question('ISBN Buku (wajib)                                        : ')).trim();
  const title = (await rl.question('Judul Buku (opsional, Enter untuk otomatis Open Library) : ')).trim();
  const category = (await rl.question('Kategori Koleksi (wajib)                                 : ')).trim();
  const shelf = (await rl.question('Lokasi Rak (wajib)                                       : ')).trim();
  const stokTeks = (await rl.question('Jumlah Stok Total (wajib)                                : ')).trim();

  const payload = {
    isbn: isbn,
    category: category,
    shelf: shelf,
    totalStock: Number(stokTeks)
  };

  if (title !== '') {
    payload.title = title;
  }

  const hasil = await kirimPermintaan('POST', '/v2/books', payload, true);
  if (hasil.gagalJaringan) {
    console.log(`[Network Error] ${hasil.pesanError}`);
    return;
  }
  if (!hasil.ok) {
    console.log(`[${hasil.status}] Gagal menambah buku: ${hasil.data.error}`);
    return;
  }

  const buku = hasil.data;
  console.log('\n[201 Created] Buku baru berhasil ditambahkan ke katalog!');
  console.log(`  Header Location : ${hasil.headers.get('location')}`);
  cetakBukuRingkas(buku);
}

async function menuUbahBuku(rl) {
  console.log('\n--- [Menu 6] Perbarui Data Buku (Khusus Admin) ---');

  if (!sesiMasihBerlaku()) {
    console.log('[401 Unauthorized] Akses ditolak: Anda belum login. Silakan login terlebih dahulu pada Menu 1.');
    return;
  }

  if (payloadPengguna.role !== 'admin') {
    console.log(`[403 Forbidden] Akses ditolak: Role "${payloadPengguna.role}" tidak berhak memperbarui data buku (khusus admin/Pustakawan).`);
    return;
  }

  const idTeks = (await rl.question('Masukkan ID Buku yang ingin diperbarui: ')).trim();
  const idBuku = Number(idTeks);
  if (!Number.isInteger(idBuku) || idBuku < 1) {
    console.log('[400] ID buku harus berupa bilangan bulat positif.');
    return;
  }

  const cek = await kirimPermintaan('GET', `/v2/books/${idBuku}`, null, false);
  if (cek.gagalJaringan) {
    console.log(`[Network Error] ${cek.pesanError}`);
    return;
  }
  if (!cek.ok) {
    console.log(`[${cek.status}] Buku tidak dapat dimuat: ${cek.data.error}`);
    return;
  }

  const lama = cek.data;
  const rakLama = lama.inventory ? lama.inventory.shelf : lama.shelf;
  const stokLama = lama.inventory ? lama.inventory.totalStock : lama.totalStock;

  console.log('\nTekan Enter untuk mempertahankan nilai lama:');
  const isbn = (await rl.question(`ISBN [${lama.isbn}]           : `)).trim() || lama.isbn;
  const title = (await rl.question(`Judul [${lama.title}]         : `)).trim() || lama.title;
  const author = (await rl.question(`Penulis [${lama.author}]      : `)).trim() || lama.author;
  const category = (await rl.question(`Kategori [${lama.category}]   : `)).trim() || lama.category;
  const shelf = (await rl.question(`Lokasi Rak [${rakLama}]       : `)).trim() || rakLama;
  const stokInput = (await rl.question(`Stok Total [${stokLama}]      : `)).trim();
  const totalStock = stokInput === '' ? stokLama : Number(stokInput);

  const hasil = await kirimPermintaan('PUT', `/v2/books/${idBuku}`, {
    isbn,
    title,
    author,
    category,
    shelf,
    totalStock
  }, true);

  if (hasil.gagalJaringan) {
    console.log(`[Network Error] ${hasil.pesanError}`);
    return;
  }
  if (!hasil.ok) {
    console.log(`[${hasil.status}] Gagal memperbarui buku: ${hasil.data.error}`);
    return;
  }

  console.log('\n[200 OK] Data buku berhasil diperbarui!');
  cetakBukuRingkas(hasil.data);
}

async function menuHapusBuku(rl) {
  console.log('\n--- [Menu 7] Hapus Koleksi Buku (Khusus Admin) ---');

  if (!sesiMasihBerlaku()) {
    console.log('[401 Unauthorized] Akses ditolak: Anda belum login. Silakan login terlebih dahulu pada Menu 1.');
    return;
  }

  if (payloadPengguna.role !== 'admin') {
    console.log(`[403 Forbidden] Akses ditolak: Role "${payloadPengguna.role}" tidak berhak menghapus buku (khusus admin/Pustakawan).`);
    return;
  }

  const idTeks = (await rl.question('Masukkan ID Buku yang ingin dihapus: ')).trim();
  const idBuku = Number(idTeks);
  if (!Number.isInteger(idBuku) || idBuku < 1) {
    console.log('[400] ID buku harus berupa bilangan bulat positif.');
    return;
  }

  const hasil = await kirimPermintaan('DELETE', `/v2/books/${idBuku}`, null, true);
  if (hasil.gagalJaringan) {
    console.log(`[Network Error] ${hasil.pesanError}`);
    return;
  }
  if (!hasil.ok) {
    console.log(`[${hasil.status}] Gagal menghapus buku: ${hasil.data.error}`);
    return;
  }

  console.log(`\n[204 No Content] Buku dengan ID #${idBuku} berhasil dihapus dari katalog.`);
}

async function menuKembalikanBuku(rl) {
  console.log('\n--- [Menu 8] Verifikasi Pengembalian Buku (Khusus Admin) ---');

  if (!sesiMasihBerlaku()) {
    console.log('[401 Unauthorized] Akses ditolak: Anda belum login. Silakan login terlebih dahulu pada Menu 1.');
    return;
  }

  if (payloadPengguna.role !== 'admin') {
    console.log(`[403 Forbidden] Akses ditolak: Role "${payloadPengguna.role}" tidak berhak memverifikasi pengembalian buku.`);
    return;
  }

  const idTeks = (await rl.question('Masukkan ID Transaksi Peminjaman yang dikembalikan: ')).trim();
  const idPinjam = Number(idTeks);
  if (!Number.isInteger(idPinjam) || idPinjam < 1) {
    console.log('[400] ID peminjaman harus berupa bilangan bulat positif.');
    return;
  }

  const hasil = await kirimPermintaan('PUT', `/v2/loans/${idPinjam}`, {}, true);
  if (hasil.gagalJaringan) {
    console.log(`[Network Error] ${hasil.pesanError}`);
    return;
  }
  if (!hasil.ok) {
    console.log(`[${hasil.status}] Gagal memproses pengembalian: ${hasil.data.error}`);
    return;
  }

  const p = hasil.data;
  console.log(`\n[200 OK] Buku pada transaksi #${p.id} berhasil dikembalikan pada ${p.returnDate} (status: ${p.status}).`);
}

async function menuHapusPeminjaman(rl) {
  console.log('\n--- [Menu 9] Hapus Transaksi Peminjaman (Khusus Admin) ---');

  if (!sesiMasihBerlaku()) {
    console.log('[401 Unauthorized] Akses ditolak: Anda belum login. Silakan login terlebih dahulu pada Menu 1.');
    return;
  }

  if (payloadPengguna.role !== 'admin') {
    console.log(`[403 Forbidden] Akses ditolak: Role "${payloadPengguna.role}" tidak berhak menghapus transaksi peminjaman.`);
    return;
  }

  const idTeks = (await rl.question('Masukkan ID Transaksi Peminjaman yang ingin dihapus: ')).trim();
  const idPinjam = Number(idTeks);
  if (!Number.isInteger(idPinjam) || idPinjam < 1) {
    console.log('[400] ID peminjaman harus berupa bilangan bulat positif.');
    return;
  }

  const hasil = await kirimPermintaan('DELETE', `/v2/loans/${idPinjam}`, null, true);
  if (hasil.gagalJaringan) {
    console.log(`[Network Error] ${hasil.pesanError}`);
    return;
  }
  if (!hasil.ok) {
    console.log(`[${hasil.status}] Gagal menghapus peminjaman: ${hasil.data.error}`);
    return;
  }

  console.log(`\n[204 No Content] Transaksi peminjaman #${idPinjam} berhasil dihapus.`);
}

async function main() {
  const rl = readline.createInterface({ input, output });

  console.log('==============================================================');
  console.log('   CLIENT KONSOL — PERPUSTAKAAN PROVINSI SULAWESI TENGAH');
  console.log('==============================================================');

  const inputServer = (await rl.question(`Alamat Server [Enter = ${ALAMAT_SERVER_DEFAULT}]: `)).trim();
  if (inputServer !== '') {
    alamatServer = inputServer.replace(/\/+$/, '');
  }

  const inputKunci = (await rl.question(`Masukkan x-api-key [Enter = ${KUNCI_API_DEFAULT}]: `)).trim();
  if (inputKunci !== '') {
    kunciApiAktif = inputKunci;
  }

  let berjalan = true;
  while (berjalan) {
    const infoSesi = sesiMasihBerlaku()
      ? `${payloadPengguna.username} (role: ${payloadPengguna.role})`
      : 'Belum login (Tamu)';

    console.log('\n--------------------------------------------------------------');
    console.log(`Server : ${alamatServer} | API Key: ${kunciApiAktif}`);
    console.log(`Sesi   : ${infoSesi}`);
    console.log('--------------------------------------------------------------');
    console.log('1. Login Pengguna (POST /login)');
    console.log('2. Cari & Lihat Katalog Buku (GET /v2/books)');
    console.log('3. Pinjam Buku (POST /v2/loans)');
    console.log('4. Lihat Riwayat Peminjaman (GET /v2/loans)');
    console.log('5. Tambah Buku Baru — Khusus Admin (POST /v2/books)');
    console.log('6. Perbarui Data Buku — Khusus Admin (PUT /v2/books/:id)');
    console.log('7. Hapus Buku — Khusus Admin (DELETE /v2/books/:id)');
    console.log('8. Verifikasi Pengembalian Buku — Khusus Admin (PUT /v2/loans/:id)');
    console.log('9. Hapus Transaksi Peminjaman — Khusus Admin (DELETE /v2/loans/:id)');
    console.log('10. Logout Sesi');
    console.log('0. Keluar');

    const pilihan = (await rl.question('Pilih menu (0-10): ')).trim();

    switch (pilihan) {
      case '1':
        await menuLogin(rl);
        break;
      case '2':
        await menuCariKatalog(rl);
        break;
      case '3':
        await menuPinjamBuku(rl);
        break;
      case '4':
        await menuRiwayatPeminjaman();
        break;
      case '5':
        await menuTambahBuku(rl);
        break;
      case '6':
        await menuUbahBuku(rl);
        break;
      case '7':
        await menuHapusBuku(rl);
        break;
      case '8':
        await menuKembalikanBuku(rl);
        break;
      case '9':
        await menuHapusPeminjaman(rl);
        break;
      case '10':
        tokenAktif = null;
        payloadPengguna = null;
        console.log('\n[Info] Sesi berhasil logout.');
        break;
      case '0':
        berjalan = false;
        console.log('\nTerima kasih telah menggunakan layanan Perpusda Sulteng.');
        break;
      default:
        console.log('\nPilihan tidak valid, silakan masukkan angka 0 sampai 10.');
    }
  }

  rl.close();
}

main().catch((err) => {
  console.error('Kesalahan aplikasi client:', err.message);
  process.exit(1);
});