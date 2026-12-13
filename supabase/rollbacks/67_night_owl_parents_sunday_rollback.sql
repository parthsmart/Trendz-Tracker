-- Rollback for 67_night_owl_parents_sunday.sql: removes the two switch rows.
-- The site then falls back to the registry default (owner_only) until the code is reverted.
DELETE FROM public.feature_flags WHERE key IN ('night_owl', 'parents_sunday');
