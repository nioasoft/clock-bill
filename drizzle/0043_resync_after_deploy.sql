-- Run AFTER the code using 0041/0042 is live. The previous version kept writing
-- between the migration and the deploy without filling the new columns; this
-- repeats the backfills for those rows. Safe on already-correct data.
UPDATE projects SET closed_at = COALESCE(updated_at, created_at, now())::date
 WHERE status IN ('completed', 'archived') AND closed_at IS NULL;
UPDATE projects SET closed_at = NULL
 WHERE status NOT IN ('completed', 'archived') AND closed_at IS NOT NULL;
UPDATE clients SET closed_at = COALESCE(updated_at, created_at, now())::date
 WHERE is_active = FALSE AND closed_at IS NULL;
UPDATE clients SET closed_at = NULL WHERE is_active = TRUE AND closed_at IS NOT NULL;
UPDATE clients SET retainer_start_month = to_char(now() AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM')
 WHERE is_retainer = TRUE AND retainer_start_month IS NULL;
UPDATE user_profiles SET payment_terms = CASE btrim(payment_terms)
    WHEN 'שוטף+30' THEN 'eom_30' WHEN 'מיידי' THEN 'immediate' END
 WHERE btrim(payment_terms) IN ('שוטף+30', 'מיידי');
