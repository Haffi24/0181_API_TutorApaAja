const pool = require('../config/db');
const { toPublicPath, removeFileSafe } = require('../middlewares/uploadMiddleware');

async function getMyProfile(req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT id_user, nama, email, role, foto_profil, is_active, created_at
       FROM users
       WHERE id_user = ?
       LIMIT 1`,
      [req.user.id_user]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Profil pengguna tidak ditemukan'
      });
    }

    const userData = { ...rows[0] };

    if (userData.role === 'tutor') {
      const [tutorRows] = await pool.execute(
        `SELECT id_tutor, status_verifikasi, alasan_penolakan
         FROM tutor_profiles
         WHERE id_user = ?
         LIMIT 1`,
        [req.user.id_user]
      );
      userData.tutor_profile = tutorRows[0] || null;
    }

    return res.status(200).json({
      success: true,
      message: 'Profil berhasil diambil',
      data: userData
    });
  } catch (err) {
    return next(err);
  }
}

async function updateMyProfile(req, res, next) {
  const body = req.body || {};
  const hasNama = body.nama !== undefined;
  const nama = hasNama && typeof body.nama === 'string' ? body.nama.trim() : '';
  const newPhotoPath = req.file ? toPublicPath('profiles', req.file.filename) : null;

  if (!hasNama && !newPhotoPath) {
    return res.status(400).json({
      success: false,
      message: 'Nama atau foto profil wajib disertakan untuk diperbarui'
    });
  }

  if (hasNama && (!nama || nama.length > 100)) {
    if (newPhotoPath) {
      removeFileSafe(newPhotoPath);
    }
    return res.status(400).json({
      success: false,
      message: 'Nama wajib diisi dan maksimal 100 karakter'
    });
  }

  try {
    const [existingRows] = await pool.execute(
      'SELECT id_user, nama, foto_profil FROM users WHERE id_user = ? LIMIT 1',
      [req.user.id_user]
    );

    if (existingRows.length === 0) {
      if (newPhotoPath) {
        removeFileSafe(newPhotoPath);
      }
      return res.status(404).json({
        success: false,
        message: 'Profil pengguna tidak ditemukan'
      });
    }

    const currentUser = existingRows[0];
    const updatedNama = hasNama ? nama : currentUser.nama;
    const updatedPhoto = newPhotoPath || currentUser.foto_profil;

    await pool.execute(
      `UPDATE users
       SET nama = ?, foto_profil = ?
       WHERE id_user = ?`,
      [updatedNama, updatedPhoto, req.user.id_user]
    );

    if (newPhotoPath && currentUser.foto_profil && currentUser.foto_profil !== newPhotoPath) {
      removeFileSafe(currentUser.foto_profil);
    }

    const [updatedRows] = await pool.execute(
      `SELECT id_user, nama, email, role, foto_profil, is_active, created_at
       FROM users
       WHERE id_user = ?
       LIMIT 1`,
      [req.user.id_user]
    );

    return res.status(200).json({
      success: true,
      message: 'Profil berhasil diperbarui',
      data: updatedRows[0]
    });
  } catch (err) {
    if (newPhotoPath) {
      removeFileSafe(newPhotoPath);
    }
    return next(err);
  }
}

module.exports = { getMyProfile, updateMyProfile };