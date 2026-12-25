-- 0040: exact-enough money columns + which project a fixed-monthly line billed.
--
-- 1) Money / rate / quantity columns were float4 (`real`, ~7 significant digits):
--    123456.78 came back as 123456.78125 and larger amounts lost agorot outright.
--    float8 keeps ~15 digits. numeric is deliberately NOT used: pg returns it as
--    a string, which would break code that is already deployed.
--    The cast goes through text so 0.1::real becomes 0.1, not 0.10000000149.
--    Compatible with the previous app version, so it can run before the deploy.
ALTER TABLE charge_document_lines
  ALTER COLUMN amount           TYPE double precision USING amount::text::double precision,
  ALTER COLUMN discount_percent TYPE double precision USING discount_percent::text::double precision,
  ALTER COLUMN quantity         TYPE double precision USING quantity::text::double precision,
  ALTER COLUMN rate             TYPE double precision USING rate::text::double precision;
ALTER TABLE charge_document_payments
  ALTER COLUMN amount TYPE double precision USING amount::text::double precision;
ALTER TABLE charge_documents
  ALTER COLUMN discount_value    TYPE double precision USING discount_value::text::double precision,
  ALTER COLUMN total             TYPE double precision USING total::text::double precision,
  ALTER COLUMN vat_rate_snapshot TYPE double precision USING vat_rate_snapshot::text::double precision;
ALTER TABLE client_rates
  ALTER COLUMN rate TYPE double precision USING rate::text::double precision;
ALTER TABLE clients
  ALTER COLUMN default_rate         TYPE double precision USING default_rate::text::double precision,
  ALTER COLUMN overage_rate         TYPE double precision USING overage_rate::text::double precision,
  ALTER COLUMN retainer_hours       TYPE double precision USING retainer_hours::text::double precision,
  ALTER COLUMN retainer_monthly_fee TYPE double precision USING retainer_monthly_fee::text::double precision;
ALTER TABLE currency_rates
  ALTER COLUMN rate TYPE double precision USING rate::text::double precision;
ALTER TABLE projects
  ALTER COLUMN fixed_monthly_fee TYPE double precision USING fixed_monthly_fee::text::double precision;
ALTER TABLE tasks
  ALTER COLUMN position TYPE double precision USING position::text::double precision,
  ALTER COLUMN rate     TYPE double precision USING rate::text::double precision;
-- total_paused_time is milliseconds: int4 overflowed (and failed the resume)
-- once a timer had been paused for about 24.8 days.
ALTER TABLE time_entries
  ALTER COLUMN discount_percent  TYPE double precision USING discount_percent::text::double precision,
  ALTER COLUMN quantity          TYPE double precision USING quantity::text::double precision,
  ALTER COLUMN rate              TYPE double precision USING rate::text::double precision,
  ALTER COLUMN total_paused_time TYPE double precision;
ALTER TABLE user_profiles
  ALTER COLUMN default_rate  TYPE double precision USING default_rate::text::double precision,
  ALTER COLUMN vat_rate      TYPE double precision USING vat_rate::text::double precision,
  ALTER COLUMN working_hours TYPE double precision USING working_hours::text::double precision;
ALTER TABLE work_templates
  ALTER COLUMN discount_percent TYPE double precision USING discount_percent::text::double precision,
  ALTER COLUMN quantity         TYPE double precision USING quantity::text::double precision,
  ALTER COLUMN rate             TYPE double precision USING rate::text::double precision;

-- 2) A fixed-monthly line recorded only the month, so billing project A for July
--    marked project B's July as billed too, and nothing stopped A being billed twice.
ALTER TABLE charge_document_lines
  ADD COLUMN IF NOT EXISTS project_id text REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_charge_document_lines_project_month
  ON charge_document_lines (project_id, period_month)
  WHERE project_id IS NOT NULL;

-- Existing lines: recover the project from the generated label, only when
-- exactly one of the client's projects matches. The rest stay NULL ("unknown").
UPDATE charge_document_lines l
   SET project_id = m.project_id
  FROM (
    SELECT l2.id AS line_id, MIN(p.id) AS project_id
      FROM charge_document_lines l2
      JOIN charge_documents d ON d.id = l2.document_id
      JOIN projects p ON p.client_id = d.client_id AND p.user_id = l2.user_id
     WHERE l2.source_type = 'fixed_monthly'
       AND l2.project_id IS NULL
       AND l2.label = p.name || ' — חיוב חודשי ' || l2.period_month
     GROUP BY l2.id
    HAVING COUNT(*) = 1
  ) m
 WHERE l.id = m.line_id;
