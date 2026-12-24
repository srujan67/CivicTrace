const pool = require('../../config/database');
const civicConfig = require('../../config/civic');
const { findAndLinkNearbyReports } = require('./recurrenceService');

function addSearchCondition(where, params, search) {
  const query = typeof search === 'string' ? search.trim() : '';
  if (!query) return;

  const like = `%${query}%`;
  where.push(`(
    r.title LIKE ? OR r.description LIKE ? OR r.category LIKE ?
    OR CAST(r.id AS CHAR) LIKE ? OR CAST(r.latitude AS CHAR) LIKE ?
    OR CAST(r.longitude AS CHAR) LIKE ?
  )`);
  params.push(like, like, like, like, like, like);
}

function getConfiguredThreshold() {
  const minConfirmations = Math.max(
    1,
    Number(
      process.env.RESOLUTION_MIN_CONFIRMATIONS || civicConfig.resolutionMinConfirmations
    )
  );
  const minPercent = Math.min(
    100,
    Math.max(1, Number(process.env.RESOLUTION_MIN_PERCENT || civicConfig.resolutionMinPercent))
  );
  return { minConfirmations, minPercent };
}

function logTransactionCleanupFailure(event, error) {
  const code = typeof error?.code === 'string' && /^[A-Za-z0-9_]+$/.test(error.code)
    ? error.code
    : undefined;
  console.error(JSON.stringify({
    level: 'error',
    event,
    code
  }));
}

async function createReport({ userId, domain = 'civic', category, title, description, latitude, longitude }, files) {
  const connection = await pool.getConnection();
  let committed = false;
  let reportId;
  let operationError;
  let destroyConnection = false;
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO reports (domain, user_id, category, title, description, latitude, longitude, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'reported')`,
      [domain, userId, category, title, description, latitude, longitude]
    );
    reportId = result.insertId;
    const [eventResult] = await connection.execute(
      'INSERT INTO report_events (report_id, actor_id, event_type, note) VALUES (?, ?, ?, ?)',
      [reportId, userId, 'reported', 'Report submitted']
    );
    const eventId = eventResult.insertId;
    for (const file of files) {
      await connection.execute(
        'INSERT INTO report_media (report_id, event_id, image_url, public_id) VALUES (?, ?, ?, ?)',
        [reportId, eventId, file.url, file.publicId]
      );
    }

    await findAndLinkNearbyReports(connection, {
      id: reportId,
      userId,
      domain,
      category,
      latitude,
      longitude
    });

    await connection.commit();
    committed = true;
  } catch (err) {
    operationError = err;
    if (!committed) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        destroyConnection = true;
        logTransactionCleanupFailure('report_transaction_rollback_failed', rollbackError);
      }
    }
  }
  try {
    if (destroyConnection) connection.destroy();
    else connection.release();
  } catch (cleanupError) {
    if (!operationError) operationError = cleanupError;
    else {
      logTransactionCleanupFailure(
        destroyConnection
          ? 'report_connection_destroy_failed'
          : 'report_connection_release_failed',
        cleanupError
      );
    }
  }
  if (operationError) {
    if (committed) operationError.mediaPersisted = true;
    throw operationError;
  }
  try {
    return await getReport(reportId, userId);
  } catch (err) {
    err.mediaPersisted = true;
    throw err;
  }
}

async function listReports({ page = 1, limit = 20, category, domain = 'civic', sort = 'newest', status, search }) {
  const where = ['r.is_hidden = 0', 'r.withdrawn_at IS NULL', 'r.domain = ?', 'r.archived_at IS NULL'];
  const params = [domain];
  if (category) { where.push('r.category = ?'); params.push(category); }
  if (status) { where.push('r.status = ?'); params.push(status); }
  addSearchCondition(where, params, search);
  const offset = (Number(page) - 1) * Number(limit);
  const order = sort === 'oldest' ? 'r.created_at ASC' : 'r.created_at DESC';
  const [[count]] = await pool.query(
    `SELECT COUNT(*) AS total FROM reports r WHERE ${where.join(' AND ')}`,
    params
  );
  const [rows] = await pool.query(
    `SELECT r.id, r.domain, r.category, r.title, r.description, r.latitude, r.longitude,
            r.status, r.confirmed_fixed_at, r.is_demo, r.created_at, r.updated_at,
            u.name AS reporter_name,
            (SELECT image_url FROM report_media rm WHERE rm.report_id = r.id ORDER BY rm.id LIMIT 1) AS image_url,
            (SELECT COUNT(*) FROM report_observations ro WHERE ro.report_id = r.id) AS observation_count,
            (SELECT COUNT(*) FROM report_observations ro WHERE ro.report_id = r.id AND ro.observation_type = 'appears_fixed') AS confirmed_fixed_count,
            (SELECT COUNT(*) FROM report_links rl WHERE rl.later_report_id = r.id AND rl.relation_type = 'recurrence' AND rl.review_status = 'confirmed') AS confirmed_recurrence_count
     FROM reports r JOIN users u ON u.id = r.user_id
     WHERE ${where.join(' AND ')}
     ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, Number(limit), offset]
  );
  const reports = rows.map(row => ({
    ...row,
    is_recurring: Number(row.confirmed_recurrence_count) > 0
  }));
  return { reports, pagination: { page: Number(page), limit: Number(limit), total: count.total } };
}

