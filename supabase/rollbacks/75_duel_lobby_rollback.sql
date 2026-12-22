-- Rollback for 75_duel_lobby.sql. Roll the website back first: its pages call duel_lobby().
-- Nothing is lost: online_students only holds who was online in the last few minutes.

DROP FUNCTION IF EXISTS public.duel_lobby(boolean, boolean, uuid[]);
DROP TABLE IF EXISTS public.online_students;
