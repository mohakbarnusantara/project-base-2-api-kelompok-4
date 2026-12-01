const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FILE_PENGGUNA = path.join(__dirname, 'data', 'pengguna.json');
const PERAN_SAH = ['admin', 'member'];
const [username, password, role, ...bagianNama] = process.argv.slice(2);
const fullName = bagianNama.join(' ').trim();

if (!username || !password || !PERAN_SAH.includes(role) || !fullName) {
  console.log('Cara pakai: node buat-pengguna.js <username> <password> <admin|member> "<nama lengkap>"');
  process.exit(1);
}

const folderData = path.dirname(FILE_PENGGUNA);
if (!fs.existsSync(folderData)) {
  fs.mkdirSync(folderData, { recursive: true });
}

let daftarPengguna = [];
if (fs.existsSync(FILE_PENGGUNA)) {
  const isiMentah = fs.readFileSync(FILE_PENGGUNA, 'utf8').trim();
  if (isiMentah !== '') {
    let hasilParse;
    try {
      hasilParse = JSON.parse(isiMentah);
    } catch (err) {
      console.error('File data/pengguna.json rusak (bukan JSON valid):', err.message);
      process.exit(1);
    }
    if (Array.isArray(hasilParse)) {
      daftarPengguna = hasilParse;
    }
  }
}

if (daftarPengguna.some((u) => u.username === username)) {
  console.log(`Username ${username} sudah terdaftar`);
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString('hex');
const passwordHash = crypto.scryptSync(password, salt, 32).toString('hex');
const idBaru = daftarPengguna.length === 0 ? 1 : Math.max(...daftarPengguna.map((u) => u.id)) + 1;

daftarPengguna.push({
  id: idBaru,
  username: username,
  fullName: fullName,
  role: role,
  salt: salt,
  passwordHash: passwordHash
});

fs.writeFileSync(FILE_PENGGUNA, JSON.stringify(daftarPengguna, null, 2));
console.log(`Pengguna ${username} (${fullName}) dengan role ${role} berhasil dibuat`);