const jwt = require('jsonwebtoken');
const pool = require('../config/db');

async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      code: 'TOKEN_MISSING',
      message: 'Access token wajib disertakan'
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      success: false,
      code: 'TOKEN_MISSING',
      message: 'Access token tidak boleh kosong'
    });
  }

  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) {
    return next(new Error('JWT_ACCESS_SECRET belum diatur di file .env'));
  }

  let payload;
  try {
    payload = jwt.verify(token, secret);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        code: 'TOKEN_EXPIRED',
        message: 'Access token sudah kedaluwarsa'
      });
    }
    return res.status(401).json({
      success: false,
      code: 'TOKEN_INVALID',
      message: 'Access token tidak valid'
    });
  }

  if (payload.type !== 'access' || !payload.id_user) {
    return res.status(401).json({
      success: false,
      code: 'TOKEN_INVALID',
      message: 'Access token tidak valid'
    });
  }

  try {
    const [rows] = await pool.execute(
      'SELECT id_user, nama, email, role, is_active FROM users WHERE id_user = ? LIMIT 1',
      [payload.id_user]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Akun pengguna tidak ditemukan'
      });
    }

    const user = rows[0];
    if (Number(user.is_active) !== 1) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_INACTIVE',
        message: 'Akun Anda sedang dinonaktifkan'
      });
    }

    req.user = {
      id_user: user.id_user,
      nama: user.nama,
      email: user.email,
      role: user.role
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak untuk peran pengguna ini'
      });
    }
    return next();
  };
}

module.exports = { authenticate, authorizeRoles };