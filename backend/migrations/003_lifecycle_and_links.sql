ALTER TABLE reports
  ADD COLUMN status ENUM('reported','repair_claimed','still_broken','community_confirmed_fixed') NOT NULL DEFAULT 'reported' AFTER longitude,
  ADD COLUMN confirmed_fixed_at TIMESTAMP NULL AFTER status,
  ADD COLUMN withdrawn_at TIMESTAMP NULL AFTER archived_at,
  ADD COLUMN withdrawn_by BIGINT UNSIGNED NULL AFTER withdrawn_at,
  ADD COLUMN withdrawal_reason VARCHAR(255) NULL AFTER withdrawn_by,
  ADD COLUMN hidden_reason VARCHAR(255) NULL AFTER hidden_at,
  ADD CONSTRAINT fk_reports_withdrawn_by FOREIGN KEY (withdrawn_by) REFERENCES users(id),
  ADD INDEX idx_reports_status_visible (domain, status, is_hidden, withdrawn_at);

ALTER TABLE report_links
  ADD COLUMN created_by BIGINT UNSIGNED NULL AFTER review_status,
  ADD COLUMN reviewed_by BIGINT UNSIGNED NULL AFTER created_by,
  ADD COLUMN reviewed_at TIMESTAMP NULL AFTER reviewed_by,
  ADD CONSTRAINT fk_links_created_by FOREIGN KEY (created_by) REFERENCES users(id),
  ADD CONSTRAINT fk_links_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES users(id);

UPDATE reports r
SET r.status = COALESCE(
  (
    SELECT CASE re.event_type
      WHEN 'confirmed_fixed' THEN 'community_confirmed_fixed'
      WHEN 'repair_claimed' THEN 'repair_claimed'
      WHEN 'still_broken' THEN 'still_broken'
      ELSE 'reported'
    END
    FROM report_events re
    WHERE re.report_id = r.id
      AND re.event_type IN ('reported','repair_claimed','still_broken','confirmed_fixed')
    ORDER BY re.created_at DESC, re.id DESC
    LIMIT 1
  ),
  'reported'
);

UPDATE reports r
SET r.confirmed_fixed_at = (
  SELECT re.created_at
  FROM report_events re
  WHERE re.report_id = r.id AND re.event_type = 'confirmed_fixed'
  ORDER BY re.created_at DESC, re.id DESC
  LIMIT 1
)
WHERE r.status = 'community_confirmed_fixed';
