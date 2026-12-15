const bcrypt = require('bcryptjs');
const pool = require('../config/db');

function formatLocalDate(offsetDays) {
  const target = new Date();
  target.setHours(12, 0, 0, 0);
  target.setDate(target.getDate() + offsetDays);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const DEMO_USERS = [
  {
    nama: 'Budi Pratama',
    email: 'murid1@tutorapaaja.test',
    role: 'murid'
  },
  {
    nama: 'Siti Rahmawati',
    email: 'murid2@tutorapaaja.test',
    role: 'murid'
  },
  {
    nama: 'Raka Wijaya',
    email: 'tutor.pemrograman@tutorapaaja.test',
    role: 'tutor',
    tutorProfile: {
      nama_kategori: 'Pemrograman',
      latar_belakang: 'Lulusan Teknik Informatika dengan pengalaman 3 tahun sebagai pengembang backend dan aplikasi mobile.',
      deskripsi_keahlian: 'Membimbing algoritma dasar, Node.js, Express.js, MySQL, dan pengembangan aplikasi Android dengan Kotlin.',
      tarif_per_sesi: 75000,
      status_verifikasi: 'terverifikasi',
      alasan_penolakan: null
    },
    schedules: [
      { offsetDays: 1, jam_mulai: '09:00:00', jam_selesai: '10:30:00' },
      { offsetDays: 1, jam_mulai: '14:00:00', jam_selesai: '15:30:00' },
      { offsetDays: 2, jam_mulai: '19:00:00', jam_selesai: '20:30:00' }
    ]
  },
  {
    nama: 'Nadia Putri',
    email: 'tutor.matematika@tutorapaaja.test',
    role: 'tutor',
    tutorProfile: {
      nama_kategori: 'Matematika',
      latar_belakang: 'Mahasiswa tingkat akhir Pendidikan Matematika dan pengajar bimbingan belajar privat selama 2 tahun.',
      deskripsi_keahlian: 'Fokus pada aljabar, kalkulus dasar, trigonometri, dan statistika untuk tingkat SMA serta perkuliahan awal.',
      tarif_per_sesi: 60000,
      status_verifikasi: 'terverifikasi',
      alasan_penolakan: null
    },
    schedules: [
      { offsetDays: 2, jam_mulai: '10:00:00', jam_selesai: '11:30:00' },
      { offsetDays: 3, jam_mulai: '16:00:00', jam_selesai: '17:30:00' }
    ]
  },
  {
    nama: 'Dimas Santoso',
    email: 'tutor.menunggu@tutorapaaja.test',
    role: 'tutor',
    tutorProfile: {
      nama_kategori: 'Bahasa Inggris',
      latar_belakang: 'Pengajar kursus percakapan bahasa Inggris dan pembimbing latihan TOEFL dasar.',
      deskripsi_keahlian: 'Latihan speaking harian, tata bahasa praktis, serta penulisan esai akademik sederhana.',
      tarif_per_sesi: 55000,
      status_verifikasi: 'menunggu',
      alasan_penolakan: null
    },
    schedules: []
  },
  {
    nama: 'Fajar Nugroho',
    email: 'tutor.ditolak@tutorapaaja.test',
    role: 'tutor',
    tutorProfile: {
      nama_kategori: 'Desain Grafis',
      latar_belakang: 'Desainer lepas untuk kebutuhan konten media sosial dan materi promosi UMKM.',
      deskripsi_keahlian: 'Dasar komposisi visual, tipografi, pembuatan poster, dan penyuntingan aset digital.',
      tarif_per_sesi: 65000,
      status_verifikasi: 'ditolak',
      alasan_penolakan: 'Dokumen portofolio atau sertifikat pendukung belum dilampirkan.'
    },
    schedules: []
  }
];

async function seedDemo() {
  const missingDbVars = ['DB_HOST', 'DB_USER', 'DB_NAME'].filter(
    (name) => typeof process.env[name] !== 'string' || process.env[name].trim() === ''
  );

  if (missingDbVars.length > 0) {
    throw new Error(`Variabel database belum diatur di file .env: ${missingDbVars.join(', ')}`);
  }

  const demoPassword = process.env.DEMO_PASSWORD || '';
  if (!demoPassword || demoPassword.length < 8) {
    throw new Error('DEMO_PASSWORD wajib diisi di file .env dengan panjang minimal 8 karakter');
  }

  const requiredCategories = [
    ...new Set(
      DEMO_USERS
        .filter((item) => item.tutorProfile)
        .map((item) => item.tutorProfile.nama_kategori)
    )
  ];

  let connection;
  const summary = {
    usersCreated: 0,
    usersSkipped: 0,
    profilesCreated: 0,
    profilesSkipped: 0,
    schedulesCreated: 0,
    schedulesSkipped: 0
  };

  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [categoryRows] = await connection.execute(
      'SELECT id_category, nama_kategori FROM skill_categories'
    );
    const categoryMap = new Map(
      categoryRows.map((row) => [row.nama_kategori, row.id_category])
    );

    const missingCategories = requiredCategories.filter((name) => !categoryMap.has(name));
    if (missingCategories.length > 0) {
      throw new Error(
        `Kategori wajib belum tersedia (${missingCategories.join(', ')}). Jalankan node src/scripts/seedCategories.js terlebih dahulu.`
      );
    }

    for (const demoUser of DEMO_USERS) {
      const [existingUserRows] = await connection.execute(
        'SELECT id_user, role FROM users WHERE email = ? LIMIT 1',
        [demoUser.email]
      );

      let idUser;
      if (existingUserRows.length > 0) {
        if (existingUserRows[0].role !== demoUser.role) {
          console.log(`Email ${demoUser.email} sudah terdaftar dengan peran berbeda (dilewati).`);
          summary.usersSkipped += 1;
          continue;
        }
        idUser = existingUserRows[0].id_user;
        console.log(`Akun sudah ada (dilewati): ${demoUser.email}`);
        summary.usersSkipped += 1;
      } else {
        const passwordHash = await bcrypt.hash(demoPassword, 10);
        const [insertUserResult] = await connection.execute(
          `INSERT INTO users (nama, email, password_hash, role, is_active)
           VALUES (?, ?, ?, ?, 1)`,
          [demoUser.nama, demoUser.email, passwordHash, demoUser.role]
        );
        idUser = insertUserResult.insertId;
        console.log(`Akun ditambahkan (${demoUser.role}): ${demoUser.email}`);
        summary.usersCreated += 1;
      }

      if (demoUser.role !== 'tutor' || !demoUser.tutorProfile) {
        continue;
      }

      const profile = demoUser.tutorProfile;
      const idCategory = categoryMap.get(profile.nama_kategori);

      const [existingProfileRows] = await connection.execute(
        'SELECT id_tutor FROM tutor_profiles WHERE id_user = ? LIMIT 1',
        [idUser]
      );

      let idTutor;
      if (existingProfileRows.length > 0) {
        idTutor = existingProfileRows[0].id_tutor;
        console.log(`Profil tutor sudah ada (dilewati): ${demoUser.nama}`);
        summary.profilesSkipped += 1;
      } else {
        const [insertProfileResult] = await connection.execute(
          `INSERT INTO tutor_profiles (
             id_user,
             id_category,
             latar_belakang,
             deskripsi_keahlian,
             tarif_per_sesi,
             status_verifikasi,
             alasan_penolakan
           )
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            idUser,
            idCategory,
            profile.latar_belakang,
            profile.deskripsi_keahlian,
            profile.tarif_per_sesi,
            profile.status_verifikasi,
            profile.alasan_penolakan
          ]
        );
        idTutor = insertProfileResult.insertId;
        console.log(`Profil tutor ditambahkan (${profile.status_verifikasi}): ${demoUser.nama}`);
        summary.profilesCreated += 1;
      }

      for (const slot of demoUser.schedules) {
        const tanggal = formatLocalDate(slot.offsetDays);
        const [overlapRows] = await connection.execute(
          `SELECT id_schedule
           FROM availability_schedules
           WHERE id_tutor = ?
             AND tanggal = ?
             AND jam_mulai < ?
             AND jam_selesai > ?
           LIMIT 1`,
          [idTutor, tanggal, slot.jam_selesai, slot.jam_mulai]
        );

        if (overlapRows.length > 0) {
          console.log(
            `Slot sudah ada/bentrok (dilewati): ${demoUser.nama} (${tanggal} ${slot.jam_mulai}-${slot.jam_selesai})`
          );
          summary.schedulesSkipped += 1;
          continue;
        }

        await connection.execute(
          `INSERT INTO availability_schedules (id_tutor, tanggal, jam_mulai, jam_selesai, status_slot)
           VALUES (?, ?, ?, ?, 'tersedia')`,
          [idTutor, tanggal, slot.jam_mulai, slot.jam_selesai]
        );
        console.log(
          `Slot ditambahkan: ${demoUser.nama} (${tanggal} ${slot.jam_mulai}-${slot.jam_selesai})`
        );
        summary.schedulesCreated += 1;
      }
    }

    await connection.commit();
    console.log(
      `Selesai seed demo. Akun +${summary.usersCreated} (skip ${summary.usersSkipped}), profil +${summary.profilesCreated} (skip ${summary.profilesSkipped}), slot +${summary.schedulesCreated} (skip ${summary.schedulesSkipped}).`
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

seedDemo().catch((err) => {
  console.error('Gagal seed data demo:', err.message);
  process.exit(1);
});