const pool = require('../config/db');
const { toPublicPath, removeFileSafe } = require('../middlewares/uploadMiddleware');

const MAX_MYSQL_INT = 2147483647;

function parsePositiveInt(value) {
  if (typeof value === 'boolean' || value === null || value === undefined) {
    return null;
  }
  const str = String(value).trim();
  if (!/^\d+$/.test(str)) {
    return null;
  }
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num <= 0 || num > MAX_MYSQL_INT) {
    return null;
  }
  return num;
}

async function fetchTutorProfileByUserId(idUser) {
  const [rows] = await pool.execute(
    `SELECT
       tp.id_tutor,
       tp.id_user,
       u.nama,
       u.email,
       u.foto_profil,
       tp.id_category,
       sc.nama_kategori,
       tp.latar_belakang,
       tp.deskripsi_keahlian,
       tp.tarif_per_sesi,
       tp.status_verifikasi,
       tp.alasan_penolakan
     FROM tutor_profiles tp
     INNER JOIN users u ON u.id_user = tp.id_user
     LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
     WHERE tp.id_user = ?
     LIMIT 1`,
    [idUser]
  );
  return rows[0] || null;
}

async function fetchTutorDocuments(idTutor) {
  const [rows] = await pool.execute(
    `SELECT id_document, id_tutor, nama_dokumen, file_path, created_at
     FROM tutor_documents
     WHERE id_tutor = ?
     ORDER BY created_at DESC, id_document DESC`,
    [idTutor]
  );
  return rows;
}

