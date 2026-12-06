const pool = require('../config/db');

const MAX_MYSQL_INT = 2147483647;
const VALID_BOOKING_STATUSES = [
  'menunggu',
  'dikonfirmasi',
  'ditolak',
  'dibatalkan',
  'selesai'
];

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

function getNowLocalStrings() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  };
}

function isSlotInPast(tanggal, jamMulai) {
  const now = getNowLocalStrings();
  if (tanggal < now.date) {
    return true;
  }
  if (tanggal === now.date && jamMulai <= now.time) {
    return true;
  }
  return false;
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

async function fetchBookingDetailById(idBooking, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT
       b.id_booking,
       b.id_murid,
       um.nama AS nama_murid,
       um.foto_profil AS foto_murid,
       b.id_tutor,
       ut.nama AS nama_tutor,
       ut.foto_profil AS foto_tutor,
       tp.id_category,
       sc.nama_kategori,
       b.id_schedule,
       DATE_FORMAT(s.tanggal, '%Y-%m-%d') AS tanggal,
       s.jam_mulai,
       s.jam_selesai,
       s.status_slot,
       b.biaya_sesi,
       b.status_booking,
       b.created_at,
       p.id_payment,
       p.nominal AS nominal_bayar,
       p.metode_simulasi,
       p.bukti_gambar,
       COALESCE(p.status_bayar, 'belum_dibayar') AS status_bayar,
       r.id_review,
       r.rating,
       r.komentar
     FROM bookings b
     INNER JOIN users um ON um.id_user = b.id_murid
     INNER JOIN tutor_profiles tp ON tp.id_tutor = b.id_tutor
     INNER JOIN users ut ON ut.id_user = tp.id_user
     LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
     INNER JOIN availability_schedules s ON s.id_schedule = b.id_schedule
     LEFT JOIN payments p ON p.id_booking = b.id_booking
     LEFT JOIN reviews r ON r.id_booking = b.id_booking
     WHERE b.id_booking = ?
     LIMIT 1`,
    [idBooking]
  );
  return rows[0] || null;
}

async function createBooking(req, res, next) {
  const body = req.body || {};
  const idSchedule = parsePositiveInt(body.id_schedule);
  const hasIdTutor = body.id_tutor !== undefined && body.id_tutor !== null && String(body.id_tutor).trim() !== '';
  const expectedIdTutor = hasIdTutor ? parsePositiveInt(body.id_tutor) : null;

  if (!idSchedule) {
    return res.status(400).json({
      success: false,
      message: 'ID slot jadwal wajib diisi dengan angka bulat positif'
    });
  }

  if (hasIdTutor && !expectedIdTutor) {
    return res.status(400).json({
      success: false,
      message: 'ID tutor tidak valid'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [slotRows] = await connection.execute(
      `SELECT
         s.id_schedule,
         s.id_tutor,
         DATE_FORMAT(s.tanggal, '%Y-%m-%d') AS tanggal,
         s.jam_mulai,
         s.jam_selesai,
         s.status_slot,
         tp.id_user AS id_user_tutor,
         tp.tarif_per_sesi,
         tp.status_verifikasi,
         u.is_active AS tutor_is_active
       FROM availability_schedules s
       INNER JOIN tutor_profiles tp ON tp.id_tutor = s.id_tutor
       INNER JOIN users u ON u.id_user = tp.id_user
       WHERE s.id_schedule = ?
       FOR UPDATE`,
      [idSchedule]
    );

    if (slotRows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Slot jadwal tidak ditemukan'
      });
    }

    const slot = slotRows[0];

    if (expectedIdTutor && slot.id_tutor !== expectedIdTutor) {
      await safeRollback(connection);
      return res.status(400).json({
        success: false,
        message: 'Slot jadwal tidak sesuai dengan tutor yang dipilih'
      });
    }

    if (slot.id_user_tutor === req.user.id_user) {
      await safeRollback(connection);
      return res.status(400).json({
        success: false,
        message: 'Tidak dapat memesan jadwal milik sendiri'
      });
    }

    if (slot.status_verifikasi !== 'terverifikasi' || Number(slot.tutor_is_active) !== 1) {
      await safeRollback(connection);
      return res.status(400).json({
        success: false,
        message: 'Tutor belum terverifikasi atau akun sedang tidak aktif'
      });
    }

    const biayaSesi = Number(slot.tarif_per_sesi);
    if (!Number.isSafeInteger(biayaSesi) || biayaSesi <= 0) {
      await safeRollback(connection);
      return res.status(400).json({
        success: false,
        message: 'Tarif sesi tutor belum diatur dengan valid'
      });
    }

    if (isSlotInPast(slot.tanggal, slot.jam_mulai)) {
      await safeRollback(connection);
      return res.status(400).json({
        success: false,
        message: 'Slot jadwal sudah lewat dan tidak dapat dipesan'
      });
    }

    if (slot.status_slot !== 'tersedia') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal sudah dipesan pengguna lain'
      });
    }

    const [lockResult] = await connection.execute(
      `UPDATE availability_schedules
       SET status_slot = 'dipesan'
       WHERE id_schedule = ? AND status_slot = 'tersedia'`,
      [idSchedule]
    );

    if (lockResult.affectedRows === 0) {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal sudah dipesan pengguna lain'
      });
    }

    const [insertResult] = await connection.execute(
      `INSERT INTO bookings (id_murid, id_tutor, id_schedule, biaya_sesi, status_booking)
       VALUES (?, ?, ?, ?, 'menunggu')`,
      [req.user.id_user, slot.id_tutor, idSchedule, biayaSesi]
    );

    const bookingData = await fetchBookingDetailById(insertResult.insertId, connection);
    await connection.commit();

    return res.status(201).json({
      success: true,
      message: 'Booking berhasil dibuat dan menunggu konfirmasi tutor',
      data: bookingData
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

async function getBookings(req, res, next) {
  const hasStatus = req.query.status_booking !== undefined && String(req.query.status_booking).trim() !== '';
  const statusBooking = hasStatus ? String(req.query.status_booking).trim().toLowerCase() : null;

  if (hasStatus && !VALID_BOOKING_STATUSES.includes(statusBooking)) {
    return res.status(400).json({
      success: false,
      message: 'Filter status_booking tidak valid'
    });
  }

  const parsedPage = parsePositiveInt(req.query.page);
  const parsedLimit = parsePositiveInt(req.query.limit);
  const page = parsedPage || 1;
  const limit = Math.min(parsedLimit || 20, 20);
  const offset = (page - 1) * limit;

  const conditions = [];
  const params = [];

  try {
    if (req.user.role === 'murid') {
      conditions.push('b.id_murid = ?');
      params.push(req.user.id_user);
    } else if (req.user.role === 'tutor') {
      const idTutor = await fetchTutorIdByUserId(req.user.id_user);
      if (!idTutor) {
        return res.status(404).json({
          success: false,
          message: 'Profil tutor tidak ditemukan'
        });
      }
      conditions.push('b.id_tutor = ?');
      params.push(idTutor);
    } else if (req.user.role === 'admin') {
      const hasTutorFilter = req.query.id_tutor !== undefined && String(req.query.id_tutor).trim() !== '';
      if (hasTutorFilter) {
        const filterTutor = parsePositiveInt(req.query.id_tutor);
        if (!filterTutor) {
          return res.status(400).json({
            success: false,
            message: 'Filter id_tutor tidak valid'
          });
        }
        conditions.push('b.id_tutor = ?');
        params.push(filterTutor);
      }

      const hasMuridFilter = req.query.id_murid !== undefined && String(req.query.id_murid).trim() !== '';
      if (hasMuridFilter) {
        const filterMurid = parsePositiveInt(req.query.id_murid);
        if (!filterMurid) {
          return res.status(400).json({
            success: false,
            message: 'Filter id_murid tidak valid'
          });
        }
        conditions.push('b.id_murid = ?');
        params.push(filterMurid);
      }
    }

    if (statusBooking) {
      conditions.push('b.status_booking = ?');
      params.push(statusBooking);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM bookings b
       ${whereClause}`,
      params
    );

    const totalData = Number(countRows[0].total);
    const totalPages = Math.ceil(totalData / limit) || 1;

    const [rows] = await pool.query(
      `SELECT
         b.id_booking,
         b.id_murid,
         um.nama AS nama_murid,
         um.foto_profil AS foto_murid,
         b.id_tutor,
         ut.nama AS nama_tutor,
         ut.foto_profil AS foto_tutor,
         sc.nama_kategori,
         b.id_schedule,
         DATE_FORMAT(s.tanggal, '%Y-%m-%d') AS tanggal,
         s.jam_mulai,
         s.jam_selesai,
         b.biaya_sesi,
         b.status_booking,
         b.created_at,
         p.id_payment,
         p.metode_simulasi,
         COALESCE(p.status_bayar, 'belum_dibayar') AS status_bayar,
         r.id_review,
         r.rating
       FROM bookings b
       INNER JOIN users um ON um.id_user = b.id_murid
       INNER JOIN tutor_profiles tp ON tp.id_tutor = b.id_tutor
       INNER JOIN users ut ON ut.id_user = tp.id_user
       LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
       INNER JOIN availability_schedules s ON s.id_schedule = b.id_schedule
       LEFT JOIN payments p ON p.id_booking = b.id_booking
       LEFT JOIN reviews r ON r.id_booking = b.id_booking
       ${whereClause}
       ORDER BY b.created_at DESC, b.id_booking DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.status(200).json({
      success: true,
      message: 'Daftar booking berhasil diambil',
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

async function getBookingById(req, res, next) {
  const idBooking = parsePositiveInt(req.params.id);
  if (!idBooking) {
    return res.status(400).json({
      success: false,
      message: 'ID booking tidak valid'
    });
  }

  try {
    const booking = await fetchBookingDetailById(idBooking);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking tidak ditemukan'
      });
    }

    if (req.user.role === 'murid' && booking.id_murid !== req.user.id_user) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk booking milik pengguna lain'
      });
    }

    if (req.user.role === 'tutor') {
      const idTutor = await fetchTutorIdByUserId(req.user.id_user);
      if (!idTutor || booking.id_tutor !== idTutor) {
        return res.status(403).json({
          success: false,
          message: 'Akses ditolak untuk booking milik tutor lain'
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Detail booking berhasil diambil',
      data: booking
    });
  } catch (err) {
    return next(err);
  }
}

async function confirmBooking(req, res, next) {
  const idBooking = parsePositiveInt(req.params.id);
  if (!idBooking) {
    return res.status(400).json({
      success: false,
      message: 'ID booking tidak valid'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const idTutor = await fetchTutorIdByUserId(req.user.id_user, connection);
    if (!idTutor) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const [rows] = await connection.execute(
      `SELECT id_booking, id_murid, id_tutor, id_schedule, status_booking
       FROM bookings
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [idBooking]
    );

    if (rows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Booking tidak ditemukan'
      });
    }

    const booking = rows[0];
    if (booking.id_tutor !== idTutor) {
      await safeRollback(connection);
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk booking milik tutor lain'
      });
    }

    if (booking.status_booking !== 'menunggu') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: `Booking dengan status ${booking.status_booking} tidak dapat dikonfirmasi`
      });
    }

    await connection.execute(
      `UPDATE bookings
       SET status_booking = 'dikonfirmasi'
       WHERE id_booking = ? AND status_booking = 'menunggu'`,
      [idBooking]
    );

    const updatedBooking = await fetchBookingDetailById(idBooking, connection);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: 'Booking berhasil dikonfirmasi',
      data: updatedBooking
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

