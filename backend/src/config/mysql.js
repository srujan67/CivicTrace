function isSslEnabled(env = process.env) {
  return String(env.DB_SSL || '').trim().toLowerCase() === 'true';
}

function getBaseMysqlConfig(env = process.env) {
  const config = {
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME
  };

  if (isSslEnabled(env)) {
    config.ssl = { minVersion: 'TLSv1.2' };
  }

  return config;
}

module.exports = { getBaseMysqlConfig, isSslEnabled };
