require('../config/env');
const fs = require('fs/promises');
const path = require('path');
const mysql = require('mysql2/promise');

async function migrate() {
  const admin = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    multipleStatements: true
  });
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME || 'civictrace'}\`
    CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.query(`USE \`${process.env.DB_NAME || 'civictrace'}\``);

  await admin.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (filename)
    ) ENGINE=InnoDB
  `);

  const [appliedRows] = await admin.query('SELECT filename FROM schema_migrations');
  const applied = new Set(appliedRows.map(row => row.filename));

  const dir = path.resolve(__dirname, '../../migrations');
  const files = (await fs.readdir(dir)).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await fs.readFile(path.join(dir, file), 'utf8');
    await admin.query(sql);
    await admin.execute('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
    console.log(`Applied ${file}`);
  }
  await admin.end();
}

migrate().catch(err => { console.error(err.message); process.exit(1); });
