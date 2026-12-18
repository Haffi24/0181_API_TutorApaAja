function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }

  return next();
}

function noStoreHeaders(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  return next();
}

function createCorsOptions(allowedOrigins = []) {
  const normalizedOrigins = allowedOrigins.map((origin) => origin.replace(/\/+$/, ''));
  const allowAll = normalizedOrigins.length === 0 || normalizedOrigins.includes('*');

  return {
    origin(origin, callback) {
      if (!origin || allowAll) {
        return callback(null, true);
      }
      const cleanOrigin = origin.replace(/\/+$/, '');
      if (normalizedOrigins.includes(cleanOrigin)) {
        return callback(null, true);
      }
      const corsErr = new Error('Origin tidak diizinkan oleh kebijakan CORS');
      corsErr.status = 403;
      corsErr.statusCode = 403;
      corsErr.code = 'CORS_NOT_ALLOWED';
      return callback(corsErr);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400
  };
}

function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 30,
  message = 'Terlalu banyak permintaan autentikasi, silakan coba lagi beberapa saat lagi'
} = {}) {
  const hits = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) {
        hits.delete(key);
      }
    }
  }, windowMs);

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return (req, res, next) => {
    if (req.method === 'OPTIONS') {
      return next();
    }

    const now = Date.now();
    const clientIp = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
    let entry = hits.get(clientIp);

    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(clientIp, entry);
    }

    entry.count += 1;

    const remaining = Math.max(max - entry.count, 0);
    const resetSeconds = Math.ceil(Math.max(entry.resetAt - now, 0) / 1000);

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetSeconds));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.max(resetSeconds, 1)));
      return res.status(429).json({
        success: false,
        code: 'RATE_LIMIT_EXCEEDED',
        message
      });
    }

    return next();
  };
}

function handleSecurityError(err, req, res, next) {
  if (!err) {
    return next();
  }

  if (err.code === 'CORS_NOT_ALLOWED') {
    return res.status(403).json({
      success: false,
      code: 'CORS_NOT_ALLOWED',
      message: 'Origin tidak diizinkan oleh kebijakan CORS'
    });
  }

  if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
    return res.status(413).json({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Ukuran payload request melebihi batas yang diizinkan'
    });
  }

  return next(err);
}

module.exports = {
  securityHeaders,
  noStoreHeaders,
  createCorsOptions,
  createRateLimiter,
  handleSecurityError
};