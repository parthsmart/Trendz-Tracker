-- Rollback for migration 53 (website-only records and Jr.MCWC / Calling rounds names).
-- Restores the three functions and the updated rows from schema backup_pre53.
-- Deploy the previous site code too if you want the old labels back in the app.

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT definition FROM backup_pre53.function_defs LOOP
    EXECUTE r.definition;
  END LOOP;
END;
$$;

UPDATE public.student_xp_events e
   SET label = b.label, pb_score = b.pb_score, is_personal_best = b.is_personal_best,
       first_best = b.first_best, prev_best_label = b.prev_best_label
  FROM backup_pre53.student_xp_events b
 WHERE b.id = e.id;

UPDATE public.feature_flags f SET label = b.label, description = b.description
  FROM backup_pre53.feature_flags b WHERE b.key = f.key;

UPDATE public.journey_stages j SET title = b.title
  FROM backup_pre53.journey_stages b WHERE b.level = j.level AND b.ord = j.ord;

UPDATE public.badge_catalogue c SET description = b.description
  FROM backup_pre53.badge_catalogue b WHERE b.key = c.key;
