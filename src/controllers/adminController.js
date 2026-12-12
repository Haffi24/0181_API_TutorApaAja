const pool = require('../config/db');

const MAX_MYSQL_INT = 2147483647;
const VALID_VERIFICATION_STATUSES = ['menunggu', 'terverifikasi', 'ditolak'];
const VALID_ROLES = ['murid', 'tutor', 'admin'];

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

function parseBooleanFlag(value) {
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (typeof value === 'number') {
    if (value === 1) return 1;
    if (value === 0) return 0;
    return null;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === '1' || normalized === 'true') return 1;
    if (normalized === '0' || normalized === 'false') return 0;
  }
  return null;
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

async function fetchAdminUserDetailById(idUser, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT
       u.id_user,
       u.nama,
       u.email,
       u.role,
       u.foto_profil,
       u.is_active,
       u.created_at
     FROM users u
     WHERE u.id_user = ?
     LIMIT 1`,
    [idUser]
  );

  if (rows.length === 0) {
    return null;
  }

  const user = { ...rows[0] };

  if (user.role === 'tutor') {
    const [tutorRows] = await executor.execute(
      `SELECT
         tp.id_tutor,
         tp.id_category,
         sc.nama_kategori,
         tp.tarif_per_sesi,
         tp.status_verifikasi,
         tp.alasan_penolakan
       FROM tutor_profiles tp
       LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
       WHERE tp.id_user = ?
       LIMIT 1`,
      [idUser]
    );
    user.tutor_profile = tutorRows[0] || null;
  }

  const [tokenRows] = await executor.execute(
    `SELECT COUNT(*) AS total
     FROM refresh_tokens
     WHERE id_user = ?
       AND revoked = 0
       AND expires_at > NOW()`,
    [idUser]
  );

  user.aktif_refresh_tokens = Number(tokenRows[0].total);

  return user;
}

async function getAdminDashboard(req, res, next) {
  try {
    const [
      [userRows],
      [tutorRows],
      [categoryRows],
      [bookingRows],
      [paymentRows],
      [reviewRows]
    ] = await Promise.all([
      pool.execute(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN role = 'murid' THEN 1 ELSE 0 END) AS total_murid,
           SUM(CASE WHEN role = 'tutor' THEN 1 ELSE 0 END) AS total_tutor,
           SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS total_admin,
           SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS aktif,
           SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS nonaktif
         FROM users`
      ),
      pool.execute(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status_verifikasi = 'menunggu' THEN 1 ELSE 0 END) AS menunggu,
           SUM(CASE WHEN status_verifikasi = 'terverifikasi' THEN 1 ELSE 0 END) AS terverifikasi,
           SUM(CASE WHEN status_verifikasi = 'ditolak' THEN 1 ELSE 0 END) AS ditolak
         FROM tutor_profiles`
      ),
      pool.execute(
        `SELECT COUNT(*) AS total
         FROM skill_categories`
      ),
      pool.execute(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status_booking = 'menunggu' THEN 1 ELSE 0 END) AS menunggu,
           SUM(CASE WHEN status_booking = 'dikonfirmasi' THEN 1 ELSE 0 END) AS dikonfirmasi,
           SUM(CASE WHEN status_booking = 'ditolak' THEN 1 ELSE 0 END) AS ditolak,
           SUM(CASE WHEN status_booking = 'dibatalkan' THEN 1 ELSE 0 END) AS dibatalkan,
           SUM(CASE WHEN status_booking = 'selesai' THEN 1 ELSE 0 END) AS selesai
         FROM bookings`
      ),
      pool.execute(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status_bayar = 'belum_dibayar' THEN 1 ELSE 0 END) AS belum_dibayar,
           SUM(CASE WHEN status_bayar = 'menunggu' THEN 1 ELSE 0 END) AS menunggu,
           SUM(CASE WHEN status_bayar = 'terkonfirmasi' THEN 1 ELSE 0 END) AS terkonfirmasi,
           SUM(CASE WHEN status_bayar = 'ditolak' THEN 1 ELSE 0 END) AS ditolak,
           COALESCE(
             SUM(CASE WHEN status_bayar = 'terkonfirmasi' THEN nominal ELSE 0 END),
             0
           ) AS total_nominal_terkonfirmasi
         FROM payments`
      ),
      pool.execute(
        `SELECT
           COUNT(*) AS total_ulasan,
           COALESCE(AVG(rating), 0) AS rata_rata_rating
         FROM reviews`
      )
    ]);

    const userStats = userRows[0] || {};
    const tutorStats = tutorRows[0] || {};
    const categoryStats = categoryRows[0] || {};
    const bookingStats = bookingRows[0] || {};
    const paymentStats = paymentRows[0] || {};
    const reviewStats = reviewRows[0] || {};

    const totalUlasan = Number(reviewStats.total_ulasan || 0);
    const rataRataRating = totalUlasan > 0
      ? Number(Number(reviewStats.rata_rata_rating).toFixed(1))
      : 0;

    return res.status(200).json({
      success: true,
      message: 'Ringkasan dashboard admin berhasil diambil',
      data: {
        users: {
          total: Number(userStats.total || 0),
          murid: Number(userStats.total_murid || 0),
          tutor: Number(userStats.total_tutor || 0),
          admin: Number(userStats.total_admin || 0),
          aktif: Number(userStats.aktif || 0),
          nonaktif: Number(userStats.nonaktif || 0)
        },
        tutors: {
          total: Number(tutorStats.total || 0),
          menunggu: Number(tutorStats.menunggu || 0),
          terverifikasi: Number(tutorStats.terverifikasi || 0),
          ditolak: Number(tutorStats.ditolak || 0)
        },
        categories: {
          total: Number(categoryStats.total || 0)
        },
        bookings: {
          total: Number(bookingStats.total || 0),
          menunggu: Number(bookingStats.menunggu || 0),
          dikonfirmasi: Number(bookingStats.dikonfirmasi || 0),
          ditolak: Number(bookingStats.ditolak || 0),
          dibatalkan: Number(bookingStats.dibatalkan || 0),
          selesai: Number(bookingStats.selesai || 0)
        },
        payments: {
          total: Number(paymentStats.total || 0),
          belum_dibayar: Number(paymentStats.belum_dibayar || 0),
          menunggu: Number(paymentStats.menunggu || 0),
          terkonfirmasi: Number(paymentStats.terkonfirmasi || 0),
          ditolak: Number(paymentStats.ditolak || 0),
          total_nominal_terkonfirmasi: Number(paymentStats.total_nominal_terkonfirmasi || 0)
        },
        reviews: {
          total_ulasan: totalUlasan,
          rata_rata_rating: rataRataRating
        },
        antrean_tindakan: {
          verifikasi_tutor_menunggu: Number(tutorStats.menunggu || 0),
          verifikasi_pembayaran_menunggu: Number(paymentStats.menunggu || 0)
        }
      }
    });
  } catch (err) {
    return next(err);
  }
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

async function getAdminUsers(req, res, next) {
  const hasRole = req.query.role !== undefined && String(req.query.role).trim() !== '';
  const role = hasRole ? String(req.query.role).trim().toLowerCase() : null;

  if (hasRole && !VALID_ROLES.includes(role)) {
    return res.status(400).json({
      success: false,
      message: 'Filter role hanya boleh murid, tutor, atau admin'
    });
  }

  const hasIsActive = req.query.is_active !== undefined && String(req.query.is_active).trim() !== '';
  const isActive = hasIsActive ? parseBooleanFlag(req.query.is_active) : null;

  if (hasIsActive && isActive === null) {
    return res.status(400).json({
      success: false,
      message: 'Filter is_active hanya boleh 0, 1, true, atau false'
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

  if (role) {
    conditions.push('u.role = ?');
    params.push(role);
  }

  if (isActive !== null) {
    conditions.push('u.is_active = ?');
    params.push(isActive);
  }

  if (search) {
    conditions.push('(u.nama LIKE ? OR u.email LIKE ?)');
    const likeSearch = `%${search}%`;
    params.push(likeSearch, likeSearch);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM users u
       ${whereClause}`,
      params
    );

    const totalData = Number(countRows[0].total);
    const totalPages = Math.ceil(totalData / limit) || 1;

    const [rows] = await pool.query(
      `SELECT
         u.id_user,
         u.nama,
         u.email,
         u.role,
         u.foto_profil,
         u.is_active,
         u.created_at,
         tp.id_tutor,
         tp.status_verifikasi
       FROM users u
       LEFT JOIN tutor_profiles tp ON tp.id_user = u.id_user
       ${whereClause}
       ORDER BY u.created_at DESC, u.id_user DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.status(200).json({
      success: true,
      message: 'Daftar pengguna berhasil diambil',
      data: rows,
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

async function getAdminUserById(req, res, next) {
  const idUser = parsePositiveInt(req.params.id);
  if (!idUser) {
    return res.status(400).json({
      success: false,
      message: 'ID pengguna tidak valid'
    });
  }

  try {
    const user = await fetchAdminUserDetailById(idUser);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Pengguna tidak ditemukan'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Detail pengguna berhasil diambil',
      data: user
    });
  } catch (err) {
    return next(err);
  }
}

async function updateAdminUserStatus(req, res, next) {
  const idUser = parsePositiveInt(req.params.id);
  if (!idUser) {
    return res.status(400).json({
      success: false,
      message: 'ID pengguna tidak valid'
    });
  }

  const body = req.body || {};
  const isActive = parseBooleanFlag(body.is_active);
  if (isActive === null) {
    return res.status(400).json({
      success: false,
      message: 'Field is_active wajib diisi dengan 0, 1, true, atau false'
    });
  }

  if (idUser === req.user.id_user) {
    return res.status(400).json({
      success: false,
      message: 'Admin tidak dapat mengubah status aktif akun sendiri'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT id_user, role, is_active
       FROM users
       WHERE id_user = ?
       LIMIT 1
       FOR UPDATE`,
      [idUser]
    );

    if (rows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Pengguna tidak ditemukan'
      });
    }

    const targetUser = rows[0];
    if (targetUser.role === 'admin') {
      await safeRollback(connection);
      return res.status(403).json({
        success: false,
        message: 'Status aktif akun admin tidak dapat diubah'
      });
    }

    await connection.execute(
      'UPDATE users SET is_active = ? WHERE id_user = ?',
      [isActive, idUser]
    );

    let revokedTokens = 0;
    if (isActive === 0) {
      const [revokeResult] = await connection.execute(
        `UPDATE refresh_tokens
         SET revoked = 1
         WHERE id_user = ? AND revoked = 0`,
        [idUser]
      );
      revokedTokens = revokeResult.affectedRows;
    }

    const updatedUser = await fetchAdminUserDetailById(idUser, connection);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: isActive === 1
        ? 'Akun pengguna berhasil diaktifkan'
        : 'Akun pengguna berhasil dinonaktifkan dan sesi login dicabut',
      data: {
        ...updatedUser,
        revoked_tokens: revokedTokens
      }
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
  getAdminDashboard,
  getAdminTutors,
  getAdminTutorById,
  approveTutor,
  rejectTutor,
  getAdminUsers,
  getAdminUserById,
  updateAdminUserStatus
};