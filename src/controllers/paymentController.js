const pool = require('../config/db');
const { toPublicPath, removeFileSafe } = require('../middlewares/uploadMiddleware');

const MAX_MYSQL_INT = 2147483647;
const VALID_PAYMENT_STATUSES = [
  'belum_dibayar',
  'menunggu',
  'terkonfirmasi',
  'ditolak'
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

async function fetchPaymentDetailById(idPayment, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT
       p.id_payment,
       p.id_booking,
       p.nominal,
       p.metode_simulasi,
       p.bukti_gambar,
       p.status_bayar,
       b.id_murid,
       um.nama AS nama_murid,
       b.id_tutor,
       ut.nama AS nama_tutor,
       sc.nama_kategori,
       DATE_FORMAT(s.tanggal, '%Y-%m-%d') AS tanggal,
       s.jam_mulai,
       s.jam_selesai,
       b.biaya_sesi,
       b.status_booking
     FROM payments p
     INNER JOIN bookings b ON b.id_booking = p.id_booking
     INNER JOIN users um ON um.id_user = b.id_murid
     INNER JOIN tutor_profiles tp ON tp.id_tutor = b.id_tutor
     INNER JOIN users ut ON ut.id_user = tp.id_user
     LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
     INNER JOIN availability_schedules s ON s.id_schedule = b.id_schedule
     WHERE p.id_payment = ?
     LIMIT 1`,
    [idPayment]
  );
  return rows[0] || null;
}

async function submitPayment(req, res, next) {
  const newFilePath = req.file ? toPublicPath('payments', req.file.filename) : null;
  const body = req.body || {};
  const idBooking = parsePositiveInt(body.id_booking);
  const metodeSimulasi = typeof body.metode_simulasi === 'string'
    ? body.metode_simulasi.trim()
    : '';

  if (!idBooking) {
    removeFileSafe(newFilePath);
    return res.status(400).json({
      success: false,
      message: 'ID booking wajib diisi dengan angka bulat positif'
    });
  }

  if (!metodeSimulasi || metodeSimulasi.length > 50) {
    removeFileSafe(newFilePath);
    return res.status(400).json({
      success: false,
      message: 'Metode pembayaran simulasi wajib diisi dan maksimal 50 karakter'
    });
  }

  if (!newFilePath) {
    return res.status(400).json({
      success: false,
      message: 'Bukti pembayaran wajib diunggah pada field bukti_gambar'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [bookingRows] = await connection.execute(
      `SELECT id_booking, id_murid, id_tutor, biaya_sesi, status_booking
       FROM bookings
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [idBooking]
    );

    if (bookingRows.length === 0) {
      await safeRollback(connection);
      removeFileSafe(newFilePath);
      return res.status(404).json({
        success: false,
        message: 'Booking tidak ditemukan'
      });
    }

    const booking = bookingRows[0];
    if (booking.id_murid !== req.user.id_user) {
      await safeRollback(connection);
      removeFileSafe(newFilePath);
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk booking milik pengguna lain'
      });
    }

    if (booking.status_booking !== 'dikonfirmasi') {
      await safeRollback(connection);
      removeFileSafe(newFilePath);
      return res.status(409).json({
        success: false,
        message: 'Pembayaran hanya dapat dikirim untuk booking yang berstatus dikonfirmasi'
      });
    }

    const nominal = Number(booking.biaya_sesi);
    if (!Number.isSafeInteger(nominal) || nominal <= 0) {
      await safeRollback(connection);
      removeFileSafe(newFilePath);
      return res.status(400).json({
        success: false,
        message: 'Nominal biaya sesi pada booking tidak valid'
      });
    }

    const [existingRows] = await connection.execute(
      `SELECT id_payment, bukti_gambar, status_bayar
       FROM payments
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [idBooking]
    );

    if (existingRows.length === 0) {
      const [insertResult] = await connection.execute(
        `INSERT INTO payments (id_booking, nominal, metode_simulasi, bukti_gambar, status_bayar)
         VALUES (?, ?, ?, ?, 'menunggu')`,
        [idBooking, nominal, metodeSimulasi, newFilePath]
      );

      const paymentData = await fetchPaymentDetailById(insertResult.insertId, connection);
      await connection.commit();

      return res.status(201).json({
        success: true,
        message: 'Pembayaran simulasi berhasil dikirim dan menunggu verifikasi',
        data: paymentData
      });
    }

    const existingPayment = existingRows[0];
    if (existingPayment.status_bayar === 'terkonfirmasi') {
      await safeRollback(connection);
      removeFileSafe(newFilePath);
      return res.status(409).json({
        success: false,
        message: 'Pembayaran untuk booking ini sudah terkonfirmasi'
      });
    }

    if (existingPayment.status_bayar === 'menunggu') {
      await safeRollback(connection);
      removeFileSafe(newFilePath);
      return res.status(409).json({
        success: false,
        message: 'Pembayaran untuk booking ini sedang menunggu verifikasi'
      });
    }

    const oldProofPath = existingPayment.bukti_gambar;

    await connection.execute(
      `UPDATE payments
       SET nominal = ?, metode_simulasi = ?, bukti_gambar = ?, status_bayar = 'menunggu'
       WHERE id_payment = ?`,
      [nominal, metodeSimulasi, newFilePath, existingPayment.id_payment]
    );

    const paymentData = await fetchPaymentDetailById(existingPayment.id_payment, connection);
    await connection.commit();

    if (oldProofPath && oldProofPath !== newFilePath) {
      removeFileSafe(oldProofPath);
    }

    return res.status(200).json({
      success: true,
      message: 'Bukti pembayaran berhasil dikirim ulang dan menunggu verifikasi',
      data: paymentData
    });
  } catch (err) {
    await safeRollback(connection);
    removeFileSafe(newFilePath);
    return next(err);
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function getPayments(req, res, next) {
  const hasStatus = req.query.status_bayar !== undefined && String(req.query.status_bayar).trim() !== '';
  const statusBayar = hasStatus ? String(req.query.status_bayar).trim().toLowerCase() : null;

  if (hasStatus && !VALID_PAYMENT_STATUSES.includes(statusBayar)) {
    return res.status(400).json({
      success: false,
      message: 'Filter status_bayar tidak valid'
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
      const hasBookingFilter = req.query.id_booking !== undefined && String(req.query.id_booking).trim() !== '';
      if (hasBookingFilter) {
        const filterBooking = parsePositiveInt(req.query.id_booking);
        if (!filterBooking) {
          return res.status(400).json({
            success: false,
            message: 'Filter id_booking tidak valid'
          });
        }
        conditions.push('p.id_booking = ?');
        params.push(filterBooking);
      }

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

    if (statusBayar) {
      conditions.push('p.status_bayar = ?');
      params.push(statusBayar);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM payments p
       INNER JOIN bookings b ON b.id_booking = p.id_booking
       ${whereClause}`,
      params
    );

    const totalData = Number(countRows[0].total);
    const totalPages = Math.ceil(totalData / limit) || 1;

    const [rows] = await pool.query(
      `SELECT
         p.id_payment,
         p.id_booking,
         p.nominal,
         p.metode_simulasi,
         p.bukti_gambar,
         p.status_bayar,
         b.id_murid,
         um.nama AS nama_murid,
         b.id_tutor,
         ut.nama AS nama_tutor,
         sc.nama_kategori,
         DATE_FORMAT(s.tanggal, '%Y-%m-%d') AS tanggal,
         s.jam_mulai,
         s.jam_selesai,
         b.status_booking
       FROM payments p
       INNER JOIN bookings b ON b.id_booking = p.id_booking
       INNER JOIN users um ON um.id_user = b.id_murid
       INNER JOIN tutor_profiles tp ON tp.id_tutor = b.id_tutor
       INNER JOIN users ut ON ut.id_user = tp.id_user
       LEFT JOIN skill_categories sc ON sc.id_category = tp.id_category
       INNER JOIN availability_schedules s ON s.id_schedule = b.id_schedule
       ${whereClause}
       ORDER BY p.id_payment DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.status(200).json({
      success: true,
      message: 'Daftar pembayaran berhasil diambil',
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

async function getPaymentById(req, res, next) {
  const idPayment = parsePositiveInt(req.params.id);
  if (!idPayment) {
    return res.status(400).json({
      success: false,
      message: 'ID pembayaran tidak valid'
    });
  }

  try {
    const payment = await fetchPaymentDetailById(idPayment);
    if (!payment) {
      return res.status(404).json({
        success: false,
        message: 'Data pembayaran tidak ditemukan'
      });
    }

    if (req.user.role === 'murid' && payment.id_murid !== req.user.id_user) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk pembayaran milik pengguna lain'
      });
    }

    if (req.user.role === 'tutor') {
      const idTutor = await fetchTutorIdByUserId(req.user.id_user);
      if (!idTutor || payment.id_tutor !== idTutor) {
        return res.status(403).json({
          success: false,
          message: 'Akses ditolak untuk pembayaran milik tutor lain'
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Detail pembayaran berhasil diambil',
      data: payment
    });
  } catch (err) {
    return next(err);
  }
}

async function getPaymentByBookingId(req, res, next) {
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
        message: 'Akses ditolak untuk pembayaran milik pengguna lain'
      });
    }

    if (req.user.role === 'tutor') {
      const idTutor = await fetchTutorIdByUserId(req.user.id_user);
      if (!idTutor || booking.id_tutor !== idTutor) {
        return res.status(403).json({
          success: false,
          message: 'Akses ditolak untuk pembayaran milik tutor lain'
        });
      }
    }

    const [paymentRows] = await pool.execute(
      'SELECT id_payment FROM payments WHERE id_booking = ? LIMIT 1',
      [idBooking]
    );

    if (paymentRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Data pembayaran untuk booking ini belum tersedia'
      });
    }

    const payment = await fetchPaymentDetailById(paymentRows[0].id_payment);

    return res.status(200).json({
      success: true,
      message: 'Detail pembayaran booking berhasil diambil',
      data: payment
    });
  } catch (err) {
    return next(err);
  }
}

async function updatePaymentStatus(req, res, next, targetStatus) {
  const idPayment = parsePositiveInt(req.params.id);
  if (!idPayment) {
    return res.status(400).json({
      success: false,
      message: 'ID pembayaran tidak valid'
    });
  }

  const actionLabel = targetStatus === 'terkonfirmasi' ? 'dikonfirmasi' : 'ditolak';

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [lookupRows] = await connection.execute(
      'SELECT id_payment, id_booking FROM payments WHERE id_payment = ? LIMIT 1',
      [idPayment]
    );

    if (lookupRows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Data pembayaran tidak ditemukan'
      });
    }

    const [bookingRows] = await connection.execute(
      `SELECT id_booking, status_booking
       FROM bookings
       WHERE id_booking = ?
       LIMIT 1
       FOR UPDATE`,
      [lookupRows[0].id_booking]
    );

    if (bookingRows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Booking terkait pembayaran tidak ditemukan'
      });
    }

    const [paymentRows] = await connection.execute(
      `SELECT id_payment, id_booking, bukti_gambar, status_bayar
       FROM payments
       WHERE id_payment = ?
       LIMIT 1
       FOR UPDATE`,
      [idPayment]
    );

    if (paymentRows.length === 0) {
      await safeRollback(connection);
      return res.status(404).json({
        success: false,
        message: 'Data pembayaran tidak ditemukan'
      });
    }

    const booking = bookingRows[0];
    const payment = paymentRows[0];

    if (booking.status_booking !== 'dikonfirmasi') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: `Pembayaran hanya dapat ${actionLabel} untuk booking yang berstatus dikonfirmasi`
      });
    }

    if (payment.status_bayar !== 'menunggu') {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: `Pembayaran dengan status ${payment.status_bayar} tidak dapat ${actionLabel}`
      });
    }

    if (targetStatus === 'terkonfirmasi' && !payment.bukti_gambar) {
      await safeRollback(connection);
      return res.status(400).json({
        success: false,
        message: 'Bukti pembayaran belum tersedia sehingga tidak dapat dikonfirmasi'
      });
    }

    const [updateResult] = await connection.execute(
      `UPDATE payments
       SET status_bayar = ?
       WHERE id_payment = ? AND status_bayar = 'menunggu'`,
      [targetStatus, idPayment]
    );

    if (updateResult.affectedRows === 0) {
      await safeRollback(connection);
      return res.status(409).json({
        success: false,
        message: `Status pembayaran telah berubah dan tidak dapat ${actionLabel}`
      });
    }

    const updatedPayment = await fetchPaymentDetailById(idPayment, connection);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: targetStatus === 'terkonfirmasi'
        ? 'Pembayaran berhasil dikonfirmasi'
        : 'Pembayaran ditolak, murid dapat mengunggah ulang bukti pembayaran',
      data: updatedPayment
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

function confirmPayment(req, res, next) {
  return updatePaymentStatus(req, res, next, 'terkonfirmasi');
}

function rejectPayment(req, res, next) {
  return updatePaymentStatus(req, res, next, 'ditolak');
}

module.exports = {
  submitPayment,
  getPayments,
  getPaymentById,
  getPaymentByBookingId,
  confirmPayment,
  rejectPayment
};