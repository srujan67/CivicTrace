const pool = require('../../config/database');
const civicConfig = require('../../config/civic');
const { getReport } = require('../reports/reportService');

function getResolutionRule() {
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

async function recordObservation({ reportId, userId, action, note = '' }, files = []) {
  const connection = await pool.getConnection();
  let committed = false;
  let operationError;
  let destroyConnection = false;
  try {
    await connection.beginTransaction();

    const [reports] = await connection.execute(
      'SELECT id, status, confirmed_fixed_at FROM reports WHERE id = ? AND is_hidden = 0 AND withdrawn_at IS NULL AND archived_at IS NULL FOR UPDATE',
      [reportId]
    );
    if (!reports[0]) {
      const err = new Error('Report not found');
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    const previousReportStatus = reports[0].status;
    const cleanNote = typeof note === 'string' ? note.trim() : '';

    if (action === 'photo_update') {
      const [eventResult] = await connection.execute(
        'INSERT INTO report_events (report_id, actor_id, event_type, note) VALUES (?, ?, ?, ?)',
        [reportId, userId, 'note', cleanNote || 'Added a photo update from the location']
      );
      const eventId = eventResult.insertId;
      for (const file of files) {
        await connection.execute(
          'INSERT INTO report_media (report_id, event_id, image_url, public_id) VALUES (?, ?, ?, ?)',
          [reportId, eventId, file.url, file.publicId]
        );
      }
    } else {
      const [existingRows] = await connection.execute(
        'SELECT id, observation_type FROM report_observations WHERE report_id = ? AND user_id = ? FOR UPDATE',
        [reportId, userId]
      );
      const previousType = existingRows[0]?.observation_type || null;

      let observationChanged = false;
      if (action === 'clear') {
        if (files.length) {
          const err = new Error('Photographs are not supported when clearing an observation');
          err.status = 400;
          err.code = 'VALIDATION_ERROR';
          throw err;
        }
        if (previousType) {
          await connection.execute(
            'DELETE FROM report_observations WHERE report_id = ? AND user_id = ?',
            [reportId, userId]
          );
          observationChanged = true;
        }
      } else {
        await connection.execute(
          `INSERT INTO report_observations (report_id, user_id, observation_type)
           VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE observation_type = VALUES(observation_type), updated_at = CURRENT_TIMESTAMP`,
          [reportId, userId, action]
        );
        observationChanged = previousType !== action;
      }

      const [countsRows] = await connection.execute(
        `SELECT observation_type, COUNT(*) AS count
         FROM report_observations
         WHERE report_id = ?
         GROUP BY observation_type`,
        [reportId]
      );
      const counts = { seen_too: 0, still_there: 0, appears_fixed: 0 };
      for (const row of countsRows) {
        counts[row.observation_type] = Number(row.count);
      }

      const totalStances = counts.seen_too + counts.still_there + counts.appears_fixed;
      const positivePercent = totalStances > 0 ? (counts.appears_fixed / totalStances) * 100 : 0;
      const { minConfirmations, minPercent } = getResolutionRule();

      const thresholdSatisfied =
        counts.appears_fixed >= minConfirmations &&
        positivePercent >= minPercent &&
        counts.appears_fixed > counts.still_there;

      const nextStatus = thresholdSatisfied
        ? 'community_confirmed_fixed'
        : counts.still_there > 0
          ? 'still_broken'
          : counts.appears_fixed > 0
            ? 'repair_claimed'
            : 'reported';
      const nextConfirmedFixedAt = thresholdSatisfied
        ? reports[0].confirmed_fixed_at || new Date()
        : null;

      await connection.execute(
        'UPDATE reports SET status = ?, confirmed_fixed_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [nextStatus, nextConfirmedFixedAt, reportId]
      );

      const statusChanged = nextStatus !== previousReportStatus;

      if (statusChanged || observationChanged || cleanNote) {
        let eventType = 'note';
        let eventNote;

        if (statusChanged && nextStatus === 'community_confirmed_fixed') {
          eventType = 'confirmed_fixed';
          eventNote = `Community threshold met (${counts.appears_fixed} of ${totalStances} citizens observed it appears fixed)`;
        } else if (statusChanged && nextStatus === 'repair_claimed') {
          eventType = 'repair_claimed';
          eventNote = `${counts.appears_fixed} active citizen observation(s) indicate it appears fixed; awaiting the confirmation threshold`;
        } else if (statusChanged && nextStatus === 'still_broken') {
          eventType = 'still_broken';
          eventNote = `${counts.still_there} active citizen observation(s) indicate the issue is still present`;
        } else if (statusChanged) {
          eventNote = 'Active observations no longer support a repair or still-broken status; the issue is open for recheck';
        } else {
          eventNote = cleanNote || (
            action === 'clear'
              ? 'Removed the active community observation'
              : action === 'seen_too'
                ? 'Observed this issue at the location'
                : `Community observation changed to ${action}`
          );
        }

        await connection.execute(
          'INSERT INTO report_events (report_id, actor_id, event_type, note) VALUES (?, ?, ?, ?)',
          [reportId, userId, eventType, cleanNote && statusChanged ? `${eventNote}: ${cleanNote}` : eventNote]
        );
      }
    }

    await connection.execute(
      'UPDATE reports SET updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [reportId]
    );

    await connection.commit();
    committed = true;
  } catch (err) {
    operationError = err;
    if (!committed) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        destroyConnection = true;
        logTransactionCleanupFailure('observation_transaction_rollback_failed', rollbackError);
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
          ? 'observation_connection_destroy_failed'
          : 'observation_connection_release_failed',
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

module.exports = { recordObservation, getResolutionRule };
