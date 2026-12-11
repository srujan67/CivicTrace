require('../src/config/env');
const pool = require('../src/config/database');

async function removeDemo() {
  const [demoUsers] = await pool.execute(
    'SELECT id FROM users WHERE email=?',
    ['demo@civictrace.local']
  );
  await pool.execute('DELETE FROM reports WHERE is_demo=1');
  for (const demoUser of demoUsers) {
    const [remaining] = await pool.execute(
      'SELECT id FROM reports WHERE user_id=? LIMIT 1',
      [demoUser.id]
    );
    if (!remaining.length) {
      await pool.execute('DELETE FROM sessions WHERE data LIKE ?', [`%"email":"demo@civictrace.local"%`]);
      await pool.execute('DELETE FROM users WHERE id=?', [demoUser.id]);
    }
  }
  console.log('Removed demo reports only');
  await pool.end();
}

removeDemo().catch(err => { console.error(err.message); process.exit(1); });
