const pool = require('../config/db');

const MAX_MYSQL_INT = 2147483647;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const VALID_SLOT_STATUSES = ['tersedia', 'dipesan'];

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

function parseValidDate(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  const match = DATE_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateObj = new Date(Date.UTC(year, month - 1, day));
  if (
    dateObj.getUTCFullYear() !== year ||
    dateObj.getUTCMonth() !== month - 1 ||
    dateObj.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}

function parseValidTime(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  const match = TIME_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }
  return `${match[1]}:${match[2]}:${match[3] || '00'}`;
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

async function fetchTutorIdByUserId(idUser) {
  const [rows] = await pool.execute(
    'SELECT id_tutor FROM tutor_profiles WHERE id_user = ? LIMIT 1',
    [idUser]
  );
  return rows.length > 0 ? rows[0].id_tutor : null;
}

async function getPublicTutorSchedules(req, res, next) {
  const idTutor = parsePositiveInt(req.params.idTutor);
  if (!idTutor) {
    return res.status(400).json({
      success: false,
      message: 'ID tutor tidak valid'
    });
  }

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

    const [rows] = await pool.execute(
      `SELECT
         id_schedule,
         id_tutor,
         DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal,
         jam_mulai,
         jam_selesai,
         status_slot
       FROM availability_schedules
       WHERE id_tutor = ?
         AND status_slot = 'tersedia'
         AND (tanggal > CURDATE() OR (tanggal = CURDATE() AND jam_mulai > CURTIME()))
       ORDER BY tanggal ASC, jam_mulai ASC`,
      [idTutor]
    );

    return res.status(200).json({
      success: true,
      message: 'Daftar slot jadwal tersedia berhasil diambil',
      data: rows
    });
  } catch (err) {
    return next(err);
  }
}

async function getMySchedules(req, res, next) {
  const hasStatus = req.query.status_slot !== undefined && String(req.query.status_slot).trim() !== '';
  const statusSlot = hasStatus ? String(req.query.status_slot).trim().toLowerCase() : null;
  if (hasStatus && !VALID_SLOT_STATUSES.includes(statusSlot)) {
    return res.status(400).json({
      success: false,
      message: 'Filter status_slot hanya boleh tersedia atau dipesan'
    });
  }

  const hasTanggal = req.query.tanggal !== undefined && String(req.query.tanggal).trim() !== '';
  const tanggal = hasTanggal ? parseValidDate(String(req.query.tanggal)) : null;
  if (hasTanggal && !tanggal) {
    return res.status(400).json({
      success: false,
      message: 'Filter tanggal harus menggunakan format YYYY-MM-DD yang valid'
    });
  }

  try {
    const idTutor = await fetchTutorIdByUserId(req.user.id_user);
    if (!idTutor) {
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const conditions = ['id_tutor = ?'];
    const params = [idTutor];

    if (statusSlot) {
      conditions.push('status_slot = ?');
      params.push(statusSlot);
    }

    if (tanggal) {
      conditions.push('tanggal = ?');
      params.push(tanggal);
    }

    const [rows] = await pool.execute(
      `SELECT
         id_schedule,
         id_tutor,
         DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal,
         jam_mulai,
         jam_selesai,
         status_slot
       FROM availability_schedules
       WHERE ${conditions.join(' AND ')}
       ORDER BY tanggal ASC, jam_mulai ASC`,
      params
    );

    return res.status(200).json({
      success: true,
      message: 'Daftar jadwal ketersediaan berhasil diambil',
      data: rows
    });
  } catch (err) {
    return next(err);
  }
}

async function createSchedule(req, res, next) {
  const body = req.body || {};
  const tanggal = parseValidDate(body.tanggal);
  const jamMulai = parseValidTime(body.jam_mulai);
  const jamSelesai = parseValidTime(body.jam_selesai);

  if (!tanggal) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal wajib diisi dengan format YYYY-MM-DD yang valid'
    });
  }

  if (!jamMulai || !jamSelesai) {
    return res.status(400).json({
      success: false,
      message: 'Jam mulai dan jam selesai wajib menggunakan format HH:MM atau HH:MM:SS'
    });
  }

  if (jamSelesai <= jamMulai) {
    return res.status(400).json({
      success: false,
      message: 'Jam selesai harus lebih besar dari jam mulai'
    });
  }

  if (isSlotInPast(tanggal, jamMulai)) {
    return res.status(400).json({
      success: false,
      message: 'Slot jadwal tidak boleh berada di waktu yang sudah lewat'
    });
  }

  try {
    const idTutor = await fetchTutorIdByUserId(req.user.id_user);
    if (!idTutor) {
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const [overlapRows] = await pool.execute(
      `SELECT id_schedule
       FROM availability_schedules
       WHERE id_tutor = ?
         AND tanggal = ?
         AND jam_mulai < ?
         AND jam_selesai > ?
       LIMIT 1`,
      [idTutor, tanggal, jamSelesai, jamMulai]
    );

    if (overlapRows.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal bentrok dengan jadwal lain pada tanggal tersebut'
      });
    }

    const [result] = await pool.execute(
      `INSERT INTO availability_schedules (id_tutor, tanggal, jam_mulai, jam_selesai, status_slot)
       VALUES (?, ?, ?, ?, 'tersedia')`,
      [idTutor, tanggal, jamMulai, jamSelesai]
    );

    const [createdRows] = await pool.execute(
      `SELECT
         id_schedule,
         id_tutor,
         DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal,
         jam_mulai,
         jam_selesai,
         status_slot
       FROM availability_schedules
       WHERE id_schedule = ?
       LIMIT 1`,
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: 'Slot jadwal berhasil ditambahkan',
      data: createdRows[0]
    });
  } catch (err) {
    return next(err);
  }
}

