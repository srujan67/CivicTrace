require('../src/config/env');
const pool = require('../src/config/database');

async function removeDemo() {
  await pool.execute('DELETE FROM reports WHERE is_demo=1');
  console.log('Removed demo reports only');
  await pool.end();
}

removeDemo().catch(err => { console.error(err.message); process.exit(1); });