async function solvedReports({ page = 1, limit = 20, category, search }) {
  const where = [
    'r.is_hidden = 0',
    'r.withdrawn_at IS NULL',
    'r.archived_at IS NULL',
    "r.domain = 'civic'",
    "r.status = 'community_confirmed_fixed'"
  ];
  const params = [];
  if (category) {
    where.push('r.category = ?');
    params.push(category);
  }
  if (search) {
    const like = `%${search}%`;
    where.push('(r.title LIKE ? OR r.description LIKE ? OR r.category LIKE ?)');
    params.push(like, like, like);
  }
  const offset = (Number(page) - 1) * Number(limit);
  const [[count]] = await pool.query(
    `SELECT COUNT(*) AS total FROM reports r WHERE ${where.join(' AND ')}`,
    params
  );
  const [rows] = await pool.query(
    `SELECT r.id, r.category, r.title, r.description, r.latitude, r.longitude,
            r.status, r.confirmed_fixed_at, r.is_demo, r.created_at, r.updated_at,
            u.name AS reporter_name,
            (SELECT COUNT(*) FROM report_observations ro WHERE ro.report_id = r.id AND ro.observation_type = 'appears_fixed') AS confirmed_fixed_count,
            (SELECT COUNT(*) FROM report_links rl WHERE rl.earlier_report_id = r.id AND rl.relation_type = 'recurrence' AND rl.review_status = 'confirmed') AS subsequent_recurrence_count
     FROM reports r JOIN users u ON u.id = r.user_id
     WHERE ${where.join(' AND ')}
     ORDER BY r.confirmed_fixed_at DESC, r.updated_at DESC
     LIMIT ? OFFSET ?`,
    [...params, Number(limit), offset]
  );

  const ids = rows.map(r => r.id);
  const mediaByReport = new Map();
  if (ids.length) {
    const [mediaRows] = await pool.query(
      `SELECT id, report_id, event_id, image_url, created_at
       FROM report_media
       WHERE report_id IN (?)
       ORDER BY id ASC`,
      [ids]
    );
    for (const item of mediaRows) {
      const list = mediaByReport.get(item.report_id) || [];
      list.push(item);
      mediaByReport.set(item.report_id, list);
    }
  }

  const reports = rows.map(row => {
    const media = mediaByReport.get(row.id) || [];
    return {
      ...row,
      image_url: media[0]?.image_url || null,
      media
    };
  });

  return {
    reports,
    pagination: { page: Number(page), limit: Number(limit), total: count.total }
  };
}

