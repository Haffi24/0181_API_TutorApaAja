const REQUIRED_ENV_VARS = [
  'DB_HOST',
  'DB_USER',
  'DB_NAME',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET'
];

function parsePort(value, fallback, name) {
  if (value === undefined || String(value).trim() === '') {
    return fallback;
  }
  const str = String(value).trim();
  if (!/^\d+$/.test(str)) {
    throw new Error(`Variabel lingkungan ${name} harus berupa angka port yang valid`);
  }
  const port = Number(str);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Variabel lingkungan ${name} harus berada pada rentang 1 sampai 65535`);
  }
  return port;
}

function validateEnv() {
  const missingVars = REQUIRED_ENV_VARS.filter((name) => {
    const value = process.env[name];
    return typeof value !== 'string' || value.trim() === '';
  });

  if (missingVars.length > 0) {
    throw new Error(
      `Variabel lingkungan wajib belum diatur di file .env: ${missingVars.join(', ')}`
    );
  }

  if (process.env.DB_PASSWORD === undefined) {
    process.env.DB_PASSWORD = '';
  }

  const port = parsePort(process.env.PORT, 3000, 'PORT');
  const dbPort = parsePort(process.env.DB_PORT, 3306, 'DB_PORT');

  return { port, dbPort };
}

module.exports = { validateEnv };