async function updateSchedule(req, res, next) {
  const idSchedule = parsePositiveInt(req.params.id);
  if (!idSchedule) {
    return res.status(400).json({
      success: false,
      message: 'ID jadwal tidak valid'
    });
  }

  const body = req.body || {};
  const hasTanggal = body.tanggal !== undefined;
  const hasJamMulai = body.jam_mulai !== undefined;
  const hasJamSelesai = body.jam_selesai !== undefined;

  if (!hasTanggal && !hasJamMulai && !hasJamSelesai) {
    return res.status(400).json({
      success: false,
      message: 'Minimal salah satu dari tanggal, jam_mulai, atau jam_selesai wajib diisi'
    });
  }

  const parsedTanggal = hasTanggal ? parseValidDate(body.tanggal) : null;
  if (hasTanggal && !parsedTanggal) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal harus menggunakan format YYYY-MM-DD yang valid'
    });
  }

  const parsedJamMulai = hasJamMulai ? parseValidTime(body.jam_mulai) : null;
  if (hasJamMulai && !parsedJamMulai) {
    return res.status(400).json({
      success: false,
      message: 'Jam mulai harus menggunakan format HH:MM atau HH:MM:SS'
    });
  }

  const parsedJamSelesai = hasJamSelesai ? parseValidTime(body.jam_selesai) : null;
  if (hasJamSelesai && !parsedJamSelesai) {
    return res.status(400).json({
      success: false,
      message: 'Jam selesai harus menggunakan format HH:MM atau HH:MM:SS'
    });
  }

  try {
    const idTutor = await fetchTutorIdByUserId(req.user.id_user);
    if (!idTutor) {
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const [existingRows] = await pool.execute(
      `SELECT
         id_schedule,
         id_tutor,
         DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal,
         jam_mulai,
         jam_selesai,
         status_slot
       FROM availability_schedules
       WHERE id_schedule = ?
       LIMIT 1`,
      [idSchedule]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Slot jadwal tidak ditemukan'
      });
    }

    const current = existingRows[0];
    if (current.id_tutor !== idTutor) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk jadwal milik tutor lain'
      });
    }

    if (current.status_slot === 'dipesan') {
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal yang sudah dipesan tidak dapat diubah'
      });
    }

    const [bookingRefRows] = await pool.execute(
      'SELECT COUNT(*) AS total FROM bookings WHERE id_schedule = ?',
      [idSchedule]
    );

    if (Number(bookingRefRows[0].total) > 0) {
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal memiliki riwayat booking dan tidak dapat diubah'
      });
    }

    const updatedTanggal = hasTanggal ? parsedTanggal : current.tanggal;
    const updatedJamMulai = hasJamMulai ? parsedJamMulai : current.jam_mulai;
    const updatedJamSelesai = hasJamSelesai ? parsedJamSelesai : current.jam_selesai;

    if (updatedJamSelesai <= updatedJamMulai) {
      return res.status(400).json({
        success: false,
        message: 'Jam selesai harus lebih besar dari jam mulai'
      });
    }

    if (isSlotInPast(updatedTanggal, updatedJamMulai)) {
      return res.status(400).json({
        success: false,
        message: 'Slot jadwal tidak boleh berada di waktu yang sudah lewat'
      });
    }

    const [overlapRows] = await pool.execute(
      `SELECT id_schedule
       FROM availability_schedules
       WHERE id_tutor = ?
         AND tanggal = ?
         AND id_schedule <> ?
         AND jam_mulai < ?
         AND jam_selesai > ?
       LIMIT 1`,
      [idTutor, updatedTanggal, idSchedule, updatedJamSelesai, updatedJamMulai]
    );

    if (overlapRows.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal bentrok dengan jadwal lain pada tanggal tersebut'
      });
    }

    const [updateResult] = await pool.execute(
      `UPDATE availability_schedules
       SET tanggal = ?, jam_mulai = ?, jam_selesai = ?
       WHERE id_schedule = ? AND id_tutor = ? AND status_slot = 'tersedia'`,
      [updatedTanggal, updatedJamMulai, updatedJamSelesai, idSchedule, idTutor]
    );

    if (updateResult.affectedRows === 0) {
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal sedang dipesan dan tidak dapat diubah'
      });
    }

    const [updatedRows] = await pool.execute(
      `SELECT
         id_schedule,
         id_tutor,
         DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal,
         jam_mulai,
         jam_selesai,
         status_slot
       FROM availability_schedules
       WHERE id_schedule = ?
       LIMIT 1`,
      [idSchedule]
    );

    return res.status(200).json({
      success: true,
      message: 'Slot jadwal berhasil diperbarui',
      data: updatedRows[0]
    });
  } catch (err) {
    return next(err);
  }
}

