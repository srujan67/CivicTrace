require('../config/env');
const fs = require('fs/promises');
const path = require('path');
const mysql = require('mysql2/promise');
const { getBaseMysqlConfig } = require('../config/mysql');

function buildMigrationConfig(env = process.env) {
  return {
    ...getBaseMysqlConfig(env),
    multipleStatements: true
  };
}

async function migrate(options = {}) {
  const migrationsDir = options.migrationsDir || path.resolve(__dirname, '../../migrations');
  const config = options.config || buildMigrationConfig();
  let connection;

  try {
    connection = await mysql.createConnection(config);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename VARCHAR(255) NOT NULL,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (filename)
      ) ENGINE=InnoDB
    `);

    const [appliedRows] = await connection.query('SELECT filename FROM schema_migrations');
    const applied = new Set(appliedRows.map(row => row.filename));

    const files = (await fs.readdir(migrationsDir)).filter(f => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      await connection.query(sql);
      await connection.execute('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
      console.log(`Applied ${file}`);
    }
  } finally {
    if (connection) {
      await connection.end().catch(() => {});
    }
  }
}

if (require.main === module) {
  migrate().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { migrate, buildMigrationConfig };
