const bcrypt = require('bcryptjs');
const pool = require('../config/db');

async function seedAdmin() {
  const nama = (process.env.ADMIN_NAME || '').trim();
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';

  if (!nama || !email || !password) {
    throw new Error('ADMIN_NAME, ADMIN_EMAIL, dan ADMIN_PASSWORD wajib diisi di file .env');
  }

  if (password.length < 8) {
    throw new Error('ADMIN_PASSWORD minimal 8 karakter');
  }

  try {
    const [existing] = await pool.execute(
      'SELECT id_user FROM users WHERE email = ? LIMIT 1',
      [email]
    );

    if (existing.length > 0) {
      console.log(`Akun admin dengan email ${email} sudah tersedia.`);
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    await pool.execute(
      `INSERT INTO users (nama, email, password_hash, role, is_active)
       VALUES (?, ?, ?, 'admin', 1)`,
      [nama, email, passwordHash]
    );

    console.log(`Akun admin berhasil dibuat: ${email}`);
  } finally {
    await pool.end();
  }
}

seedAdmin().catch((err) => {
  console.error('Gagal seed admin:', err.message);
  process.exit(1);
});