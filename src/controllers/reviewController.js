const pool = require('../config/db');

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

function parseRating(value) {
  if (typeof value === 'boolean' || value === null || value === undefined) {
    return null;
  }
  const str = String(value).trim();
  if (!/^[1-5]$/.test(str)) {
    return null;
  }
  return Number(str);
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

async function fetchTutorIdByUserId(idUser, executor = pool) {
  const [rows] = await executor.execute(
    'SELECT id_tutor FROM tutor_profiles WHERE id_user = ? LIMIT 1',
    [idUser]
  );
  return rows.length > 0 ? rows[0].id_tutor : null;
}

async function fetchReviewDetailById(idReview, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT
       r.id_review,
       r.id_booking,
       r.id_murid,
       um.nama AS nama_murid,
       um.foto_profil AS foto_murid,
       r.id_tutor,
       ut.nama AS nama_tutor,
       ut.foto_profil AS foto_tutor,
       sc.nama_kategori,
       DATE_FORMAT(s.tanggal, '%Y-%m-%d') AS tanggal,
       s.jam_mulai,
       s.jam_selesai,
       r.rating,
       r.komentar
     FROM reviews r
     INNER JOIN bookings b ON b.id_booking = r.id_booking
     INNER JOIN users um ON um.id_user = r.id_murid
     INNER JOIN tutor_profiles tp ON tp.id_tutor = r.id_tutor
     INNER JOIN users ut ON ut.id_user = tp.id_user
     LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
     INNER JOIN availability_schedules s ON s.id_schedule = b.id_schedule
     WHERE r.id_review = ?
     LIMIT 1`,
    [idReview]
  );
  return rows[0] || null;
}

async function createReview(req, res, next) {
  const body = req.body || {};
  const idBooking = parsePositiveInt(body.id_booking);
  const rating = parseRating(body.rating);

  if (!idBooking) {
    return res.status(400).json({
      success: false,
      message: 'ID booking wajib diisi dengan angka bulat positif'
    });
  }

  if (!rating) {
    return res.status(400).json({
      success: false,
      message: 'Rating wajib berupa angka bulat dari 1 sampai 5'
    });
  }

  if (body.komentar !== undefined && body.komentar !== null && typeof body.komentar !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Komentar ulasan harus berupa teks'
    });
  }

  const trimmedKomentar = typeof body.komentar === 'string' ? body.komentar.trim() : '';
  if (trimmedKomentar.length > 500) {
    return res.status(400).json({
      success: false,
      message: 'Komentar ulasan maksimal 500 karakter'
    });
  }

  const komentar = trimmedKomentar || null;

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [bookingRows] = await connection.execute(
      `SELECT id_booking, id_murid, id_tutor, status_booking
       FROM bookings
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [idBooking]
    );

    if (bookingRows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Booking tidak ditemukan'
      });
    }

    const booking = bookingRows[0];
    if (booking.id_murid !== req.user.id_user) {
      await safeRollback(connection);
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk memberi ulasan pada booking milik pengguna lain'
      });
    }

    if (booking.status_booking !== 'selesai') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Ulasan hanya dapat diberikan untuk booking yang sudah selesai'
      });
    }

    const [existingRows] = await connection.execute(
      `SELECT id_review
       FROM reviews
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [idBooking]
    );

    if (existingRows.length > 0) {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Booking ini sudah memiliki ulasan'
      });
    }

    const [insertResult] = await connection.execute(
      `INSERT INTO reviews (id_booking, id_murid, id_tutor, rating, komentar)
       VALUES (?, ?, ?, ?, ?)`,
      [idBooking, booking.id_murid, booking.id_tutor, rating, komentar]
    );

    const reviewData = await fetchReviewDetailById(insertResult.insertId, connection);
    await connection.commit();

    return res.status(201).json({
      success: true,
      message: 'Ulasan berhasil dikirim',
      data: reviewData
    });
  } catch (err) {
    await safeRollback(connection);
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        success: false,
        message: 'Booking ini sudah memiliki ulasan'
      });
    }
    return next(err);
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function getReviewsByTutor(req, res, next) {
  const idTutor = parsePositiveInt(req.params.idTutor);
  if (!idTutor) {
    return res.status(400).json({
      success: false,
      message: 'ID tutor tidak valid'
    });
  }

  const parsedPage = parsePositiveInt(req.query.page);
  const parsedLimit = parsePositiveInt(req.query.limit);
  const page = parsedPage || 1;
  const limit = Math.min(parsedLimit || 20, 20);
  const offset = (page - 1) * limit;

  try {
    const [tutorRows] = await pool.execute(
      `SELECT tp.id_tutor
       FROM tutor_profiles tp
       INNER JOIN users u ON u.id_user = tp.id_user
       WHERE tp.id_tutor = ?
         AND tp.status_verifikasi = 'terverifikasi'
         AND u.is_active = 1
       LIMIT 1`,
      [idTutor]
    );

    if (tutorRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Tutor terverifikasi tidak ditemukan'
      });
    }

    const [summaryRows] = await pool.execute(
      `SELECT
         COUNT(*) AS jumlah_ulasan,
         COALESCE(AVG(rating), 0) AS rata_rata_rating
       FROM reviews
       WHERE id_tutor = ?`,
      [idTutor]
    );

    const totalData = Number(summaryRows[0].jumlah_ulasan);
    const totalPages = Math.ceil(totalData / limit) || 1;
    const rataRataRating = totalData > 0
      ? Number(Number(summaryRows[0].rata_rata_rating).toFixed(1))
      : 0;

    const [rows] = await pool.query(
      `SELECT
         r.id_review,
         r.id_booking,
         r.id_tutor,
         r.rating,
         r.komentar,
         u.nama AS nama_murid,
         u.foto_profil AS foto_murid
       FROM reviews r
       INNER JOIN users u ON u.id_user = r.id_murid
       WHERE r.id_tutor = ?
       ORDER BY r.id_review DESC
       LIMIT ? OFFSET ?`,
      [idTutor, limit, offset]
    );

    return res.status(200).json({
      success: true,
      message: 'Daftar ulasan tutor berhasil diambil',
      summary: {
        rata_rata_rating: rataRataRating,
        jumlah_ulasan: totalData
      },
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

async function getMyReviews(req, res, next) {
  const parsedPage = parsePositiveInt(req.query.page);
  const parsedLimit = parsePositiveInt(req.query.limit);
  const page = parsedPage || 1;
  const limit = Math.min(parsedLimit || 20, 20);
  const offset = (page - 1) * limit;

  try {
    let whereClause = '';
    let filterParams = [];

    if (req.user.role === 'murid') {
      whereClause = 'WHERE r.id_murid = ?';
      filterParams = [req.user.id_user];
    } else if (req.user.role === 'tutor') {
      const idTutor = await fetchTutorIdByUserId(req.user.id_user);
      if (!idTutor) {
        return res.status(404).json({
          success: false,
          message: 'Profil tutor tidak ditemukan'
        });
      }
      whereClause = 'WHERE r.id_tutor = ?';
      filterParams = [idTutor];
    } else {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk peran pengguna ini'
      });
    }

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM reviews r
       ${whereClause}`,
      filterParams
    );

    const totalData = Number(countRows[0].total);
    const totalPages = Math.ceil(totalData / limit) || 1;

    const [rows] = await pool.query(
      `SELECT
         r.id_review,
         r.id_booking,
         r.id_murid,
         um.nama AS nama_murid,
         um.foto_profil AS foto_murid,
         r.id_tutor,
         ut.nama AS nama_tutor,
         ut.foto_profil AS foto_tutor,
         sc.nama_kategori,
         DATE_FORMAT(s.tanggal, '%Y-%m-%d') AS tanggal,
         s.jam_mulai,
         s.jam_selesai,
         r.rating,
         r.komentar
       FROM reviews r
       INNER JOIN bookings b ON b.id_booking = r.id_booking
       INNER JOIN users um ON um.id_user = r.id_murid
       INNER JOIN tutor_profiles tp ON tp.id_tutor = r.id_tutor
       INNER JOIN users ut ON ut.id_user = tp.id_user
       LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
       INNER JOIN availability_schedules s ON s.id_schedule = b.id_schedule
       ${whereClause}
       ORDER BY r.id_review DESC
       LIMIT ? OFFSET ?`,
      [...filterParams, limit, offset]
    );

    return res.status(200).json({
      success: true,
      message: 'Daftar ulasan berhasil diambil',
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

async function getReviewByBookingId(req, res, next) {
  const idBooking = parsePositiveInt(req.params.idBooking);
  if (!idBooking) {
    return res.status(400).json({
      success: false,
      message: 'ID booking tidak valid'
    });
  }

  try {
    const [bookingRows] = await pool.execute(
      `SELECT id_booking, id_murid, id_tutor
       FROM bookings
       WHERE id_booking = ?
       LIMIT 1`,
      [idBooking]
    );

    if (bookingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Booking tidak ditemukan'
      });
    }

    const booking = bookingRows[0];
    if (req.user.role === 'murid' && booking.id_murid !== req.user.id_user) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk ulasan pada booking milik pengguna lain'
      });
    }

    if (req.user.role === 'tutor') {
      const idTutor = await fetchTutorIdByUserId(req.user.id_user);
      if (!idTutor || booking.id_tutor !== idTutor) {
        return res.status(403).json({
          success: false,
          message: 'Akses ditolak untuk ulasan pada booking milik tutor lain'
        });
      }
    }

    const [reviewRows] = await pool.execute(
      'SELECT id_review FROM reviews WHERE id_booking = ? LIMIT 1',
      [idBooking]
    );

    if (reviewRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Ulasan untuk booking ini belum tersedia'
      });
    }

    const review = await fetchReviewDetailById(reviewRows[0].id_review);

    return res.status(200).json({
      success: true,
      message: 'Detail ulasan booking berhasil diambil',
      data: review
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createReview,
  getReviewsByTutor,
  getMyReviews,
  getReviewByBookingId
};