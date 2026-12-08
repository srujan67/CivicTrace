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
  const dir = path.resolve(__dirname, '../../migrations');
  const files = (await fs.readdir(dir)).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await fs.readFile(path.join(dir, file), 'utf8');
    await admin.query(sql);
    console.log(`Applied ${file}`);
  }
  await admin.end();
}

migrate().catch(err => { console.error(err.message); process.exit(1); });
