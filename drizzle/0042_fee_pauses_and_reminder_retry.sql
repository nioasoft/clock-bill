-- Months a fee is not charged because its project/client was closed and later
-- reopened: [{"from":"YYYY-MM","to":"YYYY-MM"}], both ends included. Kept apart
-- from the start date so months before the closing keep their history.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS fee_pauses jsonb NOT NULL DEFAULT '[]';
ALTER TABLE clients  ADD COLUMN IF NOT EXISTS fee_pauses jsonb NOT NULL DEFAULT '[]';

-- A deactivated client's fees end like a closed project's.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS closed_at date;
UPDATE clients SET closed_at = COALESCE(updated_at, created_at, now())::date
 WHERE is_active = FALSE AND closed_at IS NULL;

-- Retainer hours a billed entry used, frozen: a later rounding change must not
-- change how many hours are left.
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS retainer_covered_minutes integer;

-- An undeliverable reminder waits before it is tried again.
ALTER TABLE charge_documents ADD COLUMN IF NOT EXISTS reminder_retry_after timestamp;
