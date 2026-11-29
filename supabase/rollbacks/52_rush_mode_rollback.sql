-- Rollback for 52 (Rush mode). Drops the two Rush functions and the index.
-- The type checks keep 'rush' while any Rush rows exist (dropping it would fail);
-- delete those rows first if a full rollback is really wanted.

DROP FUNCTION IF EXISTS public.rush_leaderboard(integer, text, text, text, text, integer, text);
DROP FUNCTION IF EXISTS public.my_rush_bests();
DROP INDEX IF EXISTS public.activity_results_rush_idx;
DELETE FROM public.fair_play_thresholds WHERE kind = 'rush';