async function deleteSchedule(req, res, next) {
  const idSchedule = parsePositiveInt(req.params.id);
  if (!idSchedule) {
    return res.status(400).json({
      success: false,
      message: 'ID jadwal tidak valid'
    });
  }

  try {
    const idTutor = await fetchTutorIdByUserId(req.user.id_user);
    if (!idTutor) {
      return res.status(404).json({
        success: false,
        message: 'Profil tutor tidak ditemukan'
      });
    }

    const [existingRows] = await pool.execute(
      `SELECT id_schedule, id_tutor, status_slot
       FROM availability_schedules
       WHERE id_schedule = ?
       LIMIT 1`,
      [idSchedule]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Slot jadwal tidak ditemukan'
      });
    }

    const schedule = existingRows[0];
    if (schedule.id_tutor !== idTutor) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk jadwal milik tutor lain'
      });
    }

    if (schedule.status_slot === 'dipesan') {
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal yang sudah dipesan tidak dapat dihapus'
      });
    }

    const [bookingRefRows] = await pool.execute(
      'SELECT COUNT(*) AS total FROM bookings WHERE id_schedule = ?',
      [idSchedule]
    );

    if (Number(bookingRefRows[0].total) > 0) {
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal memiliki riwayat booking dan tidak dapat dihapus'
      });
    }

    const [deleteResult] = await pool.execute(
      `DELETE FROM availability_schedules
       WHERE id_schedule = ? AND id_tutor = ? AND status_slot = 'tersedia'`,
      [idSchedule, idTutor]
    );

    if (deleteResult.affectedRows === 0) {
      return res.status(409).json({
        success: false,
        message: 'Slot jadwal sedang dipesan dan tidak dapat dihapus'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Slot jadwal berhasil dihapus'
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getPublicTutorSchedules,
  getMySchedules,
  createSchedule,
  updateSchedule,
  deleteSchedule
};