async function rejectBooking(req, res, next) {
  const idBooking = parsePositiveInt(req.params.id);
  if (!idBooking) {
    return res.status(400).json({
      success: false,
      message: 'ID booking tidak valid'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const idTutor = await fetchTutorIdByUserId(req.user.id_user, connection);
    if (!idTutor) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const [rows] = await connection.execute(
      `SELECT id_booking, id_murid, id_tutor, id_schedule, status_booking
       FROM bookings
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [idBooking]
    );

    if (rows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Booking tidak ditemukan'
      });
    }

    const booking = rows[0];
    if (booking.id_tutor !== idTutor) {
      await safeRollback(connection);
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk booking milik tutor lain'
      });
    }

    if (booking.status_booking !== 'menunggu') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: `Booking dengan status ${booking.status_booking} tidak dapat ditolak`
      });
    }

    await connection.execute(
      `UPDATE bookings
       SET status_booking = 'ditolak'
       WHERE id_booking = ? AND status_booking = 'menunggu'`,
      [idBooking]
    );

    await connection.execute(
      `UPDATE availability_schedules
       SET status_slot = 'tersedia'
       WHERE id_schedule = ? AND status_slot = 'dipesan'`,
      [booking.id_schedule]
    );

    const updatedBooking = await fetchBookingDetailById(idBooking, connection);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: 'Booking berhasil ditolak dan slot jadwal dibuka kembali',
      data: updatedBooking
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

async function cancelBooking(req, res, next) {
  const idBooking = parsePositiveInt(req.params.id);
  if (!idBooking) {
    return res.status(400).json({
      success: false,
      message: 'ID booking tidak valid'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT id_booking, id_murid, id_tutor, id_schedule, status_booking
       FROM bookings
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [idBooking]
    );

    if (rows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Booking tidak ditemukan'
      });
    }

    const booking = rows[0];
    if (booking.id_murid !== req.user.id_user) {
      await safeRollback(connection);
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk booking milik pengguna lain'
      });
    }

    if (booking.status_booking === 'dikonfirmasi') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Booking yang sudah dikonfirmasi tidak dapat dibatalkan'
      });
    }

    if (booking.status_booking !== 'menunggu') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: `Booking dengan status ${booking.status_booking} tidak dapat dibatalkan`
      });
    }

    await connection.execute(
      `UPDATE bookings
       SET status_booking = 'dibatalkan'
       WHERE id_booking = ? AND status_booking = 'menunggu'`,
      [idBooking]
    );

    await connection.execute(
      `UPDATE availability_schedules
       SET status_slot = 'tersedia'
       WHERE id_schedule = ? AND status_slot = 'dipesan'`,
      [booking.id_schedule]
    );

    const updatedBooking = await fetchBookingDetailById(idBooking, connection);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: 'Booking berhasil dibatalkan dan slot jadwal dibuka kembali',
      data: updatedBooking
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

async function completeBooking(req, res, next) {
  const idBooking = parsePositiveInt(req.params.id);
  if (!idBooking) {
    return res.status(400).json({
      success: false,
      message: 'ID booking tidak valid'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const idTutor = await fetchTutorIdByUserId(req.user.id_user, connection);
    if (!idTutor) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const [rows] = await connection.execute(
      `SELECT id_booking, id_murid, id_tutor, id_schedule, status_booking
       FROM bookings
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [idBooking]
    );

    if (rows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Booking tidak ditemukan'
      });
    }

    const booking = rows[0];
    if (booking.id_tutor !== idTutor) {
      await safeRollback(connection);
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk booking milik tutor lain'
      });
    }

    if (booking.status_booking !== 'dikonfirmasi') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Sesi hanya dapat diselesaikan jika booking berstatus dikonfirmasi'
      });
    }

    const [paymentRows] = await connection.execute(
      `SELECT id_payment, status_bayar
       FROM payments
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [idBooking]
    );

    if (paymentRows.length === 0 || paymentRows[0].status_bayar !== 'terkonfirmasi') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: 'Sesi hanya dapat diselesaikan setelah pembayaran terkonfirmasi'
      });
    }

    await connection.execute(
      `UPDATE bookings
       SET status_booking = 'selesai'
       WHERE id_booking = ? AND status_booking = 'dikonfirmasi'`,
      [idBooking]
    );

    const updatedBooking = await fetchBookingDetailById(idBooking, connection);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: 'Sesi belajar berhasil ditandai selesai',
      data: updatedBooking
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
  createBooking,
  getBookings,
  getBookingById,
  confirmBooking,
  rejectBooking,
  cancelBooking,
  completeBooking
};