async function getPublicTutors(req, res, next) {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const hasCategoryFilter = req.query.id_category !== undefined && String(req.query.id_category).trim() !== '';
  const idCategory = hasCategoryFilter ? parsePositiveInt(req.query.id_category) : null;

  if (hasCategoryFilter && !idCategory) {
    return res.status(400).json({
      success: false,
      message: 'Filter kategori tidak valid'
    });
  }

  const parsedPage = parsePositiveInt(req.query.page);
  const parsedLimit = parsePositiveInt(req.query.limit);
  const page = parsedPage || 1;
  const limit = Math.min(parsedLimit || 20, 20);
  const offset = (page - 1) * limit;

  const conditions = [
    "tp.status_verifikasi = 'terverifikasi'",
    'u.is_active = 1'
  ];
  const params = [];

  if (idCategory) {
    conditions.push('tp.id_category = ?');
    params.push(idCategory);
  }

  if (search) {
    conditions.push('(u.nama LIKE ? OR tp.deskripsi_keahlian LIKE ? OR sc.nama_kategori LIKE ?)');
    const likeSearch = `%${search}%`;
    params.push(likeSearch, likeSearch, likeSearch);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  try {
    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM tutor_profiles tp
       INNER JOIN users u ON u.id_user = tp.id_user
       LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
       ${whereClause}`,
      params
    );

    const totalData = Number(countRows[0].total);
    const totalPages = Math.ceil(totalData / limit) || 1;

    const [rows] = await pool.query(
      `SELECT
         tp.id_tutor,
         u.nama,
         u.foto_profil,
         tp.id_category,
         sc.nama_kategori,
         tp.deskripsi_keahlian,
         tp.tarif_per_sesi,
         tp.status_verifikasi,
         COALESCE(rv.rata_rata_rating, 0) AS rata_rata_rating,
         COALESCE(rv.jumlah_ulasan, 0) AS jumlah_ulasan
       FROM tutor_profiles tp
       INNER JOIN users u ON u.id_user = tp.id_user
       LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
       LEFT JOIN (
         SELECT
           id_tutor,
           AVG(rating) AS rata_rata_rating,
           COUNT(*) AS jumlah_ulasan
         FROM reviews
         GROUP BY id_tutor
       ) rv ON rv.id_tutor = tp.id_tutor
       ${whereClause}
       ORDER BY rata_rata_rating DESC, jumlah_ulasan DESC, u.nama ASC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const formattedRows = rows.map((row) => ({
      ...row,
      rata_rata_rating: Number(row.jumlah_ulasan) > 0
        ? Number(Number(row.rata_rata_rating).toFixed(1))
        : 0,
      jumlah_ulasan: Number(row.jumlah_ulasan)
    }));

    return res.status(200).json({
      success: true,
      message: 'Daftar tutor terverifikasi berhasil diambil',
      data: formattedRows,
      pagination: {
        page,
        limit,
        total_data: totalData,
        total_pages: totalPages
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function getPublicTutorById(req, res, next) {
  const idTutor = parsePositiveInt(req.params.id);
  if (!idTutor) {
    return res.status(400).json({
      success: false,
      message: 'ID tutor tidak valid'
    });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT
         tp.id_tutor,
         u.nama,
         u.foto_profil,
         tp.id_category,
         sc.nama_kategori,
         tp.latar_belakang,
         tp.deskripsi_keahlian,
         tp.tarif_per_sesi,
         tp.status_verifikasi,
         COALESCE(rv.rata_rata_rating, 0) AS rata_rata_rating,
         COALESCE(rv.jumlah_ulasan, 0) AS jumlah_ulasan
       FROM tutor_profiles tp
       INNER JOIN users u ON u.id_user = tp.id_user
       LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
       LEFT JOIN (
         SELECT
           id_tutor,
           AVG(rating) AS rata_rata_rating,
           COUNT(*) AS jumlah_ulasan
         FROM reviews
         GROUP BY id_tutor
       ) rv ON rv.id_tutor = tp.id_tutor
       WHERE tp.id_tutor = ?
         AND tp.status_verifikasi = 'terverifikasi'
         AND u.is_active = 1
       LIMIT 1`,
      [idTutor]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Tutor terverifikasi tidak ditemukan'
      });
    }

    const tutor = rows[0];
    const documents = await fetchTutorDocuments(idTutor);

    const [schedules] = await pool.execute(
      `SELECT id_schedule, id_tutor, DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal, jam_mulai, jam_selesai, status_slot
       FROM availability_schedules
       WHERE id_tutor = ?
         AND status_slot = 'tersedia'
         AND (tanggal > CURDATE() OR (tanggal = CURDATE() AND jam_mulai >= CURTIME()))
       ORDER BY tanggal ASC, jam_mulai ASC`,
      [idTutor]
    );

    const [reviews] = await pool.execute(
      `SELECT
         r.id_review,
         r.rating,
         r.komentar,
         u.nama AS nama_murid,
         u.foto_profil AS foto_murid
       FROM reviews r
       INNER JOIN users u ON u.id_user = r.id_murid
       WHERE r.id_tutor = ?
       ORDER BY r.id_review DESC`,
      [idTutor]
    );

    return res.status(200).json({
      success: true,
      message: 'Detail tutor berhasil diambil',
      data: {
        ...tutor,
        rata_rata_rating: Number(tutor.jumlah_ulasan) > 0
          ? Number(Number(tutor.rata_rata_rating).toFixed(1))
          : 0,
        jumlah_ulasan: Number(tutor.jumlah_ulasan),
        documents,
        available_schedules: schedules,
        reviews
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function getMyTutorProfile(req, res, next) {
  try {
    const profile = await fetchTutorProfileByUserId(req.user.id_user);
    if (!profile) {
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const documents = await fetchTutorDocuments(profile.id_tutor);

    return res.status(200).json({
      success: true,
      message: 'Profil keahlian tutor berhasil diambil',
      data: {
        ...profile,
        documents
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function updateMyTutorProfile(req, res, next) {
  const body = req.body || {};
  const idCategory = parsePositiveInt(body.id_category);
  const tarifPerSesi = parsePositiveInt(body.tarif_per_sesi);
  const latarBelakang = typeof body.latar_belakang === 'string' ? body.latar_belakang.trim() : '';
  const deskripsiKeahlian = typeof body.deskripsi_keahlian === 'string' ? body.deskripsi_keahlian.trim() : '';
  const ajukanUlang = body.ajukan_ulang === true || body.ajukan_ulang === 'true';

  if (!idCategory) {
    return res.status(400).json({
      success: false,
      message: 'Kategori utama wajib dipilih dengan ID yang valid'
    });
  }

  if (!latarBelakang) {
    return res.status(400).json({
      success: false,
      message: 'Latar belakang wajib diisi'
    });
  }

  if (!deskripsiKeahlian) {
    return res.status(400).json({
      success: false,
      message: 'Deskripsi keahlian wajib diisi'
    });
  }

  if (!tarifPerSesi) {
    return res.status(400).json({
      success: false,
      message: 'Tarif per sesi harus berupa angka bulat lebih dari 0'
    });
  }

  try {
    const currentProfile = await fetchTutorProfileByUserId(req.user.id_user);
    if (!currentProfile) {
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    if (ajukanUlang && currentProfile.status_verifikasi !== 'ditolak') {
      return res.status(400).json({
        success: false,
        message: 'Pengajuan ulang hanya dapat dilakukan jika status verifikasi ditolak'
      });
    }

    const [categoryRows] = await pool.execute(
      'SELECT id_category FROM skill_categories WHERE id_category = ? LIMIT 1',
      [idCategory]
    );

    if (categoryRows.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Kategori keahlian tidak ditemukan'
      });
    }

    if (ajukanUlang) {
      await pool.execute(
        `UPDATE tutor_profiles
         SET id_category = ?,
             latar_belakang = ?,
             deskripsi_keahlian = ?,
             tarif_per_sesi = ?,
             status_verifikasi = 'menunggu',
             alasan_penolakan = NULL
         WHERE id_tutor = ?`,
        [idCategory, latarBelakang, deskripsiKeahlian, tarifPerSesi, currentProfile.id_tutor]
      );
    } else {
      await pool.execute(
        `UPDATE tutor_profiles
         SET id_category = ?,
             latar_belakang = ?,
             deskripsi_keahlian = ?,
             tarif_per_sesi = ?
         WHERE id_tutor = ?`,
        [idCategory, latarBelakang, deskripsiKeahlian, tarifPerSesi, currentProfile.id_tutor]
      );
    }

    const updatedProfile = await fetchTutorProfileByUserId(req.user.id_user);
    const documents = await fetchTutorDocuments(currentProfile.id_tutor);

    return res.status(200).json({
      success: true,
      message: ajukanUlang
        ? 'Profil diperbarui dan verifikasi berhasil diajukan ulang'
        : 'Profil keahlian tutor berhasil diperbarui',
      data: {
        ...updatedProfile,
        documents
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function resubmitVerification(req, res, next) {
  try {
    const profile = await fetchTutorProfileByUserId(req.user.id_user);
    if (!profile) {
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    if (profile.status_verifikasi !== 'ditolak') {
      return res.status(400).json({
        success: false,
        message: 'Pengajuan ulang hanya dapat dilakukan jika status verifikasi ditolak'
      });
    }

    if (
      !profile.id_category ||
      !profile.latar_belakang ||
      !profile.deskripsi_keahlian ||
      !profile.tarif_per_sesi ||
      Number(profile.tarif_per_sesi) <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: 'Lengkapi kategori, latar belakang, deskripsi keahlian, dan tarif sebelum mengajukan ulang'
      });
    }

    await pool.execute(
      `UPDATE tutor_profiles
       SET status_verifikasi = 'menunggu', alasan_penolakan = NULL
       WHERE id_tutor = ?`,
      [profile.id_tutor]
    );

    const updatedProfile = await fetchTutorProfileByUserId(req.user.id_user);

    return res.status(200).json({
      success: true,
      message: 'Pengajuan ulang verifikasi berhasil dikirim',
      data: updatedProfile
    });
  } catch (err) {
    return next(err);
  }
}

async function getMyDocuments(req, res, next) {
  try {
    const profile = await fetchTutorProfileByUserId(req.user.id_user);
    if (!profile) {
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const documents = await fetchTutorDocuments(profile.id_tutor);

    return res.status(200).json({
      success: true,
      message: 'Daftar dokumen sertifikat berhasil diambil',
      data: documents
    });
  } catch (err) {
    return next(err);
  }
}

async function uploadMyDocument(req, res, next) {
  const newFilePath = req.file ? toPublicPath('certificates', req.file.filename) : null;
  const body = req.body || {};
  const namaDokumen = typeof body.nama_dokumen === 'string' ? body.nama_dokumen.trim() : '';

  if (!newFilePath) {
    return res.status(400).json({
      success: false,
      message: 'File sertifikat wajib diunggah pada field sertifikat'
    });
  }

  if (!namaDokumen || namaDokumen.length > 150) {
    removeFileSafe(newFilePath);
    return res.status(400).json({
      success: false,
      message: 'Nama dokumen wajib diisi dan maksimal 150 karakter'
    });
  }

  try {
    const profile = await fetchTutorProfileByUserId(req.user.id_user);
    if (!profile) {
      removeFileSafe(newFilePath);
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const [result] = await pool.execute(
      `INSERT INTO tutor_documents (id_tutor, nama_dokumen, file_path)
       VALUES (?, ?, ?)`,
      [profile.id_tutor, namaDokumen, newFilePath]
    );

    const [createdRows] = await pool.execute(
      `SELECT id_document, id_tutor, nama_dokumen, file_path, created_at
       FROM tutor_documents
       WHERE id_document = ?
       LIMIT 1`,
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: 'Dokumen sertifikat berhasil diunggah',
      data: createdRows[0]
    });
  } catch (err) {
    removeFileSafe(newFilePath);
    return next(err);
  }
}

async function deleteMyDocument(req, res, next) {
  const idDocument = parsePositiveInt(req.params.idDocument);
  if (!idDocument) {
    return res.status(400).json({
      success: false,
      message: 'ID dokumen tidak valid'
    });
  }

  try {
    const profile = await fetchTutorProfileByUserId(req.user.id_user);
    if (!profile) {
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const [rows] = await pool.execute(
      `SELECT id_document, id_tutor, file_path
       FROM tutor_documents
       WHERE id_document = ?
       LIMIT 1`,
      [idDocument]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Dokumen sertifikat tidak ditemukan'
      });
    }

    const doc = rows[0];
    if (doc.id_tutor !== profile.id_tutor) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk dokumen milik tutor lain'
      });
    }

    await pool.execute(
      'DELETE FROM tutor_documents WHERE id_document = ? AND id_tutor = ?',
      [idDocument, profile.id_tutor]
    );

    removeFileSafe(doc.file_path);

    return res.status(200).json({
      success: true,
      message: 'Dokumen sertifikat berhasil dihapus'
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getPublicTutors,
  getPublicTutorById,
  getMyTutorProfile,
  updateMyTutorProfile,
  resubmitVerification,
  getMyDocuments,
  uploadMyDocument,
  deleteMyDocument
};