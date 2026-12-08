const pool = require('../../config/database');

async function createReport({ userId, domain = 'civic', category, title, description, latitude, longitude }, files) {
  const connection = await pool.getConnection();
  const mediaUrls = [];
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      'INSERT INTO reports (domain, user_id, category, title, description, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [domain, userId, category, title, description, latitude, longitude]
    );
    const reportId = result.insertId;
    const [eventResult] = await connection.execute(
      'INSERT INTO report_events (report_id, actor_id, event_type, note) VALUES (?, ?, ?, ?)',
      [reportId, userId, 'reported', 'Report submitted']
    );
    const eventId = eventResult.insertId;
    for (const file of files) {
      await connection.execute(
        'INSERT INTO report_media (report_id, event_id, image_url) VALUES (?, ?, ?)',
        [reportId, eventId, file.url]
      );
      mediaUrls.push(file.url);
    }
    await connection.commit();
    return getReport(reportId);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function listReports({ page = 1, limit = 20, category, domain = 'civic', sort = 'newest' }) {
  const where = ['r.is_hidden = 0', 'r.domain = ?', 'r.archived_at IS NULL'];
  const params = [domain];
  if (category) { where.push('r.category = ?'); params.push(category); }
  const offset = (Number(page) - 1) * Number(limit);
  const order = sort === 'oldest' ? 'r.created_at ASC' : 'r.created_at DESC';
  const [[count]] = await pool.query(
    `SELECT COUNT(*) AS total FROM reports r WHERE ${where.join(' AND ')}`,
    params
  );
  const [rows] = await pool.query(
    `SELECT r.id, r.domain, r.category, r.title, r.description, r.latitude, r.longitude,
            r.is_demo, r.created_at,
            u.name AS reporter_name,
            (SELECT image_url FROM report_media rm WHERE rm.report_id = r.id ORDER BY rm.id LIMIT 1) AS image_url,
            (SELECT re.event_type FROM report_events re WHERE re.report_id = r.id
             AND re.event_type IN ('reported','repair_claimed','still_broken','confirmed_fixed')
             ORDER BY re.created_at DESC, re.id DESC LIMIT 1) AS status
     FROM reports r JOIN users u ON u.id = r.user_id
     WHERE ${where.join(' AND ')}
     ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, Number(limit), offset]
  );
  return { reports: rows, pagination: { page: Number(page), limit: Number(limit), total: count.total } };
}

async function getReport(id) {
  const [rows] = await pool.execute(
    `SELECT r.id, r.domain, r.category, r.title, r.description, r.latitude, r.longitude,
            r.is_demo, r.created_at, r.updated_at, u.name AS reporter_name
     FROM reports r JOIN users u ON u.id = r.user_id
     WHERE r.id = ? AND r.is_hidden = 0 AND r.archived_at IS NULL`,
    [id]
  );
  if (!rows[0]) return null;
  const [media] = await pool.execute(
    'SELECT id, image_url, created_at FROM report_media WHERE report_id = ? ORDER BY id',
    [id]
  );
  const [events] = await pool.execute(
    'SELECT id, event_type, note, created_at FROM report_events WHERE report_id = ? ORDER BY created_at ASC, id ASC',
    [id]
  );
  const statusEvent = [...events].reverse().find(e => ['reported', 'repair_claimed', 'still_broken', 'confirmed_fixed'].includes(e.event_type));
  return { ...rows[0], status: statusEvent?.event_type || 'reported', media, events };
}

async function mapReports({ category }) {
  let sql = `SELECT r.id, r.category, r.title, r.latitude, r.longitude, r.is_demo, r.created_at,
                    (SELECT re.event_type FROM report_events re WHERE re.report_id=r.id
                     AND re.event_type IN ('reported','repair_claimed','still_broken','confirmed_fixed')
                     ORDER BY re.created_at DESC, re.id DESC LIMIT 1) AS status
             FROM reports r WHERE r.is_hidden=0 AND r.archived_at IS NULL AND r.domain='civic'`;
  const params = [];
  if (category) { sql += ' AND r.category=?'; params.push(category); }
  sql += ' ORDER BY r.created_at DESC';
  const [rows] = await pool.execute(sql, params);
  return rows;
}

async function profileReports(userId) {
  const [rows] = await pool.execute(
    `SELECT r.id, r.category, r.title, r.latitude, r.longitude, r.is_demo, r.created_at
     FROM reports r WHERE r.user_id=? AND r.is_hidden=0 ORDER BY r.created_at DESC`,
    [userId]
  );
  return rows;
}

module.exports = { createReport, listReports, getReport, mapReports, profileReports };
