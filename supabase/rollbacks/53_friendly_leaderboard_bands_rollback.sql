-- Rollback for 53_friendly_leaderboard_bands.sql: removes the group-size helper.
-- The client falls back to "Top 3" / "Growing" bands when it is missing.

DROP FUNCTION IF EXISTS public.leaderboard_group_size(text);
DELETE FROM public.feature_flags WHERE key = 'friendly_bands_young_levels';
