-- Per-account options for the printed settlement document. Both default to the current behaviour.
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS pdf_hide_line_notes boolean NOT NULL DEFAULT false;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS pdf_excl_vat_note boolean NOT NULL DEFAULT false;
