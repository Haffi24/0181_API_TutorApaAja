const pool = require('../config/db');

const MAX_MYSQL_INT = 2147483647;
const VALID_VERIFICATION_STATUSES = ['menunggu', 'terverifikasi', 'ditolak'];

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

async function safeRollback(connection) {
  if (!connection) {
    return;
  }
  try {
    await connection.rollback();
  } catch (rollbackErr) {
    console.error(rollbackErr);
  }
}

async function fetchAdminTutorDetailById(idTutor, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT
       tp.id_tutor,
       tp.id_user,
       u.nama,
       u.email,
       u.foto_profil,
       u.is_active,
       u.created_at,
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
     WHERE tp.id_tutor = ?
     LIMIT 1`,
    [idTutor]
  );

  if (rows.length === 0) {
    return null;
  }

  const [documents] = await executor.execute(
    `SELECT id_document, id_tutor, nama_dokumen, file_path, created_at
     FROM tutor_documents
     WHERE id_tutor = ?
     ORDER BY created_at DESC, id_document DESC`,
    [idTutor]
  );

  return {
    ...rows[0],
    documents
  };
}

async function getAdminTutors(req, res, next) {
  const hasStatus =
    req.query.status_verifikasi !== undefined &&
    String(req.query.status_verifikasi).trim() !== '';
  const statusVerifikasi = hasStatus
    ? String(req.query.status_verifikasi).trim().toLowerCase()
    : null;

  if (hasStatus && !VALID_VERIFICATION_STATUSES.includes(statusVerifikasi)) {
    return res.status(400).json({
      success: false,
      message: 'Filter status_verifikasi hanya boleh menunggu, terverifikasi, atau ditolak'
    });
  }

  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const parsedPage = parsePositiveInt(req.query.page);
  const parsedLimit = parsePositiveInt(req.query.limit);
  const page = parsedPage || 1;
  const limit = Math.min(parsedLimit || 20, 20);
  const offset = (page - 1) * limit;

  const conditions = [];
  const params = [];

  if (statusVerifikasi) {
    conditions.push('tp.status_verifikasi = ?');
    params.push(statusVerifikasi);
  }

  if (search) {
    conditions.push(
      '(u.nama LIKE ? OR u.email LIKE ? OR sc.nama_kategori LIKE ? OR tp.deskripsi_keahlian LIKE ?)'
    );
    const likeSearch = `%${search}%`;
    params.push(likeSearch, likeSearch, likeSearch, likeSearch);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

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
         tp.id_user,
         u.nama,
         u.email,
         u.foto_profil,
         u.is_active,
         u.created_at,
         tp.id_category,
         sc.nama_kategori,
         tp.tarif_per_sesi,
         tp.status_verifikasi,
         tp.alasan_penolakan,
         COALESCE(td.jumlah_dokumen, 0) AS jumlah_dokumen
       FROM tutor_profiles tp
       INNER JOIN users u ON u.id_user = tp.id_user
       LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
       LEFT JOIN (
         SELECT id_tutor, COUNT(*) AS jumlah_dokumen
         FROM tutor_documents
         GROUP BY id_tutor
       ) td ON td.id_tutor = tp.id_tutor
       ${whereClause}
       ORDER BY
         CASE tp.status_verifikasi
           WHEN 'menunggu' THEN 1
           WHEN 'ditolak' THEN 2
           WHEN 'terverifikasi' THEN 3
         END ASC,
         u.created_at DESC,
         tp.id_tutor DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const formattedRows = rows.map((row) => ({
      ...row,
      jumlah_dokumen: Number(row.jumlah_dokumen)
    }));

    return res.status(200).json({
      success: true,
      message: 'Daftar pengajuan verifikasi tutor berhasil diambil',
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

async function getAdminTutorById(req, res, next) {
  const idTutor = parsePositiveInt(req.params.id);
  if (!idTutor) {
    return res.status(400).json({
      success: false,
      message: 'ID tutor tidak valid'
    });
  }

  try {
    const tutor = await fetchAdminTutorDetailById(idTutor);
    if (!tutor) {
      return res.status(404).json({
        success: false,
        message: 'Data pengajuan tutor tidak ditemukan'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Detail pengajuan tutor berhasil diambil',
      data: tutor
    });
  } catch (err) {
    return next(err);
  }
}

async function approveTutor(req, res, next) {
  const idTutor = parsePositiveInt(req.params.id);
  if (!idTutor) {
    return res.status(400).json({
      success: false,
      message: 'ID tutor tidak valid'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT
         id_tutor,
         id_user,
         id_category,
         latar_belakang,
         deskripsi_keahlian,
         tarif_per_sesi,
         status_verifikasi
       FROM tutor_profiles
       WHERE id_tutor = ?
       LIMIT 1
       FOR UPDATE`,
      [idTutor]
    );

    if (rows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Data pengajuan tutor tidak ditemukan'
      });
    }

    const tutor = rows[0];
    if (tutor.status_verifikasi !== 'menunggu') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: `Tutor dengan status ${tutor.status_verifikasi} tidak dapat disetujui`
      });
    }

    const [userRows] = await connection.execute(
      'SELECT id_user, is_active FROM users WHERE id_user = ? LIMIT 1',
      [tutor.id_user]
    );

    if (userRows.length === 0 || Number(userRows[0].is_active) !== 1) {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Akun tutor sedang dinonaktifkan sehingga tidak dapat diverifikasi'
      });
    }

    const latarBelakang = typeof tutor.latar_belakang === 'string'
      ? tutor.latar_belakang.trim()
      : '';
    const deskripsiKeahlian = typeof tutor.deskripsi_keahlian === 'string'
      ? tutor.deskripsi_keahlian.trim()
      : '';

    if (
      !tutor.id_category ||
      !latarBelakang ||
      !deskripsiKeahlian ||
      !tutor.tarif_per_sesi ||
      Number(tutor.tarif_per_sesi) <= 0
    ) {
      await safeRollback(connection);
      return res.status(400).json({
        success: false,
        message: 'Profil keahlian tutor belum lengkap (kategori, latar belakang, deskripsi, dan tarif wajib terisi)'
      });
    }

    const [updateResult] = await connection.execute(
      `UPDATE tutor_profiles
       SET status_verifikasi = 'terverifikasi', alasan_penolakan = NULL
       WHERE id_tutor = ? AND status_verifikasi = 'menunggu'`,
      [idTutor]
    );

    if (updateResult.affectedRows === 0) {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Status verifikasi tutor telah berubah dan tidak dapat disetujui'
      });
    }

    const updatedTutor = await fetchAdminTutorDetailById(idTutor, connection);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: 'Tutor berhasil diverifikasi',
      data: updatedTutor
    });
  } catch (err) {
    await safeRollback(connection);
    return next(err);
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function rejectTutor(req, res, next) {
  const idTutor = parsePositiveInt(req.params.id);
  if (!idTutor) {
    return res.status(400).json({
      success: false,
      message: 'ID tutor tidak valid'
    });
  }

  const body = req.body || {};
  const alasanPenolakan = typeof body.alasan_penolakan === 'string'
    ? body.alasan_penolakan.trim()
    : '';

  if (!alasanPenolakan) {
    return res.status(400).json({
      success: false,
      message: 'Alasan penolakan wajib diisi'
    });
  }

  if (alasanPenolakan.length > 255) {
    return res.status(400).json({
      success: false,
      message: 'Alasan penolakan maksimal 255 karakter'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT id_tutor, status_verifikasi
       FROM tutor_profiles
       WHERE id_tutor = ?
       LIMIT 1
       FOR UPDATE`,
      [idTutor]
    );

    if (rows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Data pengajuan tutor tidak ditemukan'
      });
    }

    const tutor = rows[0];
    if (tutor.status_verifikasi !== 'menunggu') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: `Tutor dengan status ${tutor.status_verifikasi} tidak dapat ditolak`
      });
    }

    const [updateResult] = await connection.execute(
      `UPDATE tutor_profiles
       SET status_verifikasi = 'ditolak', alasan_penolakan = ?
       WHERE id_tutor = ? AND status_verifikasi = 'menunggu'`,
      [alasanPenolakan, idTutor]
    );

    if (updateResult.affectedRows === 0) {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Status verifikasi tutor telah berubah dan tidak dapat ditolak'
      });
    }

    const updatedTutor = await fetchAdminTutorDetailById(idTutor, connection);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: 'Pengajuan tutor ditolak beserta alasan penolakan',
      data: updatedTutor
    });
  } catch (err) {
    await safeRollback(connection);
    return next(err);
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

module.exports = {
  getAdminTutors,
  getAdminTutorById,
  approveTutor,
  rejectTutor
};