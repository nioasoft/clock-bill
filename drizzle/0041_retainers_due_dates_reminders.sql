-- 1. Projects: a fixed monthly fee stops once the project is completed/archived.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS closed_at date;
UPDATE projects SET closed_at = COALESCE(updated_at, created_at, now())::date
 WHERE status IN ('completed', 'archived') AND closed_at IS NULL;

-- 2. Retainers: first billed month, and what each billed entry was charged
-- beyond the hours the retainer already covers (NULL = ordinary hourly entry).
ALTER TABLE clients ADD COLUMN IF NOT EXISTS retainer_start_month text;
UPDATE clients SET retainer_start_month = to_char(now() AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM')
 WHERE is_retainer = TRUE AND retainer_start_month IS NULL;
ALTER TABLE clients DROP CONSTRAINT IF EXISTS clients_retainer_start_month_check;
ALTER TABLE clients ADD CONSTRAINT clients_retainer_start_month_check
  CHECK (retainer_start_month IS NULL OR retainer_start_month ~ '^\d{4}-(0[1-9]|1[0-2])$');

ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS retainer_overage_minutes integer;
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS retainer_overage_rate double precision;

-- 3. Payment terms (codes, see lib/payment-terms.ts) and due dates.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS payment_terms text;
UPDATE user_profiles SET payment_terms = CASE btrim(payment_terms)
    WHEN 'שוטף+30' THEN 'eom_30' WHEN 'מיידי' THEN 'immediate' ELSE payment_terms END
 WHERE btrim(payment_terms) IN ('שוטף+30', 'מיידי');
ALTER TABLE charge_documents ADD COLUMN IF NOT EXISTS due_date date;

-- 4. Payment reminders to clients. Off until the user turns them on.
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS payment_reminders_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE charge_documents ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE charge_documents ADD COLUMN IF NOT EXISTS last_reminder_at timestamp;
ALTER TABLE charge_documents ADD COLUMN IF NOT EXISTS last_reminder_stage integer;
ALTER TABLE charge_documents ADD COLUMN IF NOT EXISTS reminder_count integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_charge_documents_open_due ON charge_documents (due_date)
  WHERE due_date IS NOT NULL AND status IN ('pending', 'partial');