async function getReport(id, currentUserId = null) {
  const [rows] = await pool.execute(
    `SELECT r.id, r.domain, r.user_id, r.category, r.title, r.description, r.latitude, r.longitude,
            r.status, r.confirmed_fixed_at, r.archived_at, r.is_demo, r.created_at, r.updated_at,
            u.name AS reporter_name
     FROM reports r JOIN users u ON u.id = r.user_id
     WHERE r.id = ? AND r.is_hidden = 0 AND r.withdrawn_at IS NULL`,
    [id]
  );
  if (!rows[0]) return null;

  const { user_id: ownerId, ...publicReport } = rows[0];

  const [media] = await pool.execute(
    'SELECT id, event_id, image_url, created_at FROM report_media WHERE report_id = ? ORDER BY id',
    [id]
  );
  const [events] = await pool.execute(
    `SELECT re.id, re.event_type, re.note, re.created_at, u.name AS actor_name
     FROM report_events re
     JOIN users u ON u.id = re.actor_id
     WHERE re.report_id = ?
     ORDER BY re.created_at ASC, re.id ASC`,
    [id]
  );
  const [observationRows] = await pool.execute(
    `SELECT observation_type, COUNT(*) AS count
     FROM report_observations
     WHERE report_id = ?
     GROUP BY observation_type`,
    [id]
  );
  const observations = { seen_too: 0, still_there: 0, appears_fixed: 0, total: 0, positive_percent: 0 };
  for (const row of observationRows) {
    const count = Number(row.count);
    observations[row.observation_type] = count;
    observations.total += count;
  }
  observations.positive_percent =
    observations.total > 0
      ? Math.round((observations.appears_fixed / observations.total) * 100)
      : 0;

  let myObservation = null;
  if (currentUserId) {
    const [myRows] = await pool.execute(
      `SELECT observation_type, created_at, updated_at
       FROM report_observations
       WHERE report_id = ? AND user_id = ?`,
      [id, currentUserId]
    );
    if (myRows[0]) {
      myObservation = {
        type: myRows[0].observation_type,
        created_at: myRows[0].created_at,
        updated_at: myRows[0].updated_at
      };
    }
  }

  const [linkRows] = await pool.execute(
    `SELECT rl.id AS link_id, rl.earlier_report_id, rl.later_report_id, rl.relation_type,
            rl.distance_m, rl.review_status, rl.created_at AS link_created_at,
            r.id, r.category, r.title, r.latitude, r.longitude, r.status, r.archived_at, r.created_at
     FROM report_links rl
     JOIN reports r ON r.id = IF(rl.earlier_report_id = ?, rl.later_report_id, rl.earlier_report_id)
     WHERE (rl.earlier_report_id = ? OR rl.later_report_id = ?)
       AND rl.review_status IN ('suggested', 'confirmed')
       AND r.is_hidden = 0
       AND r.withdrawn_at IS NULL
     ORDER BY rl.review_status DESC, rl.distance_m ASC, r.created_at DESC`,
    [id, id, id]
  );

  const relatedReports = linkRows.map(link => ({
    link_id: link.link_id,
    direction: Number(link.later_report_id) === Number(id) ? 'earlier' : 'later',
    relation_type: link.relation_type,
    review_status: link.review_status,
    distance_m: Number(link.distance_m),
    id: link.id,
    category: link.category,
    title: link.title,
    latitude: link.latitude,
    longitude: link.longitude,
    status: link.status,
    archived_at: link.archived_at,
    created_at: link.created_at
  }));

  const isRecurring = relatedReports.some(
    link =>
      link.direction === 'earlier' &&
      link.relation_type === 'recurrence' &&
      link.review_status === 'confirmed'
  );

  const mediaByEvent = new Map();
  for (const item of media) {
    if (!item.event_id) continue;
    const list = mediaByEvent.get(item.event_id) || [];
    list.push(item);
    mediaByEvent.set(item.event_id, list);
  }

  const enrichedEvents = events.map(event => ({
    ...event,
    media: mediaByEvent.get(event.id) || []
  }));

  const threshold = getConfiguredThreshold();

  return {
    ...publicReport,
    is_owner: Boolean(currentUserId && Number(ownerId) === Number(currentUserId)),
    is_recurring: isRecurring,
    media,
    events: enrichedEvents,
    observations,
    my_observation: myObservation,
    related_reports: relatedReports,
    resolution_rule: {
      min_confirmations: threshold.minConfirmations,
      min_percent: threshold.minPercent
    }
  };
}

async function mapReports({ category, search }) {
  let sql = `SELECT r.id, r.category, r.title, r.latitude, r.longitude, r.status, r.confirmed_fixed_at,
                    r.is_demo, r.created_at, r.updated_at,
                    (SELECT COUNT(*) FROM report_observations ro WHERE ro.report_id=r.id) AS observation_count,
                    (SELECT COUNT(*) FROM report_observations ro WHERE ro.report_id=r.id AND ro.observation_type='appears_fixed') AS confirmed_fixed_count,
                    (SELECT COUNT(*) FROM report_links rl WHERE rl.later_report_id=r.id AND rl.relation_type='recurrence' AND rl.review_status='confirmed') AS confirmed_recurrence_count
             FROM reports r WHERE r.is_hidden=0 AND r.withdrawn_at IS NULL AND r.archived_at IS NULL AND r.domain='civic'`;
  const params = [];
  if (category) { sql += ' AND r.category=?'; params.push(category); }
  const where = [];
  addSearchCondition(where, params, search);
  if (where.length) sql += ` AND ${where.join(' AND ')}`;
  sql += ' ORDER BY r.created_at DESC';
  const [rows] = await pool.execute(sql, params);
  return rows.map(row => ({
    ...row,
    is_recurring: Number(row.confirmed_recurrence_count) > 0
  }));
}

