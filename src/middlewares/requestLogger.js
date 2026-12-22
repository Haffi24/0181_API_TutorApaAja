const crypto = require('crypto');

const REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{1,64}$/;
const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'password',
  'secret',
  'api_key',
  'apikey',
  'authorization'
]);

function resolveRequestId(headerValue) {
  if (typeof headerValue === 'string') {
    const trimmed = headerValue.trim();
    if (REQUEST_ID_REGEX.test(trimmed)) {
      return trimmed;
    }
  }
  return crypto.randomUUID();
}

function sanitizeText(value, maxLength) {
  if (typeof value !== 'string') {
    return null;
  }
  return value.replace(/[\r\n\t]+/g, ' ').slice(0, maxLength);
}

function sanitizeUrl(rawUrl) {
  const input = typeof rawUrl === 'string' && rawUrl.length > 0 ? rawUrl : '/';
  const queryIndex = input.indexOf('?');

  if (queryIndex === -1) {
    return sanitizeText(input, 500) || '/';
  }

  const pathname = sanitizeText(input.slice(0, queryIndex), 300) || '/';
  const queryString = input.slice(queryIndex + 1);
  const params = new URLSearchParams(queryString);
  const parts = [];

  for (const [key, value] of params.entries()) {
    const safeKey = encodeURIComponent(key);
    const safeValue = SENSITIVE_QUERY_KEYS.has(key.toLowerCase())
      ? '[REDACTED]'
      : encodeURIComponent(value);
    parts.push(`${safeKey}=${safeValue}`);
  }

  const fullPath = parts.length > 0 ? `${pathname}?${parts.join('&')}` : pathname;
  return fullPath.slice(0, 500);
}

function createRequestLogger(options = {}) {
  const skipPaths = Array.isArray(options.skipPaths) ? options.skipPaths : [];

  return (req, res, next) => {
    const requestId = resolveRequestId(req.headers['x-request-id']);
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const rawUrl = req.originalUrl || req.url || '/';
    const currentPath = rawUrl.split('?')[0];
    if (skipPaths.includes(currentPath)) {
      return next();
    }

    const startNs = process.hrtime.bigint();
    let hasLogged = false;

    function writeLog(isAborted) {
      if (hasLogged) {
        return;
      }
      hasLogged = true;

      const durationMs = Number((Number(process.hrtime.bigint() - startNs) / 1e6).toFixed(2));
      const statusCode = isAborted && !res.headersSent ? 499 : res.statusCode;
      const level = statusCode >= 500 ? 'error' : (statusCode >= 400 || isAborted ? 'warn' : 'info');
      const contentLengthHeader = res.getHeader('content-length');
      const parsedLength = contentLengthHeader !== undefined ? Number(contentLengthHeader) : NaN;

      const logEntry = {
        timestamp: new Date().toISOString(),
        level,
        request_id: requestId,
        method: req.method,
        path: sanitizeUrl(rawUrl),
        status: statusCode,
        duration_ms: durationMs,
        aborted: isAborted,
        ip: req.ip || (req.socket && req.socket.remoteAddress) || 'unknown',
        content_length: Number.isFinite(parsedLength) ? parsedLength : null,
        user_agent: sanitizeText(req.headers['user-agent'], 200)
      };

      if (req.user && req.user.id_user !== undefined) {
        logEntry.user_id = req.user.id_user;
        logEntry.user_role = req.user.role || null;
      }

      const line = JSON.stringify(logEntry);
      if (level === 'error') {
        console.error(line);
      } else if (level === 'warn') {
        console.warn(line);
      } else {
        console.log(line);
      }
    }

    res.on('finish', () => writeLog(false));
    res.on('close', () => {
      if (!res.writableEnded) {
        writeLog(true);
      }
    });

    return next();
  };
}

const requestLogger = createRequestLogger();

module.exports = {
  requestLogger,
  createRequestLogger
};