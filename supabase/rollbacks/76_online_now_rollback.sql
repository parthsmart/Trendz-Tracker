-- Rollback for 76_online_now.sql. Roll the website back first: its pages call duel_here().
-- Nothing is lost: the tables only hold who was online in the last few minutes.

DROP POLICY IF EXISTS live_duel_rt_read ON realtime.messages;
CREATE POLICY live_duel_rt_read ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    realtime.topic() = 'duel-user:' || auth.uid()::text
    OR realtime.topic() = 'duel-lobby'
    OR (realtime.topic() LIKE 'duel:%' AND public.live_duel_is_player(substr(realtime.topic(), 6), auth.uid()))
  );
DROP FUNCTION IF EXISTS public.duel_online(uuid[], text, integer, integer);
DROP FUNCTION IF EXISTS public.duel_here(text, text);
DROP FUNCTION IF EXISTS public.online_tell();
DROP FUNCTION IF EXISTS public.online_update_gap(integer);
DROP TABLE IF EXISTS public.online_updates;
DROP TABLE IF EXISTS public.online_students;
DELETE FROM public.feature_flags WHERE key = 'old_app_lobby';