async function profileReports(userId) {
  const [rows] = await pool.execute(
    `SELECT r.id, r.category, r.title, r.latitude, r.longitude, r.status, r.confirmed_fixed_at,
            r.withdrawn_at, r.is_demo, r.created_at, r.updated_at,
            (SELECT image_url FROM report_media rm WHERE rm.report_id = r.id ORDER BY rm.id LIMIT 1) AS image_url,
            (SELECT COUNT(*) FROM report_observations ro WHERE ro.report_id = r.id) AS observation_count
     FROM reports r WHERE r.user_id=? AND r.is_hidden=0 ORDER BY r.created_at DESC`,
    [userId]
  );
  return rows;
}

async function reviewReportLink({ reportId, linkId, userId, reviewStatus, relationType }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [links] = await connection.execute(
      `SELECT id, earlier_report_id, later_report_id, relation_type, review_status
       FROM report_links
       WHERE id = ? AND (earlier_report_id = ? OR later_report_id = ?)
       FOR UPDATE`,
      [linkId, reportId, reportId]
    );
    if (!links[0]) {
      const err = new Error('Related report link not found');
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    const nextRelation = relationType || links[0].relation_type;
    await connection.execute(
      `UPDATE report_links
       SET review_status = ?, relation_type = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [reviewStatus, nextRelation, userId, linkId]
    );

    if (reviewStatus === 'confirmed') {
      const noteText =
        nextRelation === 'recurrence'
          ? `Confirmed recurrence linked to earlier report #${links[0].earlier_report_id}`
          : `Confirmed duplicate link with report #${links[0].earlier_report_id}`;
      await connection.execute(
        'INSERT INTO report_events (report_id, actor_id, event_type, note) VALUES (?, ?, ?, ?)',
        [links[0].later_report_id, userId, 'note', noteText]
      );
    }

    await connection.commit();
    return getReport(reportId, userId);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function withdrawReport({ reportId, userId, reason = '' }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT id, user_id, withdrawn_at, is_hidden FROM reports WHERE id = ? FOR UPDATE',
      [reportId]
    );
    if (!rows[0] || rows[0].is_hidden) {
      const err = new Error('Report not found');
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }
    if (Number(rows[0].user_id) !== Number(userId)) {
      const err = new Error('Only the original reporter can withdraw this report');
      err.status = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }
    if (rows[0].withdrawn_at) {
      const err = new Error('This report has already been withdrawn');
      err.status = 409;
      err.code = 'ALREADY_WITHDRAWN';
      throw err;
    }

    const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 255) : null;
    await connection.execute(
      `UPDATE reports
       SET withdrawn_at = CURRENT_TIMESTAMP, withdrawn_by = ?, withdrawal_reason = ?
       WHERE id = ?`,
      [userId, cleanReason, reportId]
    );
    await connection.execute(
      'INSERT INTO report_events (report_id, actor_id, event_type, note) VALUES (?, ?, ?, ?)',
      [reportId, userId, 'note', cleanReason ? `Report withdrawn by reporter: ${cleanReason}` : 'Report withdrawn by original reporter']
    );

    await connection.commit();
    return { id: Number(reportId), withdrawn: true };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function moderateReport({ reportId, moderatorId, action, reason = '' }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT id, is_hidden FROM reports WHERE id = ? FOR UPDATE',
      [reportId]
    );
    if (!rows[0]) {
      const err = new Error('Report not found');
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 255) : null;

    if (action === 'hide') {
      await connection.execute(
        `UPDATE reports
         SET is_hidden = 1, hidden_by = ?, hidden_at = CURRENT_TIMESTAMP, hidden_reason = ?
         WHERE id = ?`,
        [moderatorId, cleanReason || 'Hidden by moderator', reportId]
      );
      await connection.execute(
        'INSERT INTO report_events (report_id, actor_id, event_type, note) VALUES (?, ?, ?, ?)',
        [reportId, moderatorId, 'note', cleanReason ? `Hidden by moderator: ${cleanReason}` : 'Hidden by moderator']
      );
    } else {
      await connection.execute(
        `UPDATE reports
         SET is_hidden = 0, hidden_by = NULL, hidden_at = NULL, hidden_reason = NULL
         WHERE id = ?`,
        [reportId]
      );
      await connection.execute(
        'INSERT INTO report_events (report_id, actor_id, event_type, note) VALUES (?, ?, ?, ?)',
        [reportId, moderatorId, 'note', 'Restored by moderator']
      );
    }

    await connection.commit();
    return { id: Number(reportId), is_hidden: action === 'hide' };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

module.exports = {
  createReport,
  listReports,
  solvedReports,
  getReport,
  mapReports,
  profileReports,
  reviewReportLink,
  withdrawReport,
  moderateReport,
  getConfiguredThreshold
};
