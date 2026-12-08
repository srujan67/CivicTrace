CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('citizen','admin') NOT NULL DEFAULT 'citizen',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  domain ENUM('civic','animal') NOT NULL DEFAULT 'civic',
  user_id BIGINT UNSIGNED NOT NULL,
  category VARCHAR(50) NOT NULL,
  title VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  latitude DECIMAL(9,6) NOT NULL,
  longitude DECIMAL(9,6) NOT NULL,
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  hidden_by BIGINT UNSIGNED NULL,
  hidden_at TIMESTAMP NULL,
  archived_at TIMESTAMP NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_reports_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_reports_hidden_by FOREIGN KEY (hidden_by) REFERENCES users(id),
  INDEX idx_reports_created (created_at),
  INDEX idx_reports_category (category),
  INDEX idx_reports_domain_visible (domain, is_hidden),
  INDEX idx_reports_location (latitude, longitude)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS report_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NOT NULL,
  event_type ENUM('reported','repair_claimed','still_broken','confirmed_fixed','note') NOT NULL,
  note TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_events_report FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE,
  CONSTRAINT fk_events_actor FOREIGN KEY (actor_id) REFERENCES users(id),
  INDEX idx_events_report_created (report_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS report_media (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id BIGINT UNSIGNED NOT NULL,
  event_id BIGINT UNSIGNED NULL,
  image_url VARCHAR(500) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_media_report FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE,
  CONSTRAINT fk_media_event FOREIGN KEY (event_id) REFERENCES report_events(id) ON DELETE SET NULL,
  INDEX idx_media_report (report_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS report_links (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  earlier_report_id BIGINT UNSIGNED NOT NULL,
  later_report_id BIGINT UNSIGNED NOT NULL,
  relation_type ENUM('duplicate','recurrence') NOT NULL,
  distance_m DECIMAL(10,2) NULL,
  review_status ENUM('suggested','confirmed','rejected') NOT NULL DEFAULT 'suggested',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_links_earlier FOREIGN KEY (earlier_report_id) REFERENCES reports(id) ON DELETE CASCADE,
  CONSTRAINT fk_links_later FOREIGN KEY (later_report_id) REFERENCES reports(id) ON DELETE CASCADE,
  UNIQUE KEY uq_report_link (earlier_report_id, later_report_id, relation_type)
) ENGINE=InnoDB;
