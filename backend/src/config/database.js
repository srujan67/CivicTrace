const mysql = require('mysql2/promise');
const { getBaseMysqlConfig } = require('./mysql');

function buildDatabaseConfig(env = process.env) {
  return {
    ...getBaseMysqlConfig(env),
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: true
  };
}

const pool = mysql.createPool(buildDatabaseConfig());
pool.buildDatabaseConfig = buildDatabaseConfig;

module.exports = pool;
