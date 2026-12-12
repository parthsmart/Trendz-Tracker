-- Rollback for 62_achievement_sharing.sql
-- Removes the achievement alert triggers, functions and tables, and the two feature switches.
-- Badges, awards and levels are untouched (they live in their own tables).
DROP TRIGGER IF EXISTS trg_achievement_badge ON public.student_badges;
DROP TRIGGER IF EXISTS trg_achievement_level_up ON public.profiles;
DROP TRIGGER IF EXISTS trg_achievement_award ON public.xp_awards;
DROP FUNCTION IF EXISTS public.trg_achievement_badge();
DROP FUNCTION IF EXISTS public.trg_achievement_level_up();
DROP FUNCTION IF EXISTS public.trg_achievement_award();
DROP FUNCTION IF EXISTS public.achievement_share_info(uuid);
DROP FUNCTION IF EXISTS public.staff_achievement_alert_mark(bigint[], boolean);
DROP FUNCTION IF EXISTS public.staff_achievement_alerts(integer);
DROP FUNCTION IF EXISTS public.achievement_alert_visible(uuid, uuid);
DROP FUNCTION IF EXISTS public.achievement_alert_add(uuid, text, text, text, text, text, boolean);
DROP TABLE IF EXISTS public.achievement_alert_reads;
DROP TABLE IF EXISTS public.achievement_alerts;
DELETE FROM public.feature_flags WHERE key IN ('achievement_sharing', 'achievement_alerts');
