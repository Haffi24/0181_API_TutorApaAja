const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getRequiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} belum diatur di file .env`);
  }
  return value;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signAccessToken(user) {
  return jwt.sign(
    { id_user: user.id_user, role: user.role, type: 'access' },
    getRequiredEnv('JWT_ACCESS_SECRET'),
    { expiresIn: process.env.JWT_ACCESS_EXPIRES || '15m' }
  );
}

function signRefreshToken(user) {
  const token = jwt.sign(
    {
      id_user: user.id_user,
      role: user.role,
      type: 'refresh',
      jti: crypto.randomUUID()
    },
    getRequiredEnv('JWT_REFRESH_SECRET'),
    { expiresIn: process.env.JWT_REFRESH_EXPIRES || '7d' }
  );
  const decoded = jwt.decode(token);
  return {
    token,
    expiresAt: new Date(decoded.exp * 1000)
  };
}

async function register(req, res, next) {
  const body = req.body || {};
  const nama = typeof body.nama === 'string' ? body.nama.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : '';

  if (!nama || !email || !password || !role) {
    return res.status(400).json({
      success: false,
      message: 'Nama, email, password, dan peran wajib diisi'
    });
  }

  if (nama.length > 100) {
    return res.status(400).json({
      success: false,
      message: 'Nama maksimal 100 karakter'
    });
  }

  if (!EMAIL_REGEX.test(email) || email.length > 120) {
    return res.status(400).json({
      success: false,
      message: 'Format email tidak valid'
    });
  }

  if (password.length < 8) {
    return res.status(400).json({
      success: false,
      message: 'Password minimal 8 karakter'
    });
  }

  if (!['murid', 'tutor'].includes(role)) {
    return res.status(400).json({
      success: false,
      message: 'Peran registrasi hanya boleh murid atau tutor'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [existing] = await connection.execute(
      'SELECT id_user FROM users WHERE email = ? LIMIT 1',
      [email]
    );

    if (existing.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: 'Email sudah terdaftar'
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const [result] = await connection.execute(
      `INSERT INTO users (nama, email, password_hash, role, is_active)
       VALUES (?, ?, ?, ?, 1)`,
      [nama, email, passwordHash, role]
    );

    const idUser = result.insertId;

    if (role === 'tutor') {
      await connection.execute(
        `INSERT INTO tutor_profiles (id_user, status_verifikasi)
         VALUES (?, 'menunggu')`,
        [idUser]
      );
    }

    await connection.commit();

    return res.status(201).json({
      success: true,
      message: 'Registrasi berhasil',
      data: { id_user: idUser, nama, email, role }
    });
  } catch (err) {
    if (connection) {
      await connection.rollback();
    }
    return next(err);
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function login(req, res, next) {
  const body = req.body || {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: 'Email dan password wajib diisi'
    });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT id_user, nama, email, password_hash, role, foto_profil, is_active
       FROM users
       WHERE email = ?
       LIMIT 1`,
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Email atau password salah'
      });
    }

    const user = rows[0];
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Email atau password salah'
      });
    }

    if (Number(user.is_active) !== 1) {
      return res.status(403).json({
        success: false,
        message: 'Akun Anda sedang dinonaktifkan'
      });
    }

    const accessToken = signAccessToken(user);
    const { token: refreshToken, expiresAt } = signRefreshToken(user);
    const tokenHash = hashToken(refreshToken);

    await pool.execute(
      `INSERT INTO refresh_tokens (id_user, token_hash, expires_at, revoked)
       VALUES (?, ?, ?, 0)`,
      [user.id_user, tokenHash, expiresAt]
    );

    const userData = {
      id_user: user.id_user,
      nama: user.nama,
      email: user.email,
      role: user.role,
      foto_profil: user.foto_profil
    };

    if (user.role === 'tutor') {
      const [tutorRows] = await pool.execute(
        `SELECT id_tutor, status_verifikasi, alasan_penolakan
         FROM tutor_profiles
         WHERE id_user = ?
         LIMIT 1`,
        [user.id_user]
      );
      userData.tutor_profile = tutorRows[0] || null;
    }

    return res.status(200).json({
      success: true,
      message: 'Login berhasil',
      data: {
        access_token: accessToken,
        refresh_token: refreshToken,
        user: userData
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function refresh(req, res, next) {
  const body = req.body || {};
  const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token.trim() : '';

  if (!refreshToken) {
    return res.status(400).json({
      success: false,
      message: 'Refresh token wajib disertakan'
    });
  }

  let payload;
  try {
    payload = jwt.verify(refreshToken, getRequiredEnv('JWT_REFRESH_SECRET'));
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Refresh token tidak valid atau kedaluwarsa'
    });
  }

  if (payload.type !== 'refresh' || !payload.id_user) {
    return res.status(401).json({
      success: false,
      message: 'Refresh token tidak valid'
    });
  }

  try {
    const tokenHash = hashToken(refreshToken);
    const [tokenRows] = await pool.execute(
      `SELECT id_token, id_user, expires_at, revoked
       FROM refresh_tokens
       WHERE token_hash = ?
       LIMIT 1`,
      [tokenHash]
    );

    if (tokenRows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token tidak ditemukan'
      });
    }

    const storedToken = tokenRows[0];
    if (
      Number(storedToken.revoked) === 1 ||
      storedToken.id_user !== payload.id_user ||
      new Date(storedToken.expires_at) <= new Date()
    ) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token sudah dicabut atau kedaluwarsa'
      });
    }

    const [userRows] = await pool.execute(
      'SELECT id_user, role, is_active FROM users WHERE id_user = ? LIMIT 1',
      [payload.id_user]
    );

    if (userRows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Akun pengguna tidak ditemukan'
      });
    }

    const user = userRows[0];
    if (Number(user.is_active) !== 1) {
      return res.status(403).json({
        success: false,
        message: 'Akun Anda sedang dinonaktifkan'
      });
    }

    const accessToken = signAccessToken(user);

    return res.status(200).json({
      success: true,
      message: 'Access token berhasil diperbarui',
      data: { access_token: accessToken }
    });
  } catch (err) {
    return next(err);
  }
}

async function logout(req, res, next) {
  const body = req.body || {};
  const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token.trim() : '';

  if (!refreshToken) {
    return res.status(400).json({
      success: false,
      message: 'Refresh token wajib disertakan'
    });
  }

  try {
    const tokenHash = hashToken(refreshToken);
    await pool.execute(
      'UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?',
      [tokenHash]
    );

    return res.status(200).json({
      success: true,
      message: 'Logout berhasil'
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { register, login, refresh, logout };