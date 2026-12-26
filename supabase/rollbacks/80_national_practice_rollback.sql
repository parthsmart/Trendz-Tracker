-- Rollback for 80_national_practice.sql.
-- Scores are never thrown away: the rows, the two columns and the wider key check stay
-- (they do not affect Simple practice). Only saving, and the switch, are removed.
-- Put the old website back first, or the page says it cannot save.
BEGIN;
DROP FUNCTION IF EXISTS public.national_practice_log(text, integer, integer, integer, integer, integer);
DROP FUNCTION IF EXISTS public.national_paper_size(text);
DELETE FROM public.feature_flags WHERE key = 'national_practice';
COMMIT;
