const pool = require('../config/db');

const DEFAULT_CATEGORIES = [
  {
    nama_kategori: 'Matematika',
    deskripsi: 'Bimbingan belajar matematika tingkat SD, SMP, SMA, hingga kalkulus dan statistika dasar.'
  },
  {
    nama_kategori: 'Pemrograman',
    deskripsi: 'Pembelajaran algoritma, pengembangan web, aplikasi mobile, dan basis data.'
  },
  {
    nama_kategori: 'Bahasa Inggris',
    deskripsi: 'Latihan percakapan, tata bahasa, penulisan akademik, dan persiapan TOEFL/IELTS.'
  },
  {
    nama_kategori: 'Fisika & Kimia',
    deskripsi: 'Pemahaman konsep IPA, mekanika, kelistrikan, serta pembahasan soal ujian.'
  },
  {
    nama_kategori: 'Desain Grafis',
    deskripsi: 'Penguasaan dasar desain visual, ilustrasi digital, dan penggunaan perangkat desain.'
  },
  {
    nama_kategori: 'Musik & Vokal',
    deskripsi: 'Latihan instrumen gitar, piano, teori musik dasar, dan teknik olah vokal.'
  },
  {
    nama_kategori: 'Akuntansi & Ekonomi',
    deskripsi: 'Bimbingan pembukuan, laporan keuangan dasar, mikroekonomi, dan makroekonomi.'
  },
  {
    nama_kategori: 'Bahasa Jepang & Korea',
    deskripsi: 'Pembelajaran aksara dasar, kosakata harian, dan persiapan ujian bahasa.'
  },
  {
    nama_kategori: 'Public Speaking',
    deskripsi: 'Teknik presentasi, komunikasi persuasif, kepercayaan diri, dan wawancara kerja.'
  },
  {
    nama_kategori: 'Fotografi & Videografi',
    deskripsi: 'Dasar komposisi visual, pencahayaan, pengambilan gambar, dan penyuntingan video.'
  }
];

async function seedCategories() {
  const missingVars = ['DB_HOST', 'DB_USER', 'DB_NAME'].filter(
    (name) => typeof process.env[name] !== 'string' || process.env[name].trim() === ''
  );

  if (missingVars.length > 0) {
    throw new Error(`Variabel database belum diatur di file .env: ${missingVars.join(', ')}`);
  }

  let connection;
  let insertedCount = 0;
  let skippedCount = 0;

  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    for (const category of DEFAULT_CATEGORIES) {
      const [existing] = await connection.execute(
        'SELECT id_category FROM skill_categories WHERE nama_kategori = ? LIMIT 1',
        [category.nama_kategori]
      );

      if (existing.length > 0) {
        console.log(`Kategori sudah ada (dilewati): ${category.nama_kategori}`);
        skippedCount += 1;
        continue;
      }

      await connection.execute(
        `INSERT INTO skill_categories (nama_kategori, deskripsi)
         VALUES (?, ?)`,
        [category.nama_kategori, category.deskripsi]
      );

      console.log(`Kategori ditambahkan: ${category.nama_kategori}`);
      insertedCount += 1;
    }

    await connection.commit();
    console.log(
      `Selesai seed kategori. Ditambahkan: ${insertedCount}, dilewati: ${skippedCount}.`
    );
  } catch (err) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackErr) {
        console.error('Gagal melakukan rollback:', rollbackErr.message);
      }
    }
    throw err;
  } finally {
    if (connection) {
      connection.release();
    }
    await pool.end();
  }
}

seedCategories().catch((err) => {
  console.error('Gagal seed kategori:', err.message);
  process.exit(1);
});