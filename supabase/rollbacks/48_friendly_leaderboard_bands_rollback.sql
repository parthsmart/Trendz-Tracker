-- Rollback for 48_friendly_leaderboard_bands.sql: removes the group-size helper.
-- The client falls back to "Top 3" / "Growing" bands when it is missing.

DROP FUNCTION IF EXISTS public.leaderboard_group_size(text);
