require('../src/config/env');
const bcrypt = require('bcryptjs');
const pool = require('../src/config/database');

const categories = ['Pothole', 'Streetlight', 'Garbage', 'Water', 'Footpath', 'Other'];
const titles = ['Open pothole near crossing', 'Streetlight not working', 'Garbage pile at junction', 'Water leak near footpath', 'Damaged pedestrian path', 'Civic issue requiring attention'];

async function seed() {
  const passwordHash = await bcrypt.hash('DemoCitizen123!', 12);
  await pool.execute(
    `INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE name=VALUES(name)`,
    ['CivicTrace Demo Citizen', 'demo@civictrace.local', passwordHash, 'citizen']
  );
  const [users] = await pool.execute('SELECT id FROM users WHERE email=?', ['demo@civictrace.local']);
  const userId = users[0].id;
  for (let i = 0; i < 40; i++) {
    const category = categories[i % categories.length];
    const lat = (12.925 + (i % 8) * 0.006 + ((i * 7) % 5) * 0.001).toFixed(6);
    const lng = (77.575 + Math.floor(i / 8) * 0.006 + ((i * 3) % 5) * 0.001).toFixed(6);
    const title = `${titles[categories.indexOf(category)]} ${i + 1}`;
    const [existing] = await pool.execute(
      'SELECT id FROM reports WHERE is_demo=1 AND title=?',
      [title]
    );
    let reportId;
    if (existing.length) reportId = existing[0].id;
    else {
      const [result] = await pool.execute(
        `INSERT INTO reports (domain,user_id,category,title,description,latitude,longitude,is_demo)
         VALUES ('civic',?,?,?,?,?,?,1)`,
        [userId, category, title, 'Clearly fictional Bengaluru demo report used only to demonstrate the CivicTrace map and browsing experience.', lat, lng]
      );
      reportId = result.insertId;
      await pool.execute(
        `INSERT INTO report_events (report_id,actor_id,event_type,note)
         VALUES (?,?, 'reported', 'Sample report submitted')`,
        [reportId, userId]
      );
    }
  }
  console.log('Seeded 40 fictional Bengaluru demo reports');
  await pool.end();
}

seed().catch(err => { console.error(err.message); process.exit(1); });
