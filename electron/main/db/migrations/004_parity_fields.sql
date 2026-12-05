-- Parity fields for Hound Web workspace alignment (non-destructive, preserves existing data and timestamps)
ALTER TABLE applications ADD COLUMN employment TEXT;
ALTER TABLE applications ADD COLUMN work_mode_v2 TEXT;
ALTER TABLE applications ADD COLUMN compensation TEXT;
ALTER TABLE applications ADD COLUMN notes TEXT;
ALTER TABLE applications ADD COLUMN outcome TEXT;
ALTER TABLE applications ADD COLUMN deleted_at TEXT;

ALTER TABLE rounds ADD COLUMN scheduled_time TEXT;
ALTER TABLE rounds ADD COLUMN outcome TEXT;

CREATE INDEX applications_deleted_at ON applications(deleted_at);
