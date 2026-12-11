const civicConfig = require('../../config/civic');

function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const earthRadiusM = 6371000;
  const toRad = deg => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getBoundingBox(lat, lng, radiusMeters) {
  const paddedRadius = radiusMeters * 1.25;
  const latDelta = paddedRadius / 111320;
  const cosLat = Math.max(0.1, Math.abs(Math.cos((lat * Math.PI) / 180)));
  const lngDelta = paddedRadius / (111320 * cosLat);
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta,
  };
}

async function findAndLinkNearbyReports(connection, report, radiusMeters = civicConfig.recurrenceRadiusMeters) {
  const lat = Number(report.latitude);
  const lng = Number(report.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];

  const box = getBoundingBox(lat, lng, radiusMeters);

  // Bounding-box query narrows down candidates in MySQL before exact Haversine check.
  // Excludes hidden/withdrawn reports and self; INCLUDES archived and solved reports for recurrence memory.
  const [candidates] = await connection.execute(
    `SELECT r.id, r.category, r.title, r.latitude, r.longitude, r.status, r.archived_at, r.created_at
     FROM reports r
     WHERE r.id != ?
       AND r.domain = ?
       AND r.category = ?
       AND r.is_hidden = 0
       AND r.withdrawn_at IS NULL
       AND r.latitude BETWEEN ? AND ?
       AND r.longitude BETWEEN ? AND ?
     ORDER BY r.created_at DESC`,
    [
      report.id,
      report.domain || 'civic',
      report.category,
      box.minLat,
      box.maxLat,
      box.minLng,
      box.maxLng,
    ]
  );

  const matches = [];
  for (const candidate of candidates) {
    const distance = haversineDistanceMeters(
      lat,
      lng,
      Number(candidate.latitude),
      Number(candidate.longitude)
    );
    if (distance > radiusMeters) continue;

    const isPriorResolvedOrArchived =
      candidate.status === 'community_confirmed_fixed' || candidate.archived_at !== null;
    const relationType = isPriorResolvedOrArchived ? 'recurrence' : 'duplicate';
    const distanceRounded = Number(distance.toFixed(2));

    const [existing] = await connection.execute(
      `SELECT id, relation_type, review_status
       FROM report_links
       WHERE earlier_report_id = ? AND later_report_id = ?
       LIMIT 1`,
      [candidate.id, report.id]
    );

    let linkId = existing[0]?.id || null;
    let reviewStatus = existing[0]?.review_status || 'suggested';
    let storedRelationType = existing[0]?.relation_type || relationType;

    if (!existing.length) {
      const [inserted] = await connection.execute(
        `INSERT INTO report_links (earlier_report_id, later_report_id, relation_type, distance_m, review_status, created_by)
         VALUES (?, ?, ?, ?, 'suggested', ?)`,
        [candidate.id, report.id, relationType, distanceRounded, report.userId || null]
      );
      linkId = inserted.insertId;
    }

    matches.push({
      link_id: linkId,
      id: candidate.id,
      category: candidate.category,
      title: candidate.title,
      latitude: candidate.latitude,
      longitude: candidate.longitude,
      status: candidate.status,
      archived_at: candidate.archived_at,
      created_at: candidate.created_at,
      distance_m: distanceRounded,
      relation_type: storedRelationType,
      review_status: reviewStatus,
    });
  }

  matches.sort((a, b) => a.distance_m - b.distance_m);
  return matches;
}

module.exports = {
  haversineDistanceMeters,
  getBoundingBox,
  findAndLinkNearbyReports,